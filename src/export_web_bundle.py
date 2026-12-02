"""Export verified Python pipeline outputs (including open tenders for live rule tuning) to web/public/."""

from __future__ import annotations

import csv
import json
import shutil
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from typing import Dict, List

from src.ingest import MANILA_TZ, load_input_files
from src.validate import validate_and_rollup


def export_web_bundle(
    raw_dir: Path = Path("data/raw"),
    outputs_dir: Path = Path("outputs"),
    web_public_dir: Path = Path("web/public"),
    as_of_iso: str = "2026-07-15 09:00",
    max_exception_preview: int = 250,
) -> Path:
    """Package verified Python outputs + validated open tenders for instant zero-server interaction."""
    metrics_path = outputs_dir / "summary_metrics.json"
    qual_csv_path = outputs_dir / "qualified_bids.csv"
    exc_csv_path = outputs_dir / "exceptions_log.csv"
    xlsx_path = outputs_dir / "b2b_bid_pipeline.xlsx"

    metrics = json.loads(metrics_path.read_text(encoding="utf-8"))

    # Export all validated open tenders (tender grain) so live vertical/ABC/SLCC rule tuning
    # runs deterministically in <10ms on the full 1,333-tender universe without re-uploading CSVs.
    as_of_dt = datetime.strptime(as_of_iso, "%Y-%m-%d %H:%M").replace(tzinfo=MANILA_TZ)
    _, raw_rows = load_input_files([raw_dir])
    validation = validate_and_rollup(
        raw_rows=raw_rows,
        as_of_dt=as_of_dt,
        tz=MANILA_TZ,
        historical_replay_mode=bool(metrics.get("historical_replay_mode", True)),
    )

    open_tenders: List[Dict[str, object]] = []
    for t in validation.tenders:
        open_tenders.append(
            {
                "s": t.source_system,
                "r": t.bid_reference_no,
                "sol": t.solicitation_no,
                "pe": t.procuring_entity,
                "reg": t.region,
                "prov": t.province,
                "area": t.area_of_delivery,
                "title": t.notice_title,
                "cls": t.classification,
                "mode": t.procurement_mode,
                "cat": t.procurement_category,
                "abc": t.abc_php,
                "pub": t.published_at.strftime("%Y-%m-%d"),
                "close": t.closing_at.strftime("%Y-%m-%d %H:%M"),
                "eod": t.closing_time_assumed,
                "del": t.delivery_period,
                "st": t.bid_notice_status,
                "cnt": t.line_item_count,
                "items": t.line_items_summary,
            }
        )

    qualified_bids: List[Dict[str, object]] = []
    with qual_csv_path.open("r", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            qualified_bids.append(
                {
                    "rank": int(row["rank"]),
                    "sla_tier": row["sla_tier"],
                    "lead_score": int(row["lead_score"]),
                    "score_breakdown": row["score_breakdown"],
                    "business_days_remaining": int(row["business_days_remaining"]),
                    "calendar_days_remaining": int(row["calendar_days_remaining"]),
                    "source_system": row["source_system"],
                    "bid_reference_no": row["bid_reference_no"],
                    "solicitation_no": row["solicitation_no"],
                    "procuring_entity": row["procuring_entity"],
                    "region": row["region"],
                    "area_of_delivery": row["area_of_delivery"],
                    "notice_title": row["notice_title"],
                    "classification": row["classification"],
                    "procurement_mode": row["procurement_mode"],
                    "procurement_category": row["procurement_category"],
                    "abc_php": float(row["abc_php"]),
                    "published_date_pht": row["published_date_pht"],
                    "closing_datetime_pht": row["closing_datetime_pht"],
                    "delivery_period": row["delivery_period"],
                    "line_item_count": int(row["line_item_count"]),
                    "matched_category": row["matched_category"].lower() == "true",
                    "matched_keywords": row["matched_keywords"],
                    "priority_region_match": row["priority_region_match"].lower() == "true",
                    "priority_agency_match": row["priority_agency_match"].lower() == "true",
                    "notice_status_at_export": row["notice_status_at_export"],
                    "recommended_action": row["recommended_action"],
                }
            )

    by_code: Dict[str, List[Dict[str, object]]] = defaultdict(list)
    total_exceptions = 0
    with exc_csv_path.open("r", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            total_exceptions += 1
            code = row["exception_code"]
            if len(by_code[code]) < 70:
                by_code[code].append(
                    {
                        "source_file": row["source_file"],
                        "source_system": row["source_system"],
                        "row_number": int(row["row_number"]),
                        "bid_reference_no": row["bid_reference_no"],
                        "exception_code": code,
                        "exception_reason": row["exception_reason"],
                        "procuring_entity": row["procuring_entity"],
                        "notice_title": row["notice_title"],
                        "abc_raw": row["abc_raw"],
                        "published_date_raw": row["published_date_raw"],
                        "closing_date_raw": row["closing_date_raw"],
                        "bid_notice_status": row["bid_notice_status"],
                    }
                )

    exceptions_preview: List[Dict[str, object]] = []
    ordered_codes = sorted(by_code.keys(), key=lambda c: len(by_code[c]))
    idx = 0
    while len(exceptions_preview) < max_exception_preview:
        added = False
        for code in ordered_codes:
            if idx < len(by_code[code]) and len(exceptions_preview) < max_exception_preview:
                exceptions_preview.append(by_code[code][idx])
                added = True
        if not added:
            break
        idx += 1

    data_dir = web_public_dir / "data"
    downloads_dir = web_public_dir / "downloads"
    data_dir.mkdir(parents=True, exist_ok=True)
    downloads_dir.mkdir(parents=True, exist_ok=True)

    bundle = {
        "bundle_source": "Verified Python Pipeline Output (Official 2026 Q3 PhilGEPS 1.5 + mPhilGEPS)",
        "metrics": metrics,
        "qualified_bids": qualified_bids,
        "open_tenders": open_tenders,
        "exceptions_preview": exceptions_preview,
        "exceptions_total_count": total_exceptions,
    }
    bundle_path = data_dir / "demo_bundle.json"
    bundle_path.write_text(json.dumps(bundle, separators=(",", ":")), encoding="utf-8")

    for src_file in (xlsx_path, qual_csv_path, exc_csv_path):
        if src_file.exists():
            shutil.copy2(src_file, downloads_dir / src_file.name)

    return bundle_path


if __name__ == "__main__":
    out = export_web_bundle()
    print(f"Exported verified web bundle -> {out} ({out.stat().st_size / 1024:.1f} KB)")
