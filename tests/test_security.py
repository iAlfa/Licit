"""Security regression tests for spreadsheet formula injection neutralization."""

from __future__ import annotations

import csv
from pathlib import Path

from openpyxl import load_workbook

from src.models import ExceptionRecord, PipelineMetrics, QualifiedBid
from src.reporting import (
    _sanitize_spreadsheet_cell,
    write_exceptions_csv,
    write_pipeline_workbook,
    write_qualified_csv,
)


def test_sanitize_spreadsheet_cell_neutralizes_formula_triggers() -> None:
    payloads = [
        "=SUM(A1:A2)",
        "+1+1",
        "-2+3",
        "@SUM(1,2)",
        "\t=cmd|'/C calc'!A0",
        "   =HYPERLINK(\"http://evil.example\")",
        "\r\n=1+1",
    ]
    for raw in payloads:
        sanitized = _sanitize_spreadsheet_cell(raw)
        assert isinstance(sanitized, str)
        assert sanitized.startswith("'")


def test_sanitize_spreadsheet_cell_preserves_safe_and_numeric_values() -> None:
    assert _sanitize_spreadsheet_cell(1700000.0) == 1700000.0
    assert _sanitize_spreadsheet_cell(-42) == -42
    assert _sanitize_spreadsheet_cell(True) is True
    assert _sanitize_spreadsheet_cell(None) is None
    assert _sanitize_spreadsheet_cell("Department of Education") == "Department of Education"


def test_csv_and_excel_writers_neutralize_injected_notice_titles(tmp_path: Path) -> None:
    bid = QualifiedBid(
        rank=1,
        sla_tier="CRITICAL",
        lead_score=95,
        score_breakdown="Budget:35 | Fit:35 | SLA:15 | Geo/Mode:10",
        business_days_remaining=2,
        calendar_days_remaining=2,
        source_system="mPhilGEPS",
        bid_reference_no="99901",
        solicitation_no="SOL-1",
        procuring_entity="=IMPORTXML(\"http://example.com\",\"//a\")",
        region="NCR",
        area_of_delivery="Metro Manila",
        notice_title="+cmd|'/C calc'!A0",
        classification="Goods",
        procurement_mode="Public Bidding",
        procurement_category="Information Technology",
        abc_php=1_500_000.0,
        published_date_pht="2026-07-01",
        closing_datetime_pht="2026-07-17 09:00",
        delivery_period="30 days",
        line_item_count=1,
        matched_category=True,
        matched_keywords="server",
        priority_region_match=True,
        priority_agency_match=False,
        notice_status_at_export="Published",
        recommended_action="Prepare bid",
    )
    exc = ExceptionRecord(
        source_file="sample.csv",
        source_system="PhilGEPS 1.5",
        row_number=12,
        bid_reference_no="0",
        exception_code="INVALID_REFERENCE_ID",
        exception_reason="Missing reference id",
        procuring_entity="@malicious",
        notice_title="-evil",
        abc_raw="=1+1",
        published_date_raw="2026-07-01",
        closing_date_raw="2026-07-10",
        bid_notice_status="Open",
    )
    metrics = PipelineMetrics(
        run_timestamp_pht="2026-07-15 09:00:00 PHT",
        as_of_datetime_pht="2026-07-15 09:00 PHT",
        historical_replay_mode=True,
        supplier_vertical="ICT",
        input_files=["sample.csv"],
        raw_rows_ingested=2,
        future_published_excluded_rows=0,
        quarantined_rows=1,
        valid_line_item_rows=1,
        unique_open_tenders=1,
        rolled_up_line_items=0,
        qualified_tenders=1,
        disqualified_tenders=0,
        insufficient_lead_time_tenders=0,
        qualification_rate_pct=100.0,
        total_open_abc_php=1_500_000.0,
        qualified_pipeline_abc_php=1_500_000.0,
        sla_breakdown={"CRITICAL": 1, "HIGH": 0, "STANDARD": 0, "EXPIRED": 0},
        sla_abc_breakdown={"CRITICAL": 1_500_000.0, "HIGH": 0.0, "STANDARD": 0.0},
        exception_breakdown={"INVALID_REFERENCE_ID": 1},
        disqualification_breakdown={},
        source_system_breakdown={"mPhilGEPS": 1},
        top_agencies=[],
        region_breakdown=[],
        category_breakdown=[],
    )

    q_csv = tmp_path / "qualified.csv"
    e_csv = tmp_path / "exceptions.csv"
    wb_path = tmp_path / "workbook.xlsx"

    write_qualified_csv([bid], q_csv)
    write_exceptions_csv([exc], e_csv)
    write_pipeline_workbook([bid], [exc], metrics, wb_path)

    with q_csv.open(encoding="utf-8") as fh:
        row = next(csv.DictReader(fh))
        assert row["procuring_entity"].startswith("'=")
        assert row["notice_title"].startswith("'+")

    with e_csv.open(encoding="utf-8") as fh:
        erow = next(csv.DictReader(fh))
        assert erow["procuring_entity"].startswith("'@")
        assert erow["notice_title"].startswith("'-")
        assert erow["abc_raw"].startswith("'=")

    wb = load_workbook(wb_path)
    assert str(wb["Qualified Bids"]["G2"].value).startswith("'=")
    assert str(wb["Qualified Bids"]["I2"].value).startswith("'+")
    assert wb["Qualified Bids"]["L2"].value == 1_500_000.0
    assert str(wb["Exceptions Log"]["G2"].value).startswith("'@")
    assert str(wb["Exceptions Log"]["H2"].value).startswith("'-")
