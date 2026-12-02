"""Deterministic Asia/Manila business-day SLA engine, qualification rules, and lead scoring."""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Dict, FrozenSet, List, Sequence, Tuple

from src.config import SupplierProfile
from src.models import CanonicalTender, QualifiedBid

SLA_SORT_ORDER: Dict[str, int] = {
    "CRITICAL": 0,
    "HIGH": 1,
    "STANDARD": 2,
    "EXPIRED": 3,
}

SLA_RECOMMENDED_ACTION: Dict[str, str] = {
    "CRITICAL": "Escalate today: immediate Bid/No-Bid decision & request bid docs",
    "HIGH": "Assign account owner within 24h; initiate technical & pricing prep",
    "STANDARD": "Queue for weekly bid review; validate specs & pre-bid schedule",
}


@dataclass
class TriageResult:
    """Complete deterministic triage output."""

    qualified_bids: List[QualifiedBid]
    disqualified_count: int
    insufficient_lead_time_count: int
    disqualification_breakdown: Dict[str, int]


def count_business_days_remaining(
    as_of_dt: datetime,
    closing_dt: datetime,
    holidays: FrozenSet[date] = frozenset(),
) -> int:
    """Count remaining Philippine business days (Mon-Fri, excluding holidays) in Asia/Manila.

    - If closing_dt < as_of_dt: returns negative business days (at most -1 for same-day expired).
    - If closing_dt >= as_of_dt on the same calendar day: returns 0.
    - Otherwise counts business days strictly after as_of_dt.date() through closing_dt.date().
    """
    if as_of_dt.tzinfo is None or closing_dt.tzinfo is None:
        raise ValueError("Both as_of_dt and closing_dt must be timezone-aware datetimes.")

    as_of_local = as_of_dt.astimezone(closing_dt.tzinfo)
    if closing_dt < as_of_local:
        start = closing_dt.date()
        end = as_of_local.date()
        if start == end:
            return -1
        days = 0
        cursor = start + timedelta(days=1)
        while cursor <= end:
            if cursor.weekday() < 5 and cursor not in holidays:
                days += 1
            cursor += timedelta(days=1)
        return -max(days, 1)

    start = as_of_local.date()
    end = closing_dt.date()
    if start == end:
        return 0

    days = 0
    cursor = start + timedelta(days=1)
    while cursor <= end:
        if cursor.weekday() < 5 and cursor not in holidays:
            days += 1
        cursor += timedelta(days=1)
    return days


def assign_sla_tier(
    business_days_remaining: int,
    *,
    critical_max: int = 3,
    high_max: int = 7,
) -> str:
    """Assign deterministic SLA urgency tier from remaining business days."""
    if business_days_remaining < 0:
        return "EXPIRED"
    if business_days_remaining <= critical_max:
        return "CRITICAL"
    if business_days_remaining <= high_max:
        return "HIGH"
    return "STANDARD"


def _match_keywords(text: str, keywords: Sequence[str]) -> List[str]:
    """Deterministic whole-word/phrase case-insensitive keyword matcher."""
    matched: List[str] = []
    lowered = text.lower()
    for kw in keywords:
        kw_clean = kw.strip().lower()
        if not kw_clean:
            continue
        pattern = r"(?<![a-z0-9])" + re.escape(kw_clean) + r"(?![a-z0-9])"
        if re.search(pattern, lowered):
            matched.append(kw.strip())
    return matched


