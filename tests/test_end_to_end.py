"""End-to-end QA test using strictly isolated synthetic fixtures in tests/fixtures/."""

from __future__ import annotations

import csv
import json
from datetime import datetime
from pathlib import Path

from openpyxl import load_workbook

from src.ingest import MANILA_TZ
from src.run_pipeline import run_pipeline

REPO_ROOT = Path(__file__).parents[1]
FIXTURES_DIR = Path(__file__).parent / "fixtures"
CONFIG_PATH = REPO_ROOT / "config" / "supplier_profile.yaml"


def test_end_to_end_pipeline_outputs_and_reconciliation(tmp_path: Path) -> None:
    as_of = datetime(2026, 7, 15, 9, 0, tzinfo=MANILA_TZ)

    metrics = run_pipeline(
        input_paths=[FIXTURES_DIR],
        config_path=CONFIG_PATH,
        output_dir=tmp_path,
        as_of_dt=as_of,
        historical_replay_mode=False,
    )

    # 10 rows (PhilGEPS 1.5 fixture) + 5 rows (mPhilGEPS fixture) = 15 raw rows
    assert metrics.raw_rows_ingested == 15
    assert (
        metrics.valid_line_item_rows
        + metrics.quarantined_rows
        + metrics.future_published_excluded_rows
        == metrics.raw_rows_ingested
    )
    assert metrics.qualified_tenders + metrics.disqualified_tenders == metrics.unique_open_tenders

    # Expected qualified bids: SYN-1001 (CRITICAL, 2 biz days), MSYN-2001 (HIGH, 5 biz days), MSYN-2002 (STANDARD, 10 biz days)
    assert metrics.qualified_tenders == 3
    assert metrics.sla_breakdown["CRITICAL"] == 1
    assert metrics.sla_breakdown["HIGH"] == 1
    assert metrics.sla_breakdown["STANDARD"] == 1
    assert metrics.insufficient_lead_time_tenders == 1  # MSYN-2003 same-day closing

    # Verify all 5 deliverables exist and have valid structure
    xlsx_path = tmp_path / "b2b_bid_pipeline.xlsx"
    qual_csv = tmp_path / "qualified_bids.csv"
    exc_csv = tmp_path / "exceptions_log.csv"
    metrics_json = tmp_path / "summary_metrics.json"
    dash_html = tmp_path / "dashboard.html"

    for p in (xlsx_path, qual_csv, exc_csv, metrics_json, dash_html):
        assert p.exists() and p.stat().st_size > 0

    wb = load_workbook(xlsx_path)
    assert wb.sheetnames == ["Summary Metrics", "Qualified Bids", "Exceptions Log"]
    assert wb["Qualified Bids"].max_row == 4  # 1 header + 3 qualified bids
    assert wb["Exceptions Log"].max_row == 1 + metrics.quarantined_rows

    with qual_csv.open("r", encoding="utf-8") as fh:
        q_rows = list(csv.DictReader(fh))
    assert [r["bid_reference_no"] for r in q_rows] == ["SYN-1001", "MSYN-2001", "MSYN-2002"]

    with exc_csv.open("r", encoding="utf-8") as fh:
        e_rows = list(csv.DictReader(fh))
    assert len(e_rows) == metrics.quarantined_rows

    loaded_json = json.loads(metrics_json.read_text(encoding="utf-8"))
    assert loaded_json["qualified_tenders"] == 3

    html_text = dash_html.read_text(encoding="utf-8")
    assert "PhilGEPS B2B Bid Triage" in html_text
    assert "SYN-1001" in html_text
    assert "MSYN-2001" in html_text
