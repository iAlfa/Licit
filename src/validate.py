"""Deterministic schema validation, multi-line-item rollup, and exception quarantine."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime
from typing import Dict, List, Set, Tuple
from zoneinfo import ZoneInfo

from src.ingest import (
    MANILA_TZ,
    clean_text,
    normalize_region,
    parse_abc_php,
    parse_philgeps_datetime,
)
from src.models import CanonicalTender, ExceptionRecord, RawNoticeRow

_VALID_REF_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9\-_]{1,39}$")

CANCELLED_OR_FAILED_STATUSES = frozenset({"cancelled", "canceled", "failed"})
CLOSED_TERMINAL_STATUSES = frozenset({"closed", "awarded", "concluded"})


@dataclass
class ValidationResult:
    """Complete, reconciled output of deterministic validation and rollup."""

    tenders: List[CanonicalTender]
    exceptions: List[ExceptionRecord]
    valid_line_item_rows: int
    future_published_excluded_rows: int
    rolled_up_line_items: int


def _make_exception(row: RawNoticeRow, code: str, reason: str) -> ExceptionRecord:
    return ExceptionRecord(
        source_file=row.source_file,
        source_system=row.source_system,
        row_number=row.row_number,
        bid_reference_no=row.bid_reference_no,
        procuring_entity=row.procuring_entity,
        notice_title=row.notice_title,
        abc_raw=row.abc_raw,
        published_date_raw=row.published_date_raw,
        closing_date_raw=row.closing_date_raw,
        bid_notice_status=row.bid_notice_status,
        exception_code=code,
        exception_reason=reason,
    )


def _is_valid_reference_id(ref_no: str) -> bool:
    cleaned = clean_text(ref_no)
    if not cleaned:
        return False
    # PhilGEPS 1.5 uses '0' for AMP award-only rows without an active bid notice
    if cleaned.isdigit() and int(cleaned) == 0:
        return False
    return bool(_VALID_REF_RE.match(cleaned))


def _line_item_fingerprint(row: RawNoticeRow, bid_ref_no: str) -> Tuple[str, ...]:
    """Build deterministic line-item deduplication key per source schema.

    - In PhilGEPS 1.5, Line Item No uniquely identifies a line item within a tender.
      If Line Item No is populated, (source_system, bid_ref_no, line_item_no) catches
      duplicate line-item rows (even if award columns differ slightly).
    - In mPhilGEPS, Item Code is a UNSPSC code (multiple distinct line items can share
      a UNSPSC code), so we fingerprint (source_system, bid_ref_no, item_code,
      item_name, item_description, quantity, item_budget).
    - When all line-item fields are blank (tender-level export), the key reduces to
      (source_system, bid_ref_no, '__TENDER_ONLY__'), so duplicate tender rows are caught.
    """
    line_no = clean_text(row.line_item_no).lower()
    item_code = clean_text(row.item_code).lower()
    item_name = clean_text(row.item_name).lower()
    item_desc = clean_text(row.item_description).lower()
    qty = clean_text(row.quantity).lower()
    item_budget = clean_text(row.item_budget_raw).lower()

    if not any((line_no, item_code, item_name, item_desc)):
        return (row.source_system, bid_ref_no, "__TENDER_ONLY__")

    if row.source_system == "PhilGEPS 1.5" and line_no:
        return (row.source_system, bid_ref_no, "line_no", line_no)

    return (
        row.source_system,
        bid_ref_no,
        item_code,
        item_name,
        item_desc,
        qty,
        item_budget,
    )


def validate_and_rollup(
    raw_rows: List[RawNoticeRow],
    as_of_dt: datetime,
    *,
    tz: ZoneInfo = MANILA_TZ,
    historical_replay_mode: bool = False,
) -> ValidationResult:
    """Validate every raw row, quarantine dirty/non-actionable rows, and roll up valid line items.

    Reconciliation invariant (never silently drop rows):
        len(raw_rows) == valid_line_item_rows + len(exceptions) + future_published_excluded_rows
    """
    if as_of_dt.tzinfo is None:
        as_of_pht = as_of_dt.replace(tzinfo=tz)
    else:
        as_of_pht = as_of_dt.astimezone(tz)

    exceptions: List[ExceptionRecord] = []
    tenders_by_key: Dict[Tuple[str, str], CanonicalTender] = {}
    tender_item_names: Dict[Tuple[str, str], List[str]] = {}
    seen_line_keys: Set[Tuple[str, ...]] = set()

    valid_line_item_rows = 0
    future_published_excluded_rows = 0
    rolled_up_line_items = 0

    for row in raw_rows:
        # 1. Bid Reference No. validation
        ref_no = clean_text(row.bid_reference_no)
        if not _is_valid_reference_id(ref_no):
            exceptions.append(
                _make_exception(
                    row,
                    "INVALID_REFERENCE_ID",
                    f"Missing or invalid Bid Reference No. ('{row.bid_reference_no}'); "
                    "e.g., PhilGEPS 1.5 assigns '0' to AMP award-only postings with no bid window.",
                )
            )
            continue

        # 2. Required business identity fields
        pe = clean_text(row.procuring_entity)
        title = clean_text(row.notice_title)
        if not pe or not title:
            missing = [f for f, v in (("Procuring Entity", pe), ("Notice Title", title)) if not v]
            exceptions.append(
                _make_exception(
                    row,
                    "MISSING_REQUIRED_FIELD",
                    f"Missing required field(s): {', '.join(missing)}.",
                )
            )
            continue

        # 3. Published Date validation (Asia/Manila)
        pub_dt, _ = parse_philgeps_datetime(row.published_date_raw, is_closing=False, tz=tz)
        if pub_dt is None:
            exceptions.append(
                _make_exception(
                    row,
                    "MISSING_OR_INVALID_PUBLISHED_DATE",
                    f"Missing or unparseable Published Date ('{row.published_date_raw}').",
                )
            )
            continue

        # 4. Closing Date validation (Asia/Manila)
        close_dt, close_time_assumed = parse_philgeps_datetime(
            row.closing_date_raw, is_closing=True, tz=tz
        )
        if close_dt is None:
            exceptions.append(
                _make_exception(
                    row,
                    "MISSING_OR_INVALID_CLOSING_DATE",
                    f"Missing or unparseable Closing Date ('{row.closing_date_raw}').",
                )
            )
            continue

        # 5. Chronological sanity: closing cannot precede publish date
        if close_dt < pub_dt:
            exceptions.append(
                _make_exception(
                    row,
                    "CLOSING_BEFORE_PUBLISHED",
                    f"Closing Date ({close_dt.strftime('%Y-%m-%d %H:%M PHT')}) precedes "
                    f"Published Date ({pub_dt.strftime('%Y-%m-%d PHT')}).",
                )
            )
            continue

        # 6. Approved Budget for the Contract (ABC) validation
        abc_php = parse_abc_php(row.abc_raw)
        if abc_php is None or abc_php <= 0:
            exceptions.append(
                _make_exception(
                    row,
                    "INVALID_ABC_AMOUNT",
                    f"Malformed, missing, or non-positive ABC amount ('{row.abc_raw}').",
                )
            )
            continue

        # 7. Historical archive scope guard (notices published AFTER as_of_dt are not yet live)
        if pub_dt > as_of_pht:
            future_published_excluded_rows += 1
            continue

        # 8. Notice status governance
        status_clean = clean_text(row.bid_notice_status)
        status_lower = status_clean.lower()
        if status_lower in CANCELLED_OR_FAILED_STATUSES:
            exceptions.append(
                _make_exception(
                    row,
                    "CANCELLED_OR_FAILED_NOTICE",
                    f"Bid notice status is '{status_clean}' (non-actionable).",
                )
            )
            continue

        if not historical_replay_mode and status_lower in CLOSED_TERMINAL_STATUSES:
            exceptions.append(
                _make_exception(
                    row,
                    "ALREADY_CLOSED_STATUS",
                    f"Bid notice status is already '{status_clean}' in live export mode.",
                )
            )
            continue

        # 9. Closing deadline check against Asia/Manila as_of_dt
        if close_dt < as_of_pht:
            exceptions.append(
                _make_exception(
                    row,
                    "EXPIRED_PAST_CLOSING",
                    f"Closing deadline ({close_dt.strftime('%Y-%m-%d %H:%M PHT')}) already passed "
                    f"relative to {as_of_pht.strftime('%Y-%m-%d %H:%M PHT')}.",
                )
            )
            continue

        # 10. Deduplication & multi-line-item rollup
        line_key = _line_item_fingerprint(row, ref_no)
        if line_key in seen_line_keys:
            exceptions.append(
                _make_exception(
                    row,
                    "DUPLICATE_RECORD",
                    f"Duplicate line-item/tender record detected for {row.source_system} "
                    f"Bid Reference No. {ref_no}.",
                )
            )
            continue

        tender_key = (row.source_system, ref_no)
        item_name_clean = clean_text(row.item_name)

        if tender_key in tenders_by_key:
            existing = tenders_by_key[tender_key]
            # Catch conflicting tender-level metadata across rows claiming the same Bid Reference No.
            abc_conflict = abs(existing.abc_php - abc_php) > 0.01
            close_conflict = existing.closing_at != close_dt
            if abc_conflict or close_conflict:
                reasons = []
                if abc_conflict:
                    reasons.append(f"ABC {abc_php:,.2f} != {existing.abc_php:,.2f}")
                if close_conflict:
                    reasons.append(
                        f"Closing {close_dt.strftime('%Y-%m-%d %H:%M')} != "
                        f"{existing.closing_at.strftime('%Y-%m-%d %H:%M')}"
                    )
                exceptions.append(
                    _make_exception(
                        row,
                        "CONFLICTING_TENDER_METADATA",
                        f"Conflicting metadata for Bid Reference No. {ref_no}: {'; '.join(reasons)}.",
                    )
                )
                continue

            seen_line_keys.add(line_key)
            existing.line_item_count += 1
            existing.source_row_numbers.append(row.row_number)
            if item_name_clean and item_name_clean not in tender_item_names[tender_key]:
                tender_item_names[tender_key].append(item_name_clean)
            rolled_up_line_items += 1
            valid_line_item_rows += 1
            continue

        seen_line_keys.add(line_key)
        tender_item_names[tender_key] = [item_name_clean] if item_name_clean else []
        tenders_by_key[tender_key] = CanonicalTender(
            source_system=row.source_system,
            source_file=row.source_file,
            bid_reference_no=ref_no,
            solicitation_no=clean_text(row.solicitation_no),
            procuring_entity=pe,
            region=normalize_region(row.region),
            province=clean_text(row.province),
            city_municipality=clean_text(row.city_municipality),
            area_of_delivery=clean_text(row.area_of_delivery),
            notice_title=title,
            classification=clean_text(row.classification),
            procurement_mode=clean_text(row.procurement_mode),
            procurement_category=clean_text(row.procurement_category),
            abc_php=abc_php,
            published_at=pub_dt,
            closing_at=close_dt,
            closing_time_assumed=close_time_assumed,
            delivery_period=clean_text(row.delivery_period),
            bid_notice_status=status_clean,
            line_item_count=1,
            source_row_numbers=[row.row_number],
        )
        valid_line_item_rows += 1

    # Finalize compact line-item summaries on rolled-up tenders
    tenders: List[CanonicalTender] = []
    for key, tender in tenders_by_key.items():
        names = tender_item_names[key]
        if len(names) > 6:
            summary = "; ".join(names[:6]) + f" (+{len(names) - 6} more)"
        else:
            summary = "; ".join(names)
        tender.line_items_summary = summary
        tenders.append(tender)

    return ValidationResult(
        tenders=tenders,
        exceptions=exceptions,
        valid_line_item_rows=valid_line_item_rows,
        future_published_excluded_rows=future_published_excluded_rows,
        rolled_up_line_items=rolled_up_line_items,
    )
