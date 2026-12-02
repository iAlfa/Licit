"""Typed domain models for the PhilGEPS B2B Bid Triage & Pipeline Tracker."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Dict, List, Optional


@dataclass(frozen=True)
class RawNoticeRow:
    """Single parsed row from a PhilGEPS 1.5 or mPhilGEPS Open Data CSV export."""

    source_file: str
    source_system: str  # "PhilGEPS 1.5" | "mPhilGEPS"
    row_number: int  # 1-indexed CSV data row number (excluding header)
    bid_reference_no: str
    solicitation_no: str
    procuring_entity: str
    region: str
    province: str
    city_municipality: str
    area_of_delivery: str
    notice_title: str
    classification: str
    procurement_mode: str
    procurement_category: str
    abc_raw: str
    published_date_raw: str
    closing_date_raw: str
    delivery_period: str
    bid_notice_status: str
    line_item_no: str
    item_code: str
    item_name: str
    item_description: str
    quantity: str
    uom: str
    item_budget_raw: str
    award_reference_no: str


@dataclass
class CanonicalTender:
    """Validated, tender-grain (rolled-up) PhilGEPS bid opportunity."""

    source_system: str
    source_file: str
    bid_reference_no: str
    solicitation_no: str
    procuring_entity: str
    region: str
    province: str
    city_municipality: str
    area_of_delivery: str
    notice_title: str
    classification: str
    procurement_mode: str
    procurement_category: str
    abc_php: float
    published_at: datetime  # timezone-aware Asia/Manila
    closing_at: datetime  # timezone-aware Asia/Manila
    closing_time_assumed: bool
    delivery_period: str
    bid_notice_status: str
    line_item_count: int = 1
    line_items_summary: str = ""
    source_row_numbers: List[int] = field(default_factory=list)


@dataclass(frozen=True)
class ExceptionRecord:
    """Quarantined dirty or non-actionable record written to outputs/exceptions_log.csv."""

    source_file: str
    source_system: str
    row_number: int
    bid_reference_no: str
    procuring_entity: str
    notice_title: str
    abc_raw: str
    published_date_raw: str
    closing_date_raw: str
    bid_notice_status: str
    exception_code: str
    exception_reason: str


@dataclass(frozen=True)
class QualifiedBid:
    """Qualified, SLA-tiered, and deterministically scored B2B sales opportunity."""

    rank: int
    sla_tier: str  # CRITICAL | HIGH | STANDARD
    lead_score: int
    score_breakdown: str
    business_days_remaining: int
    calendar_days_remaining: int
    source_system: str
    bid_reference_no: str
    solicitation_no: str
    procuring_entity: str
    region: str
    area_of_delivery: str
    notice_title: str
    classification: str
    procurement_mode: str
    procurement_category: str
    abc_php: float
    published_date_pht: str
    closing_datetime_pht: str
    delivery_period: str
    line_item_count: int
    matched_category: bool
    matched_keywords: str
    priority_region_match: bool
    priority_agency_match: bool
    notice_status_at_export: str
    recommended_action: str


@dataclass
class PipelineMetrics:
    """Verified, reconciled operational & data-quality metrics for a pipeline run."""

    run_timestamp_pht: str
    as_of_datetime_pht: str
    historical_replay_mode: bool
    supplier_vertical: str
    input_files: List[str]
    raw_rows_ingested: int
    future_published_excluded_rows: int
    quarantined_rows: int
    valid_line_item_rows: int
    unique_open_tenders: int
    rolled_up_line_items: int
    qualified_tenders: int
    disqualified_tenders: int
    insufficient_lead_time_tenders: int
    qualification_rate_pct: float
    total_open_abc_php: float
    qualified_pipeline_abc_php: float
    sla_breakdown: Dict[str, int]
    sla_abc_breakdown: Dict[str, float]
    exception_breakdown: Dict[str, int]
    disqualification_breakdown: Dict[str, int]
    source_system_breakdown: Dict[str, int]
    top_agencies: List[Dict[str, object]]
    region_breakdown: List[Dict[str, object]]
    category_breakdown: List[Dict[str, object]]