def _score_tender(
    tender: CanonicalTender,
    profile: SupplierProfile,
    sla_tier: str,
    category_match: bool,
    matched_keywords: Sequence[str],
    priority_region_match: bool,
) -> Tuple[int, str]:
    """Compute transparent 0-100 deterministic lead score and breakdown label."""
    q = profile.qualification
    s = profile.scoring

    # 1. Budget Fit (0-35)
    if q.sweet_spot_min_abc_php <= tender.abc_php <= q.sweet_spot_max_abc_php:
        budget_pts = s.budget_sweet_spot_points
    else:
        budget_pts = s.budget_in_range_points

    # 2. Category & Keyword Relevance (0-35)
    if category_match:
        kw_pts = (
            s.keyword_multi_match_points
            if len(matched_keywords) >= 2
            else (s.keyword_single_match_points if len(matched_keywords) == 1 else 0)
        )
        fit_pts = s.category_exact_match_points + kw_pts
    else:
        fit_pts = s.keyword_only_fallback_points

    # 3. SLA Urgency (0-20)
    if sla_tier == "CRITICAL":
        sla_pts = s.urgency_critical_points
    elif sla_tier == "HIGH":
        sla_pts = s.urgency_high_points
    else:
        sla_pts = s.urgency_standard_points

    # 4. Geographic & Procurement Mode Fit (0-10)
    geo_pts = s.priority_region_points if priority_region_match else s.other_region_points
    mode_pts = (
        s.preferred_mode_points
        if tender.procurement_mode.strip().lower() in q.preferred_modes_lower
        else 0
    )
    geo_mode_pts = geo_pts + mode_pts

    total = min(100, budget_pts + fit_pts + sla_pts + geo_mode_pts)
    breakdown = f"Budget:{budget_pts} | Fit:{fit_pts} | SLA:{sla_pts} | Geo/Mode:{geo_mode_pts}"
    return total, breakdown


