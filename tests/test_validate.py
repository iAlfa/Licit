"""Unit tests for deterministic schema validation, duplicate rejection, multi-line rollup, and exception quarantine."""

from __future__ import annotations

from collections import Counter
from datetime import datetime
from pathlib import Path

from src.ingest import MANILA_TZ, load_philgeps_csv
from src.models import RawNoticeRow
from src.validate import validate_and_rollup

FIXTURES_DIR = Path(__file__).parent / "fixtures"
AS_OF = datetime(2026, 7, 15, 9, 0, tzinfo=MANILA_TZ)


def _make_row(**overrides: object) -> RawNoticeRow:
    base = dict(
        source_file="synthetic.csv",
        source_system="PhilGEPS 1.5",
        row_number=1,
        bid_reference_no="REF-9001",
        solicitation_no="SOL-9001",
        procuring_entity="SYNTHETIC AGENCY",
        region="NCR",
        province="Metro Manila",
        city_municipality="Quezon City",
        area_of_delivery="Metro Manila",
        notice_title="Supply of Enterprise Servers",
        classification="Goods",
        procurement_mode="Public Bidding",
        procurement_category="Information Technology",
        abc_raw="1500000",
        published_date_raw="10/07/2026",
        closing_date_raw="24/07/2026",
        delivery_period="30 Day/s",
        bid_notice_status="Active",
        line_item_no="1",
        item_code="",
        item_name="Rack Server",
        item_description="2U Rack Server",
        quantity="2",
        uom="Unit",
        item_budget_raw="1500000",
        award_reference_no="",
    )
    base.update(overrides)
    return RawNoticeRow(**base)


def test_philgeps_1_5_fixture_validation_and_rollup_live_mode() -> None:
    _, rows = load_philgeps_csv(FIXTURES_DIR / "synthetic_philgeps_1_5.csv")
    result = validate_and_rollup(rows, as_of_dt=AS_OF, historical_replay_mode=False)

    # Zero silent drops reconciliation
    assert result.valid_line_item_rows + len(result.exceptions) + result.future_published_excluded_rows == len(rows)

    # SYN-1001 rolled up 2 distinct line items (line 1 + line 2) into 1 tender without double-counting ABC;
    # SYN-1008 is also valid at schema level (filtered later by exclude_keywords in triage)
    by_ref = {t.bid_reference_no: t for t in result.tenders}
    assert set(by_ref.keys()) == {"SYN-1001", "SYN-1008"}
    assert by_ref["SYN-1001"].line_item_count == 2
    assert by_ref["SYN-1001"].abc_php == 2500000.0
    assert result.rolled_up_line_items == 1

    # Verify every dirty/non-actionable row landed in exceptions with exact codes
    exc_codes = Counter(e.exception_code for e in result.exceptions)
    assert exc_codes == {
        "DUPLICATE_RECORD": 1,                # SYN-1001 duplicate line item 2
        "INVALID_REFERENCE_ID": 1,            # Bid Ref '0'
        "INVALID_ABC_AMOUNT": 1,              # 'NOT_A_NUMBER'
        "MISSING_OR_INVALID_CLOSING_DATE": 1, # 'NULL' closing date
        "EXPIRED_PAST_CLOSING": 1,            # 10/7/2026 < 15/7/2026
        "CANCELLED_OR_FAILED_NOTICE": 1,      # Cancelled
        "ALREADY_CLOSED_STATUS": 1,           # Closed in live mode
    }


def test_historical_replay_mode_allows_closed_status_if_closing_future() -> None:
    _, rows = load_philgeps_csv(FIXTURES_DIR / "synthetic_philgeps_1_5.csv")
    result = validate_and_rollup(rows, as_of_dt=AS_OF, historical_replay_mode=True)
    refs = {t.bid_reference_no for t in result.tenders}
    assert "SYN-1007" in refs  # Closed at export time, but closing 28/07/2026 > as_of 15/07/2026
    assert "SYN-1006" not in refs  # Cancelled is ALWAYS quarantined


def test_mphilgeps_fixture_conflicting_metadata_and_future_publish() -> None:
    _, rows = load_philgeps_csv(FIXTURES_DIR / "synthetic_mphilgeps.csv")
    result = validate_and_rollup(rows, as_of_dt=AS_OF, historical_replay_mode=False)

    assert result.valid_line_item_rows + len(result.exceptions) + result.future_published_excluded_rows == len(rows)
    assert result.future_published_excluded_rows == 1  # MSYN-2004 published 20-Jul-2026 > 15-Jul-2026

    # Conflicting ABC on MSYN-2002 must be quarantined, keeping first valid tender intact
    exc_codes = [e.exception_code for e in result.exceptions]
    assert exc_codes == ["CONFLICTING_TENDER_METADATA"]

    by_ref = {t.bid_reference_no: t for t in result.tenders}
    assert by_ref["MSYN-2001"].region == "Caraga"  # normalized from 'CARAGA'
    assert by_ref["MSYN-2002"].abc_php == 1800000.0


def test_rejects_closing_before_published_and_zero_abc_and_tender_only_duplicates() -> None:
    rows = [
        _make_row(row_number=1, bid_reference_no="REF-A", published_date_raw="20/07/2026", closing_date_raw="18/07/2026"),
        _make_row(row_number=2, bid_reference_no="REF-B", abc_raw="0"),
        _make_row(row_number=3, bid_reference_no="REF-C", procuring_entity=""),
        # Tender-only export (all line-item fields blank) repeated twice -> second must be quarantined
        _make_row(row_number=4, bid_reference_no="REF-D", line_item_no="", item_name="", item_description=""),
        _make_row(row_number=5, bid_reference_no="REF-D", line_item_no="", item_name="", item_description=""),
    ]
    result = validate_and_rollup(rows, as_of_dt=AS_OF, historical_replay_mode=False)
    assert len(result.tenders) == 1
    assert result.tenders[0].bid_reference_no == "REF-D"
    exc_codes = Counter(e.exception_code for e in result.exceptions)
    assert exc_codes == {
        "CLOSING_BEFORE_PUBLISHED": 1,
        "INVALID_ABC_AMOUNT": 1,
        "MISSING_REQUIRED_FIELD": 1,
        "DUPLICATE_RECORD": 1,
    }
