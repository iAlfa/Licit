"""Configuration loader and validator for supplier_profile.yaml."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import FrozenSet, Tuple
from zoneinfo import ZoneInfo

import yaml


@dataclass(frozen=True)
class QualificationConfig:
    allowed_classifications: Tuple[str, ...]
    min_abc_php: float
    max_abc_php: float
    sweet_spot_min_abc_php: float
    sweet_spot_max_abc_php: float
    min_business_days_buffer: int
    target_categories: Tuple[str, ...]
    include_keywords: Tuple[str, ...]
    exclude_keywords: Tuple[str, ...]
    target_regions: Tuple[str, ...]
    priority_regions: Tuple[str, ...]
    priority_agencies: Tuple[str, ...]
    preferred_procurement_modes: Tuple[str, ...]

    @property
    def allowed_classifications_lower(self) -> FrozenSet[str]:
        return frozenset(c.strip().lower() for c in self.allowed_classifications)

    @property
    def target_categories_lower(self) -> FrozenSet[str]:
        return frozenset(c.strip().lower() for c in self.target_categories)

    @property
    def target_regions_lower(self) -> FrozenSet[str]:
        return frozenset(r.strip().lower() for r in self.target_regions)

    @property
    def priority_regions_lower(self) -> FrozenSet[str]:
        return frozenset(r.strip().lower() for r in self.priority_regions)

    @property
    def priority_agencies_lower(self) -> Tuple[str, ...]:
        return tuple(a.strip().lower() for a in self.priority_agencies if a.strip())

    @property
    def preferred_modes_lower(self) -> FrozenSet[str]:
        return frozenset(m.strip().lower() for m in self.preferred_procurement_modes)


@dataclass(frozen=True)
class SLAConfig:
    critical_max_business_days: int
    high_max_business_days: int
    philippine_holidays: FrozenSet[date]


@dataclass(frozen=True)
class ScoringConfig:
    budget_sweet_spot_points: int
    budget_in_range_points: int
    category_exact_match_points: int
    keyword_single_match_points: int
    keyword_multi_match_points: int
    keyword_only_fallback_points: int
    urgency_critical_points: int
    urgency_high_points: int
    urgency_standard_points: int
    priority_region_points: int
    other_region_points: int
    preferred_mode_points: int


@dataclass(frozen=True)
class SupplierProfile:
    company_name: str
    vertical: str
    currency: str
    timezone_name: str
    tz: ZoneInfo
    qualification: QualificationConfig
    sla: SLAConfig
    scoring: ScoringConfig


def load_supplier_profile(config_path: Path | str) -> SupplierProfile:
    """Load and strictly validate config/supplier_profile.yaml."""
    path = Path(config_path)
    if not path.exists():
        raise FileNotFoundError(f"Supplier profile config not found: {path}")

    with path.open("r", encoding="utf-8") as fh:
        raw = yaml.safe_load(fh)

    if not isinstance(raw, dict):
        raise ValueError("Supplier profile YAML must be a top-level mapping.")

    supplier = raw.get("supplier", {})
    qual = raw.get("qualification", {})
    sla = raw.get("sla", {})
    scoring = raw.get("scoring", {})

    tz_name = str(supplier.get("timezone", "Asia/Manila"))
    tz = ZoneInfo(tz_name)

    min_abc = float(qual["min_abc_php"])
    max_abc = float(qual["max_abc_php"])
    sweet_min = float(qual["sweet_spot_min_abc_php"])
    sweet_max = float(qual["sweet_spot_max_abc_php"])
    if not (0 <= min_abc <= sweet_min <= sweet_max <= max_abc):
        raise ValueError(
            "ABC bounds must satisfy 0 <= min_abc_php <= sweet_spot_min_abc_php "
            "<= sweet_spot_max_abc_php <= max_abc_php."
        )

    min_buffer = int(qual.get("min_business_days_buffer", 1))
    if min_buffer < 0:
        raise ValueError("min_business_days_buffer must be >= 0.")

    crit_days = int(sla.get("critical_max_business_days", 3))
    high_days = int(sla.get("high_max_business_days", 7))
    if not (0 <= crit_days < high_days):
        raise ValueError("SLA thresholds must satisfy 0 <= critical_max_business_days < high_max_business_days.")

    holidays = frozenset(date.fromisoformat(str(d)) for d in sla.get("philippine_holidays", []))

    qual_cfg = QualificationConfig(
        allowed_classifications=tuple(qual.get("allowed_classifications", ())),
        min_abc_php=min_abc,
        max_abc_php=max_abc,
        sweet_spot_min_abc_php=sweet_min,
        sweet_spot_max_abc_php=sweet_max,
        min_business_days_buffer=min_buffer,
        target_categories=tuple(qual.get("target_categories", ())),
        include_keywords=tuple(qual.get("include_keywords", ())),
        exclude_keywords=tuple(qual.get("exclude_keywords", ())),
        target_regions=tuple(qual.get("target_regions", ())),
        priority_regions=tuple(qual.get("priority_regions", ())),
        priority_agencies=tuple(qual.get("priority_agencies", ())),
        preferred_procurement_modes=tuple(qual.get("preferred_procurement_modes", ())),
    )

    sla_cfg = SLAConfig(
        critical_max_business_days=crit_days,
        high_max_business_days=high_days,
        philippine_holidays=holidays,
    )

    scoring_cfg = ScoringConfig(
        budget_sweet_spot_points=int(scoring.get("budget_sweet_spot_points", 35)),
        budget_in_range_points=int(scoring.get("budget_in_range_points", 20)),
        category_exact_match_points=int(scoring.get("category_exact_match_points", 20)),
        keyword_single_match_points=int(scoring.get("keyword_single_match_points", 10)),
        keyword_multi_match_points=int(scoring.get("keyword_multi_match_points", 15)),
        keyword_only_fallback_points=int(scoring.get("keyword_only_fallback_points", 15)),
        urgency_critical_points=int(scoring.get("urgency_critical_points", 20)),
        urgency_high_points=int(scoring.get("urgency_high_points", 15)),
        urgency_standard_points=int(scoring.get("urgency_standard_points", 10)),
        priority_region_points=int(scoring.get("priority_region_points", 6)),
        other_region_points=int(scoring.get("other_region_points", 2)),
        preferred_mode_points=int(scoring.get("preferred_mode_points", 4)),
    )

    return SupplierProfile(
        company_name=str(supplier.get("company_name", "B2B Supplier")),
        vertical=str(supplier.get("vertical", "General")),
        currency=str(supplier.get("currency", "PHP")),
        timezone_name=tz_name,
        tz=tz,
        qualification=qual_cfg,
        sla=sla_cfg,
        scoring=scoring_cfg,
    )
