"""Deterministic ingestion and normalization for official PhilGEPS 1.5 and mPhilGEPS CSV exports."""

from __future__ import annotations

import csv
import math
import re
from datetime import datetime
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Sequence, Tuple
from zoneinfo import ZoneInfo

from src.models import RawNoticeRow

MANILA_TZ = ZoneInfo("Asia/Manila")

NULL_SENTINELS = frozenset({"", "null", "none", "n/a", "na", "-", "--"})

# Canonical Philippine region capitalization map to fix real casing drift in mPhilGEPS exports
REGION_CANONICAL_MAP: Dict[str, str] = {
    "ncr": "NCR",
    "car": "CAR",
    "barmm": "BARMM",
    "armm": "BARMM",
    "caraga": "Caraga",
    "negros island region": "Negros Island Region",
    "region i": "Region I",
    "region ii": "Region II",
    "region iii": "Region III",
    "region iv-a": "Region IV-A",
    "region iv-b": "Region IV-B",
    "region v": "Region V",
    "region vi": "Region VI",
    "region vii": "Region VII",
    "region viii": "Region VIII",
    "region ix": "Region IX",
    "region x": "Region X",
    "region xi": "Region XI",
    "region xii": "Region XII",
    "region xiii": "Caraga",
}

_CURRENCY_PREFIX_RE = re.compile(r"^(?:php|ph₱|₱|p\s+)", re.IGNORECASE)

# Observed date/datetime formats across PhilGEPS 1.5 CSV, mPhilGEPS CSV, and live notices portal
_DATETIME_FORMATS: Tuple[Tuple[str, bool], ...] = (
    ("%d-%b-%Y %I:%M %p", True),   # mPhilGEPS Closing Date: "21-Jul-2026 02:00 PM"
    ("%d-%b-%Y %H:%M:%S", True),
    ("%d-%b-%Y %H:%M", True),
    ("%d/%m/%Y %I:%M %p", True),   # Live notices portal: "24/08/2029 9:00 AM"
    ("%d/%m/%Y %H:%M:%S", True),
    ("%d/%m/%Y %H:%M", True),
    ("%Y-%m-%d %I:%M:%S %p", True),
    ("%Y-%m-%d %I:%M %p", True),
    ("%Y-%m-%d %H:%M:%S", True),
    ("%Y-%m-%d %H:%M", True),
    ("%d-%b-%Y", False),           # mPhilGEPS Published Date: "14-Jul-2026"
    ("%d/%m/%Y", False),           # PhilGEPS 1.5 Published & Closing Date: "3/9/2026", "20/08/2026"
    ("%Y-%m-%d", False),
)


def clean_text(value: Optional[str]) -> str:
    """Normalize whitespace and treat literal NULL sentinels as empty string."""
    if value is None:
        return ""
    stripped = " ".join(value.strip().split())
    if stripped.lower() in NULL_SENTINELS:
        return ""
    return stripped


def normalize_region(raw: Optional[str]) -> str:
    """Canonicalize region labels (e.g., 'CARAGA' -> 'Caraga', 'NEGROS ISLAND REGION' -> 'Negros Island Region')."""
    cleaned = clean_text(raw)
    if not cleaned:
        return ""
    return REGION_CANONICAL_MAP.get(cleaned.lower(), cleaned)


def parse_abc_php(raw: Optional[str]) -> Optional[float]:
    """Parse Approved Budget for the Contract (ABC) into a finite float in PHP.

    Handles plain integers ('324000'), decimals ('440000.00'), comma-grouped values,
    and prefixed currency labels ('PHP 2,181,000.00', '₱1,500,000').
    Returns None if missing or malformed; preserves <= 0 numeric values so the
    validator can emit an explicit non-positive ABC exception.
    """
    if raw is None:
        return None
    text = raw.strip()
    if text.lower() in NULL_SENTINELS:
        return None
    text = _CURRENCY_PREFIX_RE.sub("", text).strip()
    text = text.replace(",", "").replace(" ", "")
    if not text:
        return None
    try:
        value = float(text)
    except ValueError:
        return None
    if not math.isfinite(value):
        return None
    return round(value, 2)


def parse_philgeps_datetime(
    raw: Optional[str],
    *,
    is_closing: bool = False,
    tz: ZoneInfo = MANILA_TZ,
) -> Tuple[Optional[datetime], bool]:
    """Parse real PhilGEPS date/datetime strings into timezone-aware Asia/Manila datetimes.

    Returns:
        (parsed_datetime_or_None, closing_time_assumed)
        When a date-only string is parsed for a closing date (standard in PhilGEPS 1.5 CSVs),
        time defaults deterministically to 17:00:00 Asia/Manila (end of PH business day)
        and closing_time_assumed is True.
    """
    if raw is None:
        return None, False
    text = " ".join(raw.strip().split())
    if text.lower() in NULL_SENTINELS:
        return None, False

    # Support ISO-8601 strings with explicit timezone offsets (e.g. UTC or +08:00)
    if "T" in text:
        try:
            iso_text = text[:-1] + "+00:00" if text.endswith("Z") else text
            parsed_iso = datetime.fromisoformat(iso_text)
            if parsed_iso.tzinfo is None:
                return parsed_iso.replace(tzinfo=tz), False
            return parsed_iso.astimezone(tz), False
        except ValueError:
            pass

    for fmt, has_time in _DATETIME_FORMATS:
        try:
            dt = datetime.strptime(text, fmt)
            if has_time:
                return dt.replace(tzinfo=tz), False
            if is_closing:
                return dt.replace(hour=17, minute=0, second=0, tzinfo=tz), True
            return dt.replace(hour=0, minute=0, second=0, tzinfo=tz), False
        except ValueError:
            continue

    return None, False


