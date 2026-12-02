"""Executive reporting outputs: Excel workbook (.xlsx), CSVs, JSON summary, and 1-page HTML dashboard."""

from __future__ import annotations

import csv
import html
import json
from collections import Counter, defaultdict
from dataclasses import asdict
from datetime import datetime
from pathlib import Path
from typing import Dict, List, Sequence
from zoneinfo import ZoneInfo

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from src.config import SupplierProfile
from src.models import CanonicalTender, ExceptionRecord, PipelineMetrics, QualifiedBid
from src.triage import TriageResult
from src.validate import ValidationResult


def _fmt_php(amount: float) -> str:
    return f"₱{amount:,.2f}"


def _fmt_php_compact(amount: float) -> str:
    if amount >= 1_000_000_000:
        return f"₱{amount / 1_000_000_000:.2f}B"
    if amount >= 1_000_000:
        return f"₱{amount / 1_000_000:.2f}M"
    if amount >= 1_000:
        return f"₱{amount / 1_000:.1f}K"
    return f"₱{amount:,.0f}"


def compute_metrics(
    *,
    input_files: Sequence[str],
    raw_rows_count: int,
    validation: ValidationResult,
    triage: TriageResult,
    profile: SupplierProfile,
    as_of_dt: datetime,
    historical_replay_mode: bool,
    run_dt: datetime | None = None,
) -> PipelineMetrics:
    """Compute reconciled pipeline metrics directly from validated & triaged outputs."""
    tz: ZoneInfo = profile.tz
    as_of_pht = as_of_dt.replace(tzinfo=tz) if as_of_dt.tzinfo is None else as_of_dt.astimezone(tz)
    now_pht = (run_dt or datetime.now(tz)).astimezone(tz)

    # Hard reconciliation guard: never allow silent row drops
    accounted_rows = (
        validation.valid_line_item_rows
        + len(validation.exceptions)
        + validation.future_published_excluded_rows
    )
    if accounted_rows != raw_rows_count:
        raise RuntimeError(
            f"Row reconciliation failure: raw={raw_rows_count}, accounted={accounted_rows}."
        )

    unique_open = len(validation.tenders)
    qualified = triage.qualified_bids
    if len(qualified) + triage.disqualified_count != unique_open:
        raise RuntimeError(
            f"Tender reconciliation failure: open={unique_open}, "
            f"qualified={len(qualified)}, disqualified={triage.disqualified_count}."
        )

    qual_rate = round((len(qualified) / unique_open * 100.0), 2) if unique_open else 0.0
    total_open_abc = round(sum(t.abc_php for t in validation.tenders), 2)
    qual_abc = round(sum(b.abc_php for b in qualified), 2)

    exception_counts = Counter(e.exception_code for e in validation.exceptions)
    expired_quarantined = exception_counts.get("EXPIRED_PAST_CLOSING", 0)

    sla_counts = {"CRITICAL": 0, "HIGH": 0, "STANDARD": 0, "EXPIRED": expired_quarantined}
    sla_abc = {"CRITICAL": 0.0, "HIGH": 0.0, "STANDARD": 0.0}
    for bid in qualified:
        sla_counts[bid.sla_tier] += 1
        sla_abc[bid.sla_tier] = round(sla_abc[bid.sla_tier] + bid.abc_php, 2)

    source_counts = Counter(b.source_system for b in qualified)

    # Top procuring agencies among qualified bids
    agency_abc: Dict[str, float] = defaultdict(float)
    agency_cnt: Counter[str] = Counter()
    agency_crit: Counter[str] = Counter()
    for bid in qualified:
        agency_abc[bid.procuring_entity] += bid.abc_php
        agency_cnt[bid.procuring_entity] += 1
        if bid.sla_tier == "CRITICAL":
            agency_crit[bid.procuring_entity] += 1

    top_agencies = [
        {
            "agency": ag,
            "qualified_bids": agency_cnt[ag],
            "critical_bids": agency_crit[ag],
            "total_abc_php": round(abc, 2),
        }
        for ag, abc in sorted(agency_abc.items(), key=lambda x: (-x[1], -agency_cnt[x[0]], x[0]))[:8]
    ]

    # Regional distribution among qualified bids
    region_abc: Dict[str, float] = defaultdict(float)
    region_cnt: Counter[str] = Counter()
    for bid in qualified:
        region_abc[bid.region] += bid.abc_php
        region_cnt[bid.region] += 1

    region_breakdown = [
        {
            "region": reg,
            "qualified_bids": region_cnt[reg],
            "total_abc_php": round(abc, 2),
        }
        for reg, abc in sorted(region_abc.items(), key=lambda x: (-region_cnt[x[0]], -x[1], x[0]))
    ]

    # Category distribution among qualified bids
    cat_abc: Dict[str, float] = defaultdict(float)
    cat_cnt: Counter[str] = Counter()
    for bid in qualified:
        cat_abc[bid.procurement_category] += bid.abc_php
        cat_cnt[bid.procurement_category] += 1

    category_breakdown = [
        {
            "category": cat,
            "qualified_bids": cat_cnt[cat],
            "total_abc_php": round(abc, 2),
        }
        for cat, abc in sorted(cat_abc.items(), key=lambda x: (-cat_cnt[x[0]], -x[1], x[0]))[:8]
    ]

    return PipelineMetrics(
        run_timestamp_pht=now_pht.strftime("%Y-%m-%d %H:%M:%S PHT"),
        as_of_datetime_pht=as_of_pht.strftime("%Y-%m-%d %H:%M PHT"),
        historical_replay_mode=historical_replay_mode,
        supplier_vertical=profile.vertical,
        input_files=list(input_files),
        raw_rows_ingested=raw_rows_count,
        future_published_excluded_rows=validation.future_published_excluded_rows,
        quarantined_rows=len(validation.exceptions),
        valid_line_item_rows=validation.valid_line_item_rows,
        unique_open_tenders=unique_open,
        rolled_up_line_items=validation.rolled_up_line_items,
        qualified_tenders=len(qualified),
        disqualified_tenders=triage.disqualified_count,
        insufficient_lead_time_tenders=triage.insufficient_lead_time_count,
        qualification_rate_pct=qual_rate,
        total_open_abc_php=total_open_abc,
        qualified_pipeline_abc_php=qual_abc,
        sla_breakdown=sla_counts,
        sla_abc_breakdown=sla_abc,
        exception_breakdown=dict(exception_counts.most_common()),
        disqualification_breakdown=triage.disqualification_breakdown,
        source_system_breakdown=dict(source_counts.most_common()),
        top_agencies=top_agencies,
        region_breakdown=region_breakdown,
        category_breakdown=category_breakdown,
    )


