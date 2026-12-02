"""Unit tests for PhilGEPS schema auto-detection, duplicate header handling, and date/currency parsing."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from src.ingest import (
    MANILA_TZ,
    detect_schema_system,
    load_philgeps_csv,
    normalize_region,
    parse_abc_php,
    parse_philgeps_datetime,
)

FIXTURES_DIR = Path(__file__).parent / "fixtures"


class TestSchemaDetectionAndLoading:
    def test_detects_philgeps_1_5_schema(self) -> None:
        system, rows = load_philgeps_csv(FIXTURES_DIR / "synthetic_philgeps_1_5.csv")
        assert system == "PhilGEPS 1.5"
        assert len(rows) == 10
        assert rows[0].bid_reference_no == "SYN-1001"
        assert rows[0].abc_raw == "2500000"

    def test_detects_mphilgeps_and_disambiguates_duplicate_header(self) -> None:
        """mPhilGEPS CSVs contain 'Item/Lot Name' twice; ingestion must keep column 21, not column 30."""
        system, rows = load_philgeps_csv(FIXTURES_DIR / "synthetic_mphilgeps.csv")
        assert system == "mPhilGEPS"
        assert len(rows) == 5
        assert rows[0].item_name == "Endpoint Antivirus & Firewall License"
        assert rows[0].item_name != "AWARD_COL_SHOULD_NOT_OVERWRITE"

    def test_rejects_unrecognized_schema(self) -> None:
        with pytest.raises(ValueError, match="Unrecognized CSV schema"):
            detect_schema_system(["id", "title", "budget"])


class TestCurrencyParsing:
    @pytest.mark.parametrize(
        ("raw", "expected"),
        [
            ("324000", 324000.0),
            ("440000.00", 440000.0),
            ("PHP 2,181,000.00", 2181000.0),
            ("PhP 1,500,000.50", 1500000.5),
            ("₱750,250.25", 750250.25),
            ("0", 0.0),
            ("-1000", -1000.0),
        ],
    )
    def test_valid_and_numeric_abc_values(self, raw: str, expected: float) -> None:
        assert parse_abc_php(raw) == expected

    @pytest.mark.parametrize("raw", ["", "NULL", "N/A", "NOT_A_NUMBER", "NaN", "inf", None])
    def test_malformed_abc_returns_none(self, raw: str | None) -> None:
        assert parse_abc_php(raw) is None


class TestDateAndTimezoneParsing:
    def test_philgeps_1_5_unpadded_and_padded_dates(self) -> None:
        dt_pub, assumed_pub = parse_philgeps_datetime("3/9/2026", is_closing=False)
        assert dt_pub == datetime(2026, 9, 3, 0, 0, tzinfo=MANILA_TZ)
        assert assumed_pub is False

        dt_close, assumed_close = parse_philgeps_datetime("20/08/2026", is_closing=True)
        assert dt_close == datetime(2026, 8, 20, 17, 0, tzinfo=MANILA_TZ)
        assert assumed_close is True

    def test_mphilgeps_dates_and_12h_timestamps(self) -> None:
        dt_pub, assumed_pub = parse_philgeps_datetime("14-Jul-2026", is_closing=False)
        assert dt_pub == datetime(2026, 7, 14, 0, 0, tzinfo=MANILA_TZ)
        assert assumed_pub is False

        dt_close, assumed_close = parse_philgeps_datetime("21-Jul-2026 02:00 PM", is_closing=True)
        assert dt_close == datetime(2026, 7, 21, 14, 0, tzinfo=MANILA_TZ)
        assert assumed_close is False

    def test_live_portal_timestamp_and_utc_iso_conversion_to_manila(self) -> None:
        dt_live, assumed = parse_philgeps_datetime("24/08/2029 9:00 AM", is_closing=True)
        assert dt_live == datetime(2029, 8, 24, 9, 0, tzinfo=MANILA_TZ)
        assert assumed is False

        # 2026-07-15T18:00:00Z == 2026-07-16 02:00 Asia/Manila (+08:00 crosses calendar day boundary!)
        dt_utc, _ = parse_philgeps_datetime("2026-07-15T18:00:00Z", is_closing=True)
        assert dt_utc == datetime(2026, 7, 16, 2, 0, tzinfo=MANILA_TZ)
        assert dt_utc.tzinfo == ZoneInfo("Asia/Manila")

    @pytest.mark.parametrize("raw", ["", "NULL", "N/A", "32/13/2026", "not-a-date", None])
    def test_invalid_dates_return_none(self, raw: str | None) -> None:
        dt, assumed = parse_philgeps_datetime(raw, is_closing=True)
        assert dt is None
        assert assumed is False


class TestRegionNormalization:
    @pytest.mark.parametrize(
        ("raw", "expected"),
        [
            ("CARAGA", "Caraga"),
            ("Caraga", "Caraga"),
            ("NEGROS ISLAND REGION", "Negros Island Region"),
            ("region iv-a", "Region IV-A"),
            ("ncr", "NCR"),
            ("NULL", ""),
        ],
    )
    def test_region_casing_normalization(self, raw: str, expected: str) -> None:
        assert normalize_region(raw) == expected
