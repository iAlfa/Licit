"""Unit tests for Asia/Manila business-day SLA tiering, timezone boundaries, and deterministic scoring."""

from __future__ import annotations

from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from src.config import load_supplier_profile
from src.ingest import MANILA_TZ
from src.models import CanonicalTender
from src.triage import assign_sla_tier, count_business_days_remaining, triage_tenders

CONFIG_PATH = Path(__file__).parents[1] / "config" / "supplier_profile.yaml"


def _tender(**overrides: object) -> CanonicalTender:
    base = dict(
        source_system="mPhilGEPS",
        source_file="synthetic.csv",
        bid_reference_no="T-100",
        solicitation_no="",
        procuring_entity="DEPARTMENT OF INFORMATION AND COMMUNICATIONS TECHNOLOGY",
        region="NCR",
        province="Metro Manila",
        city_municipality="Quezon City",
        area_of_delivery="NCR",
        notice_title="Supply of Enterprise Laptops and Network Switches",
        classification="Goods",
        procurement_mode="Competitive Bidding (Public Bidding)",
        procurement_category="Computer Equipment and Accessories",
        abc_php=2500000.0,
        published_at=datetime(2026, 7, 10, 0, 0, tzinfo=MANILA_TZ),
        closing_at=datetime(2026, 7, 20, 14, 0, tzinfo=MANILA_TZ),
        closing_time_assumed=False,
        delivery_period="30 Days",
        bid_notice_status="Published",
        line_item_count=2,
        line_items_summary="Laptop; Network Switch",
    )
    base.update(overrides)
    return CanonicalTender(**base)


class TestBusinessDaysAndTimezoneBoundaries:
    def test_weekend_and_philippine_holiday_skipping(self) -> None:
        # Friday 2026-07-17 09:00 PHT -> Monday 2026-07-20 14:00 PHT = 1 business day (Sat/Sun skipped)
        fri = datetime(2026, 7, 17, 9, 0, tzinfo=MANILA_TZ)
        mon = datetime(2026, 7, 20, 14, 0, tzinfo=MANILA_TZ)
        assert count_business_days_remaining(fri, mon) == 1
        assert assign_sla_tier(1) == "CRITICAL"

        # Exclude Ninoy Aquino Day (Fri 2026-08-21): Thu 2026-08-20 -> Mon 2026-08-24 = 1 business day
        thu = datetime(2026, 8, 20, 9, 0, tzinfo=MANILA_TZ)
        mon_aug = datetime(2026, 8, 24, 14, 0, tzinfo=MANILA_TZ)
        holidays = frozenset({date(2026, 8, 21)})
        assert count_business_days_remaining(thu, mon_aug, holidays) == 1

    def test_sla_tier_exact_boundaries(self) -> None:
        assert assign_sla_tier(-1) == "EXPIRED"
        assert assign_sla_tier(0) == "CRITICAL"
        assert assign_sla_tier(3) == "CRITICAL"
        assert assign_sla_tier(4) == "HIGH"
        assert assign_sla_tier(7) == "HIGH"
        assert assign_sla_tier(8) == "STANDARD"

    def test_same_day_utc_vs_manila_boundary(self) -> None:
        # Closing is 2026-07-15 10:00 PHT (02:00 UTC)
        closing_pht = datetime(2026, 7, 15, 10, 0, tzinfo=MANILA_TZ)
        # 2026-07-15 01:30 UTC == 2026-07-15 09:30 PHT -> 30 minutes remaining -> 0 biz days (open)
        as_of_open_utc = datetime(2026, 7, 15, 1, 30, tzinfo=ZoneInfo("UTC"))
        assert count_business_days_remaining(as_of_open_utc, closing_pht) == 0

        # 2026-07-15 02:01 UTC == 2026-07-15 10:01 PHT -> 1 minute past closing -> -1 (EXPIRED)
        as_of_expired_utc = datetime(2026, 7, 15, 2, 1, tzinfo=ZoneInfo("UTC"))
        assert count_business_days_remaining(as_of_expired_utc, closing_pht) == -1
        assert assign_sla_tier(-1) == "EXPIRED"


class TestQualificationAndDeterministicScoring:
    def test_sla_sorting_scoring_and_exclusion_guardrails(self) -> None:
        profile = load_supplier_profile(CONFIG_PATH)
        as_of = datetime(2026, 7, 15, 9, 0, tzinfo=MANILA_TZ)

        tenders = [
            # STANDARD (9 biz days -> 2026-07-28): should rank AFTER CRITICAL and HIGH
            _tender(bid_reference_no="T-STD", closing_at=datetime(2026, 7, 28, 14, 0, tzinfo=MANILA_TZ)),
            # CRITICAL (2 biz days -> 2026-07-17): sweet-spot ABC + exact cat + 2+ kws + NCR + Pub Bidding = 100 pts
            _tender(bid_reference_no="T-CRIT", closing_at=datetime(2026, 7, 17, 14, 0, tzinfo=MANILA_TZ)),
            # HIGH (5 biz days -> 2026-07-22)
            _tender(bid_reference_no="T-HIGH", closing_at=datetime(2026, 7, 22, 14, 0, tzinfo=MANILA_TZ)),
            # Blocked by min_business_days_buffer (0 biz days -> closes today afternoon)
            _tender(bid_reference_no="T-BUF", closing_at=datetime(2026, 7, 15, 15, 0, tzinfo=MANILA_TZ)),
            # Blocked by exclude_keywords ("catering") even though category is ICT
            _tender(bid_reference_no="T-EXCL", notice_title="Catering Services for ICT Summit"),
            # Blocked by min_abc_php
            _tender(bid_reference_no="T-LOW-ABC", abc_php=45000.0),
        ]

        res = triage_tenders(tenders, profile, as_of)
        assert [b.bid_reference_no for b in res.qualified_bids] == ["T-CRIT", "T-HIGH", "T-STD"]
        assert [b.sla_tier for b in res.qualified_bids] == ["CRITICAL", "HIGH", "STANDARD"]
        assert res.qualified_bids[0].lead_score == 100
        assert res.insufficient_lead_time_count == 1
        assert res.disqualification_breakdown["INSUFFICIENT_LEAD_TIME"] == 1
        assert res.disqualification_breakdown["EXCLUDED_KEYWORD_MATCH"] == 1
        assert res.disqualification_breakdown["BELOW_MIN_ABC"] == 1

    def test_multi_year_ph_holidays_2027_2028(self) -> None:
        profile = load_supplier_profile(CONFIG_PATH)
        # 2027 Holy Week: Thu 2027-03-25 and Fri 2027-03-26 are PH holidays
        as_of_2027 = datetime(2027, 3, 22, 9, 0, tzinfo=MANILA_TZ)
        closing_2027 = datetime(2027, 3, 29, 10, 0, tzinfo=MANILA_TZ)
        # Tue 23, Wed 24, Mon 29 => 3 business days
        assert (
            count_business_days_remaining(as_of_2027, closing_2027, profile.sla.philippine_holidays)
            == 3
        )
        # 2028 National Heroes Day: Mon 2028-08-28 is a PH holiday
        as_of_2028 = datetime(2028, 8, 25, 9, 0, tzinfo=MANILA_TZ)
        closing_2028 = datetime(2028, 8, 29, 10, 0, tzinfo=MANILA_TZ)
        # Mon 28 excluded -> only Tue 29 => 1 business day
        assert (
            count_business_days_remaining(as_of_2028, closing_2028, profile.sla.philippine_holidays)
            == 1
        )