def _sanitize_spreadsheet_cell(value: object) -> object:
    """Neutralize OWASP spreadsheet formula injection in untrusted string cells."""
    if isinstance(value, (bool, int, float)) or value is None:
        return value
    text = str(value).replace("\r\n", "\n").replace("\r", "\n")
    if not text:
        return text
    stripped = text.lstrip(" \t\n")
    if text[0] == "\t" or (stripped and stripped[0] in ("=", "+", "-", "@")):
        return f"'{text}"
    return text


def _safe_row_dict(row: Dict[str, object]) -> Dict[str, object]:
    return {k: _sanitize_spreadsheet_cell(v) for k, v in row.items()}


def write_exceptions_csv(exceptions: Sequence[ExceptionRecord], out_path: Path) -> None:
    """Write every quarantined dirty/non-actionable record to outputs/exceptions_log.csv."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = [
        "source_file",
        "source_system",
        "row_number",
        "bid_reference_no",
        "exception_code",
        "exception_reason",
        "procuring_entity",
        "notice_title",
        "abc_raw",
        "published_date_raw",
        "closing_date_raw",
        "bid_notice_status",
    ]
    with out_path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=fieldnames)
        writer.writeheader()
        for exc in exceptions:
            writer.writerow(_safe_row_dict(asdict(exc)))


def write_qualified_csv(qualified_bids: Sequence[QualifiedBid], out_path: Path) -> None:
    """Write CRM-ready flat CSV of prioritized qualified bids."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = [
        "rank",
        "sla_tier",
        "lead_score",
        "score_breakdown",
        "business_days_remaining",
        "calendar_days_remaining",
        "source_system",
        "bid_reference_no",
        "solicitation_no",
        "procuring_entity",
        "region",
        "area_of_delivery",
        "notice_title",
        "classification",
        "procurement_mode",
        "procurement_category",
        "abc_php",
        "published_date_pht",
        "closing_datetime_pht",
        "delivery_period",
        "line_item_count",
        "matched_category",
        "matched_keywords",
        "priority_region_match",
        "priority_agency_match",
        "notice_status_at_export",
        "recommended_action",
    ]
    with out_path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=fieldnames)
        writer.writeheader()
        for bid in qualified_bids:
            writer.writerow(_safe_row_dict(asdict(bid)))