def detect_schema_system(headers: Sequence[str]) -> str:
    """Auto-detect official PhilGEPS 1.5 vs mPhilGEPS CSV export schema from headers."""
    normalized = {h.strip() for h in headers}
    if "Bid Reference No." not in normalized or "Procuring Entity (PE)" not in normalized:
        raise ValueError(
            "Unrecognized CSV schema: expected official PhilGEPS 1.5 or mPhilGEPS headers "
            "containing 'Bid Reference No.' and 'Procuring Entity (PE)'."
        )
    if "Approved Budget for the Contract (ABC)" in normalized:
        return "mPhilGEPS"
    if "Approved Budget of the Contract" in normalized:
        return "PhilGEPS 1.5"
    raise ValueError(
        "Unrecognized PhilGEPS CSV variant: missing both 'Approved Budget of the Contract' "
        "(PhilGEPS 1.5) and 'Approved Budget for the Contract (ABC)' (mPhilGEPS)."
    )


def _first_index_map(headers: Sequence[str]) -> Dict[str, int]:
    """Map header name -> FIRST column index.

    Crucial for official mPhilGEPS CSVs where 'Item/Lot Name' appears twice
    (column 21 for line-item name and column 30 for award item name). Using
    first-index lookup prevents silent column overwrite that csv.DictReader causes.
    """
    mapping: Dict[str, int] = {}
    for idx, col in enumerate(headers):
        key = col.strip()
        if key not in mapping:
            mapping[key] = idx
    return mapping


def _cell(row: Sequence[str], col_map: Dict[str, int], *candidate_names: str) -> str:
    """Safely extract raw cell value by first matching header name."""
    for name in candidate_names:
        idx = col_map.get(name)
        if idx is not None and idx < len(row):
            return row[idx].strip()
    return ""


def load_philgeps_csv(csv_path: Path | str) -> Tuple[str, List[RawNoticeRow]]:
    """Ingest a single PhilGEPS 1.5 or mPhilGEPS CSV file into RawNoticeRow records."""
    path = Path(csv_path)
    rows: List[RawNoticeRow] = []

    with path.open("r", encoding="utf-8-sig", newline="") as fh:
        reader = csv.reader(fh)
        try:
            headers = next(reader)
        except StopIteration as exc:
            raise ValueError(f"Input CSV is empty: {path}") from exc

        source_system = detect_schema_system(headers)
        col_map = _first_index_map(headers)

        for row_num, raw_row in enumerate(reader, start=1):
            # Skip completely empty trailing lines
            if not any(cell.strip() for cell in raw_row):
                continue

            rows.append(
                RawNoticeRow(
                    source_file=path.name,
                    source_system=source_system,
                    row_number=row_num,
                    bid_reference_no=_cell(raw_row, col_map, "Bid Reference No."),
                    solicitation_no=_cell(raw_row, col_map, "Solicitation No."),
                    procuring_entity=_cell(raw_row, col_map, "Procuring Entity (PE)"),
                    region=_cell(raw_row, col_map, "Region"),
                    province=_cell(raw_row, col_map, "Province"),
                    city_municipality=_cell(raw_row, col_map, "City/Municipality"),
                    area_of_delivery=_cell(raw_row, col_map, "Area of Delivery/Project Location"),
                    notice_title=_cell(raw_row, col_map, "Notice Title"),
                    classification=_cell(raw_row, col_map, "Classification"),
                    procurement_mode=_cell(raw_row, col_map, "Procurement Mode"),
                    procurement_category=_cell(raw_row, col_map, "Procurement Category"),
                    abc_raw=_cell(
                        raw_row,
                        col_map,
                        "Approved Budget of the Contract",
                        "Approved Budget for the Contract (ABC)",
                    ),
                    published_date_raw=_cell(raw_row, col_map, "Published Date"),
                    closing_date_raw=_cell(raw_row, col_map, "Closing Date"),
                    delivery_period=_cell(
                        raw_row,
                        col_map,
                        "Delivery Period",
                        "Delivery Period/Contract Duration",
                    ),
                    bid_notice_status=_cell(raw_row, col_map, "Bid Notice Status"),
                    line_item_no=_cell(raw_row, col_map, "Line Item No"),
                    item_code=_cell(raw_row, col_map, "Item Code"),
                    item_name=_cell(raw_row, col_map, "Item Name", "Item/Lot Name"),
                    item_description=_cell(raw_row, col_map, "Item Description", "Item/Lot Description"),
                    quantity=_cell(raw_row, col_map, "Quantity"),
                    uom=_cell(raw_row, col_map, "UOM", "Unit of Measure"),
                    item_budget_raw=_cell(raw_row, col_map, "Item Budget"),
                    award_reference_no=_cell(raw_row, col_map, "Award Reference No."),
                )
            )

    return source_system, rows


def load_input_files(input_paths: Iterable[Path | str]) -> Tuple[List[str], List[RawNoticeRow]]:
    """Ingest one or more PhilGEPS CSV files (or all CSVs inside directories)."""
    resolved_files: List[Path] = []
    for item in input_paths:
        p = Path(item)
        if p.is_dir():
            resolved_files.extend(sorted(p.glob("*.csv")))
        elif p.is_file():
            resolved_files.append(p)
        else:
            raise FileNotFoundError(f"Input path does not exist: {p}")

    if not resolved_files:
        raise ValueError("No CSV files found to ingest.")

    all_rows: List[RawNoticeRow] = []
    file_names: List[str] = []
    for csv_file in resolved_files:
        _, file_rows = load_philgeps_csv(csv_file)
        file_names.append(csv_file.name)
        all_rows.extend(file_rows)

    return file_names, all_rows