def triage_tenders(
    tenders: Sequence[CanonicalTender],
    profile: SupplierProfile,
    as_of_dt: datetime,
) -> TriageResult:
    """Filter, SLA-tier, score, and rank open validated tenders against supplier_profile.yaml."""
    as_of_pht = (
        as_of_dt.replace(tzinfo=profile.tz)
        if as_of_dt.tzinfo is None
        else as_of_dt.astimezone(profile.tz)
    )
    q = profile.qualification
    sla = profile.sla

    disqual_counts: Counter[str] = Counter()
    insufficient_lead_time_count = 0
    staged: List[Tuple[Tuple[int, int, int, float, str], QualifiedBid]] = []

    for tender in tenders:
        biz_days = count_business_days_remaining(
            as_of_pht, tender.closing_at, sla.philippine_holidays
        )
        cal_days = (tender.closing_at.date() - as_of_pht.date()).days
        sla_tier = assign_sla_tier(
            biz_days,
            critical_max=sla.critical_max_business_days,
            high_max=sla.high_max_business_days,
        )

        # Guard: expired tenders should already be quarantined in validate.py, but enforce here too
        if sla_tier == "EXPIRED":
            disqual_counts["EXPIRED_PAST_CLOSING"] += 1
            continue

        # 1. Classification filter
        if (
            q.allowed_classifications_lower
            and tender.classification.strip().lower() not in q.allowed_classifications_lower
        ):
            disqual_counts["OUT_OF_SCOPE_CLASSIFICATION"] += 1
            continue

        # 2. Target region filter (if restricted)
        if q.target_regions_lower and tender.region.strip().lower() not in q.target_regions_lower:
            disqual_counts["OUT_OF_TARGET_REGION"] += 1
            continue

        # 3. Budget (ABC) range filter
        if tender.abc_php < q.min_abc_php:
            disqual_counts["BELOW_MIN_ABC"] += 1
            continue
        if tender.abc_php > q.max_abc_php:
            disqual_counts["ABOVE_MAX_ABC"] += 1
            continue

        # 4. Negative keyword exclusion (prevents false-positive broad-category tenders)
        searchable_text = f"{tender.notice_title} {tender.line_items_summary}"
        excluded_hits = _match_keywords(searchable_text, q.exclude_keywords)
        if excluded_hits:
            disqual_counts["EXCLUDED_KEYWORD_MATCH"] += 1
            continue

        # 5. Category / ICT keyword relevance check
        category_match = tender.procurement_category.strip().lower() in q.target_categories_lower
        matched_keywords = _match_keywords(searchable_text, q.include_keywords)
        if not category_match and len(matched_keywords) < 2:
            disqual_counts["NON_TARGET_VERTICAL"] += 1
            continue

        # 6. Minimum business-day lead-time buffer (after vertical fit so metric reflects ICT misses)
        if biz_days < q.min_business_days_buffer:
            disqual_counts["INSUFFICIENT_LEAD_TIME"] += 1
            insufficient_lead_time_count += 1
            continue

        priority_region_match = tender.region.strip().lower() in q.priority_regions_lower
        pe_lower = tender.procuring_entity.lower()
        priority_agency_match = any(ag in pe_lower for ag in q.priority_agencies_lower)

        lead_score, score_breakdown = _score_tender(
            tender=tender,
            profile=profile,
            sla_tier=sla_tier,
            category_match=category_match,
            matched_keywords=matched_keywords,
            priority_region_match=priority_region_match,
        )

        # Deterministic sort key: SLA tier urgency -> score desc -> business days asc -> ABC desc -> Ref asc
        sort_key = (
            SLA_SORT_ORDER[sla_tier],
            -lead_score,
            biz_days,
            -tender.abc_php,
            tender.bid_reference_no,
        )

        closing_suffix = " (EOD assumed)" if tender.closing_time_assumed else ""
        staged.append(
            (
                sort_key,
                QualifiedBid(
                    rank=0,  # populated after final deterministic sort
                    sla_tier=sla_tier,
                    lead_score=lead_score,
                    score_breakdown=score_breakdown,
                    business_days_remaining=biz_days,
                    calendar_days_remaining=cal_days,
                    source_system=tender.source_system,
                    bid_reference_no=tender.bid_reference_no,
                    solicitation_no=tender.solicitation_no,
                    procuring_entity=tender.procuring_entity,
                    region=tender.region or "Unspecified",
                    area_of_delivery=tender.area_of_delivery or tender.province or tender.region,
                    notice_title=tender.notice_title,
                    classification=tender.classification,
                    procurement_mode=tender.procurement_mode,
                    procurement_category=tender.procurement_category,
                    abc_php=tender.abc_php,
                    published_date_pht=tender.published_at.strftime("%Y-%m-%d"),
                    closing_datetime_pht=tender.closing_at.strftime("%Y-%m-%d %H:%M PHT") + closing_suffix,
                    delivery_period=tender.delivery_period,
                    line_item_count=tender.line_item_count,
                    matched_category=category_match,
                    matched_keywords=", ".join(matched_keywords[:6]),
                    priority_region_match=priority_region_match,
                    priority_agency_match=priority_agency_match,
                    notice_status_at_export=tender.bid_notice_status,
                    recommended_action=SLA_RECOMMENDED_ACTION[sla_tier],
                ),
            )
        )

    staged.sort(key=lambda item: item[0])
    qualified_bids: List[QualifiedBid] = []
    for idx, (_, bid) in enumerate(staged, start=1):
        qualified_bids.append(
            QualifiedBid(
                rank=idx,
                sla_tier=bid.sla_tier,
                lead_score=bid.lead_score,
                score_breakdown=bid.score_breakdown,
                business_days_remaining=bid.business_days_remaining,
                calendar_days_remaining=bid.calendar_days_remaining,
                source_system=bid.source_system,
                bid_reference_no=bid.bid_reference_no,
                solicitation_no=bid.solicitation_no,
                procuring_entity=bid.procuring_entity,
                region=bid.region,
                area_of_delivery=bid.area_of_delivery,
                notice_title=bid.notice_title,
                classification=bid.classification,
                procurement_mode=bid.procurement_mode,
                procurement_category=bid.procurement_category,
                abc_php=bid.abc_php,
                published_date_pht=bid.published_date_pht,
                closing_datetime_pht=bid.closing_datetime_pht,
                delivery_period=bid.delivery_period,
                line_item_count=bid.line_item_count,
                matched_category=bid.matched_category,
                matched_keywords=bid.matched_keywords,
                priority_region_match=bid.priority_region_match,
                priority_agency_match=bid.priority_agency_match,
                notice_status_at_export=bid.notice_status_at_export,
                recommended_action=bid.recommended_action,
            )
        )

    return TriageResult(
        qualified_bids=qualified_bids,
        disqualified_count=sum(disqual_counts.values()),
        insufficient_lead_time_count=insufficient_lead_time_count,
        disqualification_breakdown=dict(disqual_counts.most_common()),
    )