def write_metrics_json(metrics: PipelineMetrics, out_path: Path) -> None:
    """Write machine-readable verified metrics JSON."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8") as fh:
        json.dump(asdict(metrics), fh, indent=2)


def write_pipeline_workbook(
    qualified_bids: Sequence[QualifiedBid],
    exceptions: Sequence[ExceptionRecord],
    metrics: PipelineMetrics,
    out_path: Path,
) -> None:
    """Generate executive-formatted 3-tab Excel pipeline workbook (outputs/b2b_bid_pipeline.xlsx)."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    wb = Workbook()

    # Palette & shared styles
    navy_fill = PatternFill("solid", fgColor="0F172A")
    slate_header_fill = PatternFill("solid", fgColor="1E293B")
    sub_header_fill = PatternFill("solid", fgColor="E2E8F0")
    zebra_fill = PatternFill("solid", fgColor="F8FAFC")
    white_fill = PatternFill("solid", fgColor="FFFFFF")

    sla_fills = {
        "CRITICAL": PatternFill("solid", fgColor="FEE2E2"),
        "HIGH": PatternFill("solid", fgColor="FEF3C7"),
        "STANDARD": PatternFill("solid", fgColor="DCFCE7"),
        "EXPIRED": PatternFill("solid", fgColor="E2E8F0"),
    }
    sla_fonts = {
        "CRITICAL": Font(name="Calibri", size=10, bold=True, color="991B1B"),
        "HIGH": Font(name="Calibri", size=10, bold=True, color="92400E"),
        "STANDARD": Font(name="Calibri", size=10, bold=True, color="166534"),
        "EXPIRED": Font(name="Calibri", size=10, bold=True, color="475569"),
    }

    title_font = Font(name="Calibri", size=15, bold=True, color="FFFFFF")
    subtitle_font = Font(name="Calibri", size=10, color="CBD5E1")
    section_font = Font(name="Calibri", size=11, bold=True, color="0F172A")
    th_font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
    body_font = Font(name="Calibri", size=10, color="0F172A")
    bold_font = Font(name="Calibri", size=10, bold=True, color="0F172A")
    muted_font = Font(name="Calibri", size=9, color="475569")

    thin_side = Side(style="thin", color="CBD5E1")
    cell_border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)

    # =========================================================================
    # TAB 1: Summary Metrics
    # =========================================================================
    ws_sum = wb.active
    ws_sum.title = "Summary Metrics"
    ws_sum.views.sheetView[0].showGridLines = True

    ws_sum.merge_cells("A1:E1")
    ws_sum["A1"] = "PhilGEPS B2B Bid Triage & Pipeline Tracker — Executive Summary"
    ws_sum["A1"].font = title_font
    ws_sum["A1"].fill = navy_fill
    ws_sum["A1"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws_sum.row_dimensions[1].height = 30

    ws_sum.merge_cells("A2:E2")
    mode_tag = (
        "Historical Archive Replay (Official Q3 2026 Open Data)"
        if metrics.historical_replay_mode
        else "Live Export Mode"
    )
    ws_sum["A2"] = (
        f"Vertical: {metrics.supplier_vertical}  |  As-Of: {metrics.as_of_datetime_pht}  |  Mode: {mode_tag}"
    )
    ws_sum["A2"].font = subtitle_font
    ws_sum["A2"].fill = slate_header_fill
    ws_sum["A2"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws_sum.row_dimensions[2].height = 22

    # Section 1: Reconciliation & Pipeline Funnel
    row_idx = 4
    ws_sum[f"A{row_idx}"] = "1. Pipeline Funnel & Data Reconciliation (Zero Silent Drops)"
    ws_sum[f"A{row_idx}"].font = section_font
    row_idx += 1

    funnel_headers = ["Stage / Metric", "Count", "Share / Value", "Governance Note"]
    for col_i, text in enumerate(funnel_headers, start=1):
        cell = ws_sum.cell(row=row_idx, column=col_i, value=text)
        cell.font = th_font
        cell.fill = slate_header_fill
        cell.alignment = Alignment(horizontal="left" if col_i in (1, 4) else "right", vertical="center")
        cell.border = cell_border
    ws_sum.row_dimensions[row_idx].height = 22
    row_idx += 1

    raw_total = max(metrics.raw_rows_ingested, 1)
    funnel_rows = [
        (
            "Raw CSV Rows Ingested",
            metrics.raw_rows_ingested,
            f"{len(metrics.input_files)} official CSV file(s)",
            "Combined PhilGEPS 1.5 + mPhilGEPS Open Data exports",
        ),
        (
            "Published After As-Of Date (Out of Window)",
            metrics.future_published_excluded_rows,
            f"{metrics.future_published_excluded_rows / raw_total * 100:.1f}%",
            "Excluded cleanly from replay date snapshot (not dirty data)",
        ),
        (
            "Quarantined Rows -> Exceptions Log",
            metrics.quarantined_rows,
            f"{metrics.quarantined_rows / raw_total * 100:.1f}%",
            "Isolated with explicit reason codes; never silently dropped",
        ),
        (
            "Valid Open Line-Item Rows",
            metrics.valid_line_item_rows,
            f"{metrics.valid_line_item_rows / raw_total * 100:.1f}%",
            f"Includes {metrics.rolled_up_line_items:,} rolled-up multi-item rows (prevents ABC double-counting)",
        ),
        (
            "Unique Open Tenders Evaluated",
            metrics.unique_open_tenders,
            _fmt_php(metrics.total_open_abc_php),
            "Tender-grain deduplicated universe (1 row per Bid Reference No.)",
        ),
        (
            "Qualified B2B ICT Bids",
            metrics.qualified_tenders,
            f"{metrics.qualification_rate_pct:.2f}% | {_fmt_php(metrics.qualified_pipeline_abc_php)}",
            "Matches vertical, ABC bounds, lead-time buffer, and exclusion guards",
        ),
    ]
    for i, (label, cnt, share, note) in enumerate(funnel_rows):
        fill = zebra_fill if i % 2 else white_fill
        vals = [label, cnt, share, note]
        for col_i, val in enumerate(vals, start=1):
            c = ws_sum.cell(row=row_idx, column=col_i, value=val)
            c.font = bold_font if label.startswith("Qualified") else body_font
            c.fill = fill
            c.border = cell_border
            if col_i == 2:
                c.number_format = "#,##0"
                c.alignment = Alignment(horizontal="right", vertical="center")
            elif col_i == 3:
                c.alignment = Alignment(horizontal="right", vertical="center")
            else:
                c.alignment = Alignment(horizontal="left", vertical="center")
        row_idx += 1

    # Section 2: SLA Urgency Breakdown
    row_idx += 1
    ws_sum[f"A{row_idx}"] = "2. SLA Urgency Breakdown (Remaining Philippine Business Days)"
    ws_sum[f"A{row_idx}"].font = section_font
    row_idx += 1

    sla_headers = ["SLA Tier", "Bid Count", "Qualified ABC (PHP)", "Rule & Sales Action"]
    for col_i, text in enumerate(sla_headers, start=1):
        c = ws_sum.cell(row=row_idx, column=col_i, value=text)
        c.font = th_font
        c.fill = slate_header_fill
        c.alignment = Alignment(horizontal="left" if col_i in (1, 4) else "right", vertical="center")
        c.border = cell_border
    ws_sum.row_dimensions[row_idx].height = 22
    row_idx += 1

    sla_specs = [
        ("CRITICAL", metrics.sla_breakdown["CRITICAL"], metrics.sla_abc_breakdown["CRITICAL"], "<= 3 business days remaining — Escalate today for Bid/No-Bid"),
        ("HIGH", metrics.sla_breakdown["HIGH"], metrics.sla_abc_breakdown["HIGH"], "4-7 business days remaining — Assign owner & request bid docs"),
        ("STANDARD", metrics.sla_breakdown["STANDARD"], metrics.sla_abc_breakdown["STANDARD"], "> 7 business days remaining — Queue for weekly pipeline review"),
        ("EXPIRED", metrics.sla_breakdown["EXPIRED"], None, "Closing date already passed — Quarantined in Exceptions Log"),
    ]
    for tier, cnt, abc_val, desc in sla_specs:
        c1 = ws_sum.cell(row=row_idx, column=1, value=tier)
        c1.fill = sla_fills[tier]
        c1.font = sla_fonts[tier]
        c1.alignment = Alignment(horizontal="center", vertical="center")
        c1.border = cell_border

        c2 = ws_sum.cell(row=row_idx, column=2, value=cnt)
        c2.number_format = "#,##0"
        c2.font = bold_font
        c2.alignment = Alignment(horizontal="right", vertical="center")
        c2.border = cell_border

        c3 = ws_sum.cell(row=row_idx, column=3, value=abc_val if abc_val is not None else "Quarantined")
        if abc_val is not None:
            c3.number_format = "₱#,##0.00"
        c3.font = body_font if abc_val is not None else muted_font
        c3.alignment = Alignment(horizontal="right", vertical="center")
        c3.border = cell_border

        c4 = ws_sum.cell(row=row_idx, column=4, value=desc)
        c4.font = body_font
        c4.alignment = Alignment(horizontal="left", vertical="center")
        c4.border = cell_border
        row_idx += 1

    # Section 3: Data-Quality Exceptions Breakdown
    row_idx += 1
    ws_sum[f"A{row_idx}"] = "3. Data-Quality Exception Queue Breakdown"
    ws_sum[f"A{row_idx}"].font = section_font
    row_idx += 1

    for col_i, text in enumerate(["Exception Code", "Rows Quarantined", "% of Exceptions", "Business Risk Mitigated"], start=1):
        c = ws_sum.cell(row=row_idx, column=col_i, value=text)
        c.font = th_font
        c.fill = slate_header_fill
        c.alignment = Alignment(horizontal="left" if col_i in (1, 4) else "right", vertical="center")
        c.border = cell_border
    ws_sum.row_dimensions[row_idx].height = 22
    row_idx += 1

    exc_explanations = {
        "EXPIRED_PAST_CLOSING": "Prevents sales reps from chasing tenders whose bid windows already closed",
        "INVALID_REFERENCE_ID": "Isolates PhilGEPS 1.5 AMP award-only rows ('0') that have no public bid reference",
        "CANCELLED_OR_FAILED_NOTICE": "Blocks cancelled or failed notices from polluting active B2B forecast",
        "DUPLICATE_RECORD": "Eliminates repeated line-item/tender records that distort lead counts",
        "MISSING_OR_INVALID_CLOSING_DATE": "Prevents unscheduled notices ('NULL' dates) from breaking SLA tiering",
        "INVALID_ABC_AMOUNT": "Quarantines missing/malformed budgets so pipeline PHP totals remain auditable",
        "ALREADY_CLOSED_STATUS": "Blocks Closed/Awarded notices from re-entering live triage queues",
        "CONFLICTING_TENDER_METADATA": "Flags contradictory ABC or closing dates on identical reference IDs for manual review",
        "CLOSING_BEFORE_PUBLISHED": "Flags chronologically impossible source timestamps",
        "MISSING_REQUIRED_FIELD": "Blocks notices missing Procuring Entity or Notice Title",
        "MISSING_OR_INVALID_PUBLISHED_DATE": "Flags unparseable publication dates",
    }
    exc_total = max(metrics.quarantined_rows, 1)
    for i, (code, cnt) in enumerate(metrics.exception_breakdown.items()):
        fill = zebra_fill if i % 2 else white_fill
        vals = [code, cnt, f"{cnt / exc_total * 100:.1f}%", exc_explanations.get(code, "Quarantined by schema contract")]
        for col_i, val in enumerate(vals, start=1):
            c = ws_sum.cell(row=row_idx, column=col_i, value=val)
            c.font = bold_font if col_i == 1 else body_font
            c.fill = fill
            c.border = cell_border
            if col_i == 2:
                c.number_format = "#,##0"
                c.alignment = Alignment(horizontal="right", vertical="center")
            elif col_i == 3:
                c.alignment = Alignment(horizontal="right", vertical="center")
            else:
                c.alignment = Alignment(horizontal="left", vertical="center")
        row_idx += 1

    # Section 4: Top Procuring Agencies
    row_idx += 1
    ws_sum[f"A{row_idx}"] = "4. Top Procuring Agencies (by Qualified Pipeline ABC)"
    ws_sum[f"A{row_idx}"].font = section_font
    row_idx += 1

    for col_i, text in enumerate(["Procuring Entity (Agency)", "Qualified Bids", "Qualified ABC (PHP)", "Critical SLA Bids"], start=1):
        c = ws_sum.cell(row=row_idx, column=col_i, value=text)
        c.font = th_font
        c.fill = slate_header_fill
        c.alignment = Alignment(horizontal="left" if col_i == 1 else "right", vertical="center")
        c.border = cell_border
    ws_sum.row_dimensions[row_idx].height = 22
    row_idx += 1

    for i, ag in enumerate(metrics.top_agencies):
        fill = zebra_fill if i % 2 else white_fill
        vals = [ag["agency"], ag["qualified_bids"], ag["total_abc_php"], ag["critical_bids"]]
        for col_i, val in enumerate(vals, start=1):
            c = ws_sum.cell(row=row_idx, column=col_i, value=val)
            c.font = body_font
            c.fill = fill
            c.border = cell_border
            if col_i in (2, 4):
                c.number_format = "#,##0"
                c.alignment = Alignment(horizontal="right", vertical="center")
            elif col_i == 3:
                c.number_format = "₱#,##0.00"
                c.alignment = Alignment(horizontal="right", vertical="center")
            else:
                c.alignment = Alignment(horizontal="left", vertical="center")
        row_idx += 1

    for col_letter, width in [("A", 46), ("B", 18), ("C", 26), ("D", 62), ("E", 16)]:
        ws_sum.column_dimensions[col_letter].width = width

    # =========================================================================
    # TAB 2: Qualified Bids (Sorted by SLA Urgency -> Lead Score)
    # =========================================================================
    ws_q = wb.create_sheet(title="Qualified Bids")
    ws_q.freeze_panes = "A2"

    q_headers = [
        ("Rank", 7),
        ("SLA Tier", 12),
        ("Lead Score", 11),
        ("Biz Days Left", 13),
        ("Bid Ref No.", 14),
        ("Source System", 14),
        ("Procuring Entity", 36),
        ("Region", 16),
        ("Notice Title", 46),
        ("Procurement Category", 30),
        ("Procurement Mode", 28),
        ("ABC (PHP)", 18),
        ("Line Items", 11),
        ("Published (PHT)", 14),
        ("Closing (PHT)", 24),
        ("Matched Keywords", 26),
        ("Score Breakdown", 34),
        ("Recommended Action", 42),
    ]

    for col_i, (header_text, width) in enumerate(q_headers, start=1):
        c = ws_q.cell(row=1, column=col_i, value=header_text)
        c.font = th_font
        c.fill = navy_fill
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        c.border = cell_border
        ws_q.column_dimensions[get_column_letter(col_i)].width = width
    ws_q.row_dimensions[1].height = 26

    for r_i, bid in enumerate(qualified_bids, start=2):
        row_fill = zebra_fill if r_i % 2 else white_fill
        vals = [
            bid.rank,
            bid.sla_tier,
            bid.lead_score,
            bid.business_days_remaining,
            bid.bid_reference_no,
            bid.source_system,
            bid.procuring_entity,
            bid.region,
            bid.notice_title,
            bid.procurement_category,
            bid.procurement_mode,
            bid.abc_php,
            bid.line_item_count,
            bid.published_date_pht,
            bid.closing_datetime_pht,
            bid.matched_keywords or "(Category Match)",
            bid.score_breakdown,
            bid.recommended_action,
        ]
        for col_i, val in enumerate(vals, start=1):
            c = ws_q.cell(row=r_i, column=col_i, value=_sanitize_spreadsheet_cell(val))
            c.border = cell_border
            if col_i == 2:
                c.fill = sla_fills.get(bid.sla_tier, row_fill)
                c.font = sla_fonts.get(bid.sla_tier, bold_font)
                c.alignment = Alignment(horizontal="center", vertical="center")
            elif col_i in (1, 3, 4, 13):
                c.fill = row_fill
                c.font = bold_font if col_i in (1, 3) else body_font
                c.number_format = "#,##0"
                c.alignment = Alignment(horizontal="right", vertical="center")
            elif col_i == 12:
                c.fill = row_fill
                c.font = bold_font
                c.number_format = "₱#,##0.00"
                c.alignment = Alignment(horizontal="right", vertical="center")
            else:
                c.fill = row_fill
                c.font = body_font
                c.alignment = Alignment(horizontal="left", vertical="center", wrap_text=(col_i in (7, 9, 18)))
        ws_q.row_dimensions[r_i].height = 24

    if qualified_bids:
        ws_q.auto_filter.ref = f"A1:{get_column_letter(len(q_headers))}{len(qualified_bids) + 1}"

    # =========================================================================
    # TAB 3: Exceptions Log
    # =========================================================================
    ws_e = wb.create_sheet(title="Exceptions Log")
    ws_e.freeze_panes = "A2"

    e_headers = [
        ("Source File", 30),
        ("Source System", 14),
        ("CSV Row #", 11),
        ("Bid Ref No.", 14),
        ("Exception Code", 30),
        ("Failure Reason", 56),
        ("Procuring Entity", 34),
        ("Notice Title", 42),
        ("Raw ABC", 16),
        ("Raw Published Date", 18),
        ("Raw Closing Date", 22),
        ("Status at Export", 16),
    ]
    for col_i, (header_text, width) in enumerate(e_headers, start=1):
        c = ws_e.cell(row=1, column=col_i, value=header_text)
        c.font = th_font
        c.fill = slate_header_fill
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        c.border = cell_border
        ws_e.column_dimensions[get_column_letter(col_i)].width = width
    ws_e.row_dimensions[1].height = 26

    exc_badge_fill = PatternFill("solid", fgColor="FFF1F2")
    exc_badge_font = Font(name="Calibri", size=10, bold=True, color="9F1239")

    # Cap Excel preview rows if massive while preserving 100% of records in exceptions_log.csv
    max_excel_exc = 5000
    display_exceptions = exceptions[:max_excel_exc]
    for r_i, exc in enumerate(display_exceptions, start=2):
        row_fill = zebra_fill if r_i % 2 else white_fill
        vals = [
            exc.source_file,
            exc.source_system,
            exc.row_number,
            exc.bid_reference_no,
            exc.exception_code,
            exc.exception_reason,
            exc.procuring_entity,
            exc.notice_title,
            exc.abc_raw,
            exc.published_date_raw,
            exc.closing_date_raw,
            exc.bid_notice_status,
        ]
        for col_i, val in enumerate(vals, start=1):
            c = ws_e.cell(row=r_i, column=col_i, value=_sanitize_spreadsheet_cell(val))
            c.border = cell_border
            if col_i == 5:
                c.fill = exc_badge_fill
                c.font = exc_badge_font
                c.alignment = Alignment(horizontal="left", vertical="center")
            elif col_i == 3:
                c.fill = row_fill
                c.font = body_font
                c.number_format = "#,##0"
                c.alignment = Alignment(horizontal="right", vertical="center")
            else:
                c.fill = row_fill
                c.font = body_font
                c.alignment = Alignment(horizontal="left", vertical="center")

    if len(exceptions) > max_excel_exc:
        note_row = len(display_exceptions) + 2
        ws_e.merge_cells(f"A{note_row}:L{note_row}")
        ws_e[f"A{note_row}"] = (
            f"Note: Showing first {max_excel_exc:,} of {len(exceptions):,} quarantined records in Excel for workbook responsiveness. "
            "Full 100% audit trail is exported in outputs/exceptions_log.csv."
        )
        ws_e[f"A{note_row}"].font = Font(name="Calibri", size=10, italic=True, color="475569")
        ws_e[f"A{note_row}"].fill = sub_header_fill

    if display_exceptions:
        ws_e.auto_filter.ref = f"A1:{get_column_letter(len(e_headers))}{len(display_exceptions) + 1}"

    wb.save(out_path)


def write_dashboard_html(
    qualified_bids: Sequence[QualifiedBid],
    metrics: PipelineMetrics,
    out_path: Path,
) -> None:
    """Render a clean, self-contained 1-page visual HTML dashboard (outputs/dashboard.html)."""
    out_path.parent.mkdir(parents=True, exist_ok=True)

    avg_deal = (
        metrics.qualified_pipeline_abc_php / metrics.qualified_tenders
        if metrics.qualified_tenders
        else 0.0
    )
    exc_rate = (
        metrics.quarantined_rows / metrics.raw_rows_ingested * 100.0
        if metrics.raw_rows_ingested
        else 0.0
    )

    # SLA bar chart rows
    active_total = max(metrics.qualified_tenders, 1)
    sla_meta = [
        ("CRITICAL", "<= 3 biz days", "#DC2626", "#FEE2E2", "#991B1B"),
        ("HIGH", "4-7 biz days", "#D97706", "#FEF3C7", "#92400E"),
        ("STANDARD", "> 7 biz days", "#059669", "#DCFCE7", "#166534"),
    ]
    sla_bars_html = []
    for tier, rule, bar_color, pill_bg, pill_fg in sla_meta:
        cnt = metrics.sla_breakdown.get(tier, 0)
        abc = metrics.sla_abc_breakdown.get(tier, 0.0)
        pct = cnt / active_total * 100.0
        sla_bars_html.append(
            f"""
            <div class="bar-row">
              <div class="bar-meta">
                <div>
                  <span class="pill" style="background:{pill_bg};color:{pill_fg};">{tier}</span>
                  <span class="muted small">{html.escape(rule)}</span>
                </div>
                <div class="bar-val"><strong>{cnt:,} bids</strong> <span class="muted">({_fmt_php_compact(abc)})</span></div>
              </div>
              <div class="bar-track">
                <div class="bar-fill" style="width:{max(pct, 2.0 if cnt else 0.0):.1f}%;background:{bar_color};"></div>
              </div>
            </div>
            """
        )

    expired_cnt = metrics.sla_breakdown.get("EXPIRED", 0)
    sla_bars_html.append(
        f"""
        <div class="expired-callout">
          <span class="pill" style="background:#E2E8F0;color:#475569;">EXPIRED</span>
          <span><strong>{expired_cnt:,}</strong> past-closing notice rows automatically quarantined to <code>exceptions_log.csv</code> (0 leaked into sales queue).</span>
        </div>
        """
    )

    # Exceptions breakdown bars
    max_exc = max(metrics.exception_breakdown.values(), default=1)
    exc_labels = {
        "EXPIRED_PAST_CLOSING": "Already Closed / Past Deadline",
        "INVALID_REFERENCE_ID": "Invalid Ref ID (e.g. PhilGEPS 1.5 '0')",
        "CANCELLED_OR_FAILED_NOTICE": "Cancelled or Failed Notice",
        "DUPLICATE_RECORD": "Duplicate Line-Item / Tender Row",
        "CLOSING_BEFORE_PUBLISHED": "Closing Date Precedes Publish Date",
        "MISSING_OR_INVALID_CLOSING_DATE": "Missing or 'NULL' Closing Date",
        "INVALID_ABC_AMOUNT": "Malformed / Zero ABC Budget",
        "ALREADY_CLOSED_STATUS": "Already Closed / Awarded Status",
        "CONFLICTING_TENDER_METADATA": "Conflicting ABC or Closing Date",
    }
    exc_bars_html = []
    for code, cnt in list(metrics.exception_breakdown.items())[:6]:
        pct = cnt / max_exc * 100.0
        label = exc_labels.get(code, code)
        row_unit = "row" if cnt == 1 else "rows"
        exc_bars_html.append(
            f"""
            <div class="bar-row">
              <div class="bar-meta">
                <div class="exc-name" title="{html.escape(code)}">{html.escape(label)}</div>
                <div class="bar-val"><strong>{cnt:,}</strong> <span class="muted small">{row_unit}</span></div>
              </div>
              <div class="bar-track">
                <div class="bar-fill" style="width:{max(pct, 2.0):.1f}%;background:#E11D48;"></div>
              </div>
            </div>
            """
        )
    if not exc_bars_html:
        exc_bars_html.append('<p class="muted">No data-quality exceptions detected in this run.</p>')

    # Top Procuring Agencies bars
    max_ag_abc = max((float(a["total_abc_php"]) for a in metrics.top_agencies), default=1.0)
    agency_bars_html = []
    for ag in metrics.top_agencies[:6]:
        pct = float(ag["total_abc_php"]) / max_ag_abc * 100.0
        crit_badge = (
            f' <span class="mini-crit">{ag["critical_bids"]} CRITICAL</span>'
            if ag["critical_bids"]
            else ""
        )
        agency_bars_html.append(
            f"""
            <div class="bar-row">
              <div class="bar-meta">
                <div class="agency-name" title="{html.escape(str(ag['agency']))}">{html.escape(str(ag['agency']))}</div>
                <div class="bar-val"><strong>{_fmt_php_compact(float(ag['total_abc_php']))}</strong> <span class="muted small">({ag['qualified_bids']} bid{'s' if ag['qualified_bids'] != 1 else ''})</span>{crit_badge}</div>
              </div>
              <div class="bar-track">
                <div class="bar-fill" style="width:{max(pct, 3.0):.1f}%;background:#2563EB;"></div>
              </div>
            </div>
            """
        )

    # Regional breakdown pills/bars
    region_rows_html = []
    for reg in metrics.region_breakdown[:8]:
        region_rows_html.append(
            f"""
            <tr>
              <td><strong>{html.escape(str(reg['region']))}</strong></td>
              <td class="num">{reg['qualified_bids']:,}</td>
              <td class="num">{_fmt_php(float(reg['total_abc_php']))}</td>
            </tr>
            """
        )

    # Prioritized Sales Queue (Top 15 Qualified Bids)
    pill_styles = {
        "CRITICAL": "background:#FEE2E2;color:#991B1B;",
        "HIGH": "background:#FEF3C7;color:#92400E;",
        "STANDARD": "background:#DCFCE7;color:#166534;",
    }
    queue_rows_html = []
    for bid in qualified_bids[:15]:
        pstyle = pill_styles.get(bid.sla_tier, "")
        title_short = bid.notice_title if len(bid.notice_title) <= 85 else bid.notice_title[:82] + "..."
        pe_short = bid.procuring_entity if len(bid.procuring_entity) <= 44 else bid.procuring_entity[:41] + "..."
        queue_rows_html.append(
            f"""
            <tr>
              <td class="num"><strong>#{bid.rank}</strong></td>
              <td><span class="pill" style="{pstyle}">{bid.sla_tier}</span></td>
              <td class="num"><strong>{bid.lead_score}</strong><div class="muted xs">{html.escape(bid.score_breakdown)}</div></td>
              <td class="num"><strong>{bid.business_days_remaining}d</strong><div class="muted xs">{html.escape(bid.closing_datetime_pht.replace(' (EOD assumed)', '*'))}</div></td>
              <td><code>{html.escape(bid.bid_reference_no)}</code><div class="muted xs">{html.escape(bid.source_system)}</div></td>
              <td><strong>{html.escape(pe_short)}</strong><div class="muted xs">{html.escape(bid.region)}</div></td>
              <td title="{html.escape(bid.notice_title)}">{html.escape(title_short)}<div class="muted xs">{html.escape(bid.procurement_category)} · {bid.line_item_count} item(s)</div></td>
              <td class="num"><strong>{_fmt_php(bid.abc_php)}</strong></td>
            </tr>
            """
        )

    replay_note = (
        f"Historical Replay on Official 2026 Q3 Open Data (Evaluated as of {html.escape(metrics.as_of_datetime_pht)})"
        if metrics.historical_replay_mode
        else f"Live Export Mode (Evaluated as of {html.escape(metrics.as_of_datetime_pht)})"
    )

    page = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>PhilGEPS B2B Bid Triage &amp; Pipeline Dashboard</title>
  <style>
    :root {{
      --bg: #F8FAFC;
      --card: #FFFFFF;
      --navy: #0F172A;
      --slate: #334155;
      --muted: #64748B;
      --border: #E2E8F0;
      --blue: #2563EB;
      --green: #059669;
      --amber: #D97706;
      --red: #DC2626;
    }}
    * {{ box-sizing: border-box; margin: 0; padding: 0; }}
    body {{
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, Helvetica, Arial, sans-serif;
      background: var(--bg);
      color: var(--navy);
      line-height: 1.45;
      padding: 24px;
    }}
    .container {{ max-width: 1320px; margin: 0 auto; }}
    .header {{
      background: linear-gradient(135deg, #0F172A 0%, #1E293B 100%);
      color: #FFFFFF;
      border-radius: 14px;
      padding: 24px 28px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 20px;
      margin-bottom: 20px;
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.12);
    }}
    .header h1 {{ font-size: 22px; font-weight: 700; letter-spacing: -0.02em; margin-bottom: 6px; }}
    .header p {{ color: #CBD5E1; font-size: 13px; }}
    .badges {{ display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }}
    .badge {{
      background: rgba(255,255,255,0.1);
      border: 1px solid rgba(255,255,255,0.18);
      color: #F8FAFC;
      padding: 5px 11px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
    }}
    .badge-ok {{ background: rgba(16,185,129,0.2); border-color: rgba(16,185,129,0.45); color: #A7F3D0; }}

    .kpi-grid {{
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 16px;
      margin-bottom: 20px;
    }}
    .kpi-card {{
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 18px 20px;
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
    }}
    .kpi-label {{ font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }}
    .kpi-value {{ font-size: 28px; font-weight: 800; color: var(--navy); margin: 6px 0 4px; letter-spacing: -0.02em; }}
    .kpi-sub {{ font-size: 12px; color: var(--muted); }}
    .kpi-accent-blue {{ border-top: 3px solid var(--blue); }}
    .kpi-accent-green {{ border-top: 3px solid var(--green); }}
    .kpi-accent-amber {{ border-top: 3px solid var(--amber); }}
    .kpi-accent-red {{ border-top: 3px solid var(--red); }}

    .grid-2 {{
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 16px;
      margin-bottom: 20px;
    }}
    .card {{
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 20px 22px;
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
    }}
    .card-header {{
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 14px;
      border-bottom: 1px solid var(--border);
      padding-bottom: 10px;
    }}
    .card-title {{ font-size: 15px; font-weight: 700; color: var(--navy); }}
    .card-sub {{ font-size: 12px; color: var(--muted); }}

    .bar-row {{ margin-bottom: 12px; }}
    .bar-meta {{
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      font-size: 13px;
      margin-bottom: 5px;
    }}
    .agency-name, .exc-name {{
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 65%;
      font-weight: 600;
      color: var(--slate);
    }}
    .bar-val {{ white-space: nowrap; font-size: 13px; }}
    .bar-track {{
      height: 10px;
      background: #F1F5F9;
      border-radius: 999px;
      overflow: hidden;
    }}
    .bar-fill {{ height: 100%; border-radius: 999px; }}

    .pill {{
      display: inline-block;
      padding: 2px 9px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.03em;
    }}
    .mini-crit {{
      display: inline-block;
      background: #FEE2E2;
      color: #991B1B;
      font-size: 10px;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 999px;
      margin-left: 4px;
    }}
    .expired-callout {{
      margin-top: 14px;
      padding: 10px 12px;
      background: #F8FAFC;
      border: 1px dashed #CBD5E1;
      border-radius: 8px;
      font-size: 12px;
      color: var(--slate);
      display: flex;
      align-items: center;
      gap: 10px;
    }}

    .funnel-grid {{
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      margin-bottom: 14px;
    }}
    .funnel-step {{
      background: #F8FAFC;
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 10px 12px;
    }}
    .funnel-step .f-lbl {{ font-size: 11px; color: var(--muted); font-weight: 600; text-transform: uppercase; }}
    .funnel-step .f-num {{ font-size: 18px; font-weight: 800; color: var(--navy); margin-top: 2px; }}

    table {{ width: 100%; border-collapse: collapse; font-size: 12.5px; }}
    th {{
      text-align: left;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--muted);
      background: #F8FAFC;
      border-bottom: 1px solid var(--border);
      padding: 9px 10px;
    }}
    td {{
      padding: 9px 10px;
      border-bottom: 1px solid #F1F5F9;
      vertical-align: top;
    }}
    tr:hover td {{ background: #F8FAFC; }}
    .num {{ text-align: right; white-space: nowrap; }}
    .muted {{ color: var(--muted); }}
    .small {{ font-size: 12px; }}
    .xs {{ font-size: 11px; margin-top: 2px; }}
    code {{
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 11.5px;
      background: #F1F5F9;
      padding: 1px 5px;
      border-radius: 4px;
      color: #0F172A;
    }}
    .footer {{
      margin-top: 18px;
      font-size: 11.5px;
      color: var(--muted);
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 12px;
    }}
    @media (max-width: 1000px) {{
      .kpi-grid {{ grid-template-columns: repeat(2, 1fr); }}
      .grid-2 {{ grid-template-columns: 1fr; }}
    }}
  </style>
</head>
<body>
  <div class="container">
    <header class="header">
      <div>
        <h1>PhilGEPS B2B Bid Triage &amp; Pipeline Tracker</h1>
        <p>Target Vertical: <strong>{html.escape(metrics.supplier_vertical)}</strong> &nbsp;·&nbsp; {replay_note}</p>
      </div>
      <div class="badges">
        <span class="badge badge-ok">100% Reconciled · 0 Silent Drops</span>
        <span class="badge">Asia/Manila (PHT) SLA Engine</span>
        <span class="badge">PhilGEPS 1.5 + mPhilGEPS</span>
      </div>
    </header>

    <section class="kpi-grid">
      <div class="kpi-card kpi-accent-blue">
        <div class="kpi-label">Raw Notices Processed</div>
        <div class="kpi-value">{metrics.raw_rows_ingested:,}</div>
        <div class="kpi-sub">{metrics.unique_open_tenders:,} unique open tenders rolled up from {metrics.valid_line_item_rows:,} valid rows</div>
      </div>
      <div class="kpi-card kpi-accent-green">
        <div class="kpi-label">Qualified B2B Bids</div>
        <div class="kpi-value">{metrics.qualified_tenders:,}</div>
        <div class="kpi-sub"><strong>{metrics.qualification_rate_pct:.1f}%</strong> qualification rate ({metrics.sla_breakdown['CRITICAL']:,} CRITICAL · {metrics.sla_breakdown['HIGH']:,} HIGH)</div>
      </div>
      <div class="kpi-card kpi-accent-amber">
        <div class="kpi-label">Qualified Pipeline ABC</div>
        <div class="kpi-value">{_fmt_php_compact(metrics.qualified_pipeline_abc_php)}</div>
        <div class="kpi-sub">{_fmt_php(metrics.qualified_pipeline_abc_php)} total · Avg {_fmt_php_compact(avg_deal)}/bid</div>
      </div>
      <div class="kpi-card kpi-accent-red">
        <div class="kpi-label">Quarantined Exceptions</div>
        <div class="kpi-value">{metrics.quarantined_rows:,}</div>
        <div class="kpi-sub"><strong>{exc_rate:.1f}%</strong> of raw rows isolated to <code>exceptions_log.csv</code></div>
      </div>
    </section>

    <section class="grid-2">
      <div class="card">
        <div class="card-header">
          <div class="card-title">SLA Urgency Breakdown</div>
          <div class="card-sub">Philippine business days remaining (Mon–Fri, excl. holidays)</div>
        </div>
        {''.join(sla_bars_html)}
      </div>
      <div class="card">
        <div class="card-header">
          <div class="card-title">Data-Quality Exception Queue</div>
          <div class="card-sub">Every rejected row logged with explicit failure code</div>
        </div>
        {''.join(exc_bars_html)}
      </div>
    </section>

    <section class="grid-2">
      <div class="card">
        <div class="card-header">
          <div class="card-title">Top Procuring Agencies</div>
          <div class="card-sub">Ranked by Qualified ICT Pipeline ABC (PHP)</div>
        </div>
        {''.join(agency_bars_html) if agency_bars_html else '<p class="muted">No qualified bids.</p>'}
      </div>
      <div class="card">
        <div class="card-header">
          <div class="card-title">Reconciliation Funnel &amp; Regional Coverage</div>
          <div class="card-sub">Tender-grain ABC (no multi-line-item double-counting)</div>
        </div>
        <div class="funnel-grid">
          <div class="funnel-step">
            <div class="f-lbl">Future-Excluded</div>
            <div class="f-num">{metrics.future_published_excluded_rows:,}</div>
          </div>
          <div class="funnel-step">
            <div class="f-lbl">Items Rolled Up</div>
            <div class="f-num">{metrics.rolled_up_line_items:,}</div>
          </div>
          <div class="funnel-step">
            <div class="f-lbl">Lead-Time Blocked</div>
            <div class="f-num">{metrics.insufficient_lead_time_tenders:,}</div>
          </div>
        </div>
        <table>
          <thead>
            <tr>
              <th>Region</th>
              <th class="num">Qualified Bids</th>
              <th class="num">Qualified ABC (PHP)</th>
            </tr>
          </thead>
          <tbody>
            {''.join(region_rows_html) if region_rows_html else '<tr><td colspan="3" class="muted">None</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <div class="card-header">
        <div class="card-title">Prioritized Sales Action Queue (Top {min(len(qualified_bids), 15)} of {len(qualified_bids):,} Qualified Bids)</div>
        <div class="card-sub">Sorted deterministically: SLA Urgency → Lead Score → Business Days Left → ABC (* = 17:00 PHT EOD assumed for date-only PhilGEPS 1.5 closing)</div>
      </div>
      <table>
        <thead>
          <tr>
            <th class="num">Rank</th>
            <th>SLA</th>
            <th class="num">Score</th>
            <th class="num">Window</th>
            <th>Ref ID</th>
            <th>Procuring Entity</th>
            <th>Notice Title &amp; Category</th>
            <th class="num">ABC (PHP)</th>
          </tr>
        </thead>
        <tbody>
          {''.join(queue_rows_html) if queue_rows_html else '<tr><td colspan="8" class="muted">No qualified bids matched supplier_profile.yaml.</td></tr>'}
        </tbody>
      </table>
    </section>

    <footer class="footer">
      <div><strong>Data Provenance:</strong> Unmodified slices of official PhilGEPS 1.5 &amp; mPhilGEPS 2026 Q3 Open Data CSV exports ({html.escape(', '.join(metrics.input_files))}). Zero synthetic or fabricated tenders.</div>
      <div>Generated: {html.escape(metrics.run_timestamp_pht)}</div>
    </footer>
  </div>
</body>
</html>
"""
    out_path.write_text(page, encoding="utf-8")
