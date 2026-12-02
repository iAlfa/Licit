"""CLI entry point for the PhilGEPS B2B Bid Triage & Pipeline Tracker."""

from __future__ import annotations

import argparse
from datetime import datetime
from pathlib import Path
from typing import List, Optional, Sequence

from src.config import load_supplier_profile
from src.ingest import MANILA_TZ, load_input_files
from src.models import PipelineMetrics
from src.reporting import (
    compute_metrics,
    write_dashboard_html,
    write_exceptions_csv,
    write_metrics_json,
    write_pipeline_workbook,
    write_qualified_csv,
)
from src.triage import triage_tenders
from src.validate import validate_and_rollup


def parse_as_of_arg(raw: Optional[str]) -> datetime:
    """Parse --as-of-date (YYYY-MM-DD or YYYY-MM-DD HH:MM) in Asia/Manila timezone."""
    if not raw:
        return datetime.now(MANILA_TZ)
    text = raw.strip()
    for fmt, is_date_only in (
        ("%Y-%m-%d %H:%M", False),
        ("%Y-%m-%dT%H:%M", False),
        ("%Y-%m-%d", True),
    ):
        try:
            dt = datetime.strptime(text, fmt)
            if is_date_only:
                # Start of Philippine business day (09:00 PHT) for reproducible daily triage runs
                return dt.replace(hour=9, minute=0, second=0, tzinfo=MANILA_TZ)
            return dt.replace(tzinfo=MANILA_TZ)
        except ValueError:
            continue
    raise ValueError(
        f"Invalid --as-of-date '{raw}'. Expected YYYY-MM-DD or 'YYYY-MM-DD HH:MM' (Asia/Manila)."
    )


def run_pipeline(
    *,
    input_paths: Sequence[Path | str],
    config_path: Path | str,
    output_dir: Path | str,
    as_of_dt: datetime,
    historical_replay_mode: bool = False,
) -> PipelineMetrics:
    """Execute end-to-end deterministic ingestion, validation, triage, and reporting."""
    profile = load_supplier_profile(config_path)
    file_names, raw_rows = load_input_files(input_paths)

    validation = validate_and_rollup(
        raw_rows=raw_rows,
        as_of_dt=as_of_dt,
        tz=profile.tz,
        historical_replay_mode=historical_replay_mode,
    )
    triage = triage_tenders(
        tenders=validation.tenders,
        profile=profile,
        as_of_dt=as_of_dt,
    )
    metrics = compute_metrics(
        input_files=file_names,
        raw_rows_count=len(raw_rows),
        validation=validation,
        triage=triage,
        profile=profile,
        as_of_dt=as_of_dt,
        historical_replay_mode=historical_replay_mode,
    )

    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=True)
    write_exceptions_csv(validation.exceptions, out / "exceptions_log.csv")
    write_qualified_csv(triage.qualified_bids, out / "qualified_bids.csv")
    write_metrics_json(metrics, out / "summary_metrics.json")
    write_pipeline_workbook(
        qualified_bids=triage.qualified_bids,
        exceptions=validation.exceptions,
        metrics=metrics,
        out_path=out / "b2b_bid_pipeline.xlsx",
    )
    write_dashboard_html(
        qualified_bids=triage.qualified_bids,
        metrics=metrics,
        out_path=out / "dashboard.html",
    )
    return metrics


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="PhilGEPS B2B Bid Triage & Pipeline Tracker (Deterministic RevOps Pipeline)"
    )
    parser.add_argument(
        "--input",
        nargs="+",
        default=["data/raw"],
        help="One or more CSV files or directories containing PhilGEPS 1.5 / mPhilGEPS CSV exports.",
    )
    parser.add_argument(
        "--config",
        default="config/supplier_profile.yaml",
        help="Path to supplier qualification YAML profile.",
    )
    parser.add_argument(
        "--output-dir",
        default="outputs",
        help="Directory where Excel, CSV, JSON, and HTML deliverables will be written.",
    )
    parser.add_argument(
        "--as-of-date",
        default=None,
        help="Evaluation date/time in Asia/Manila (YYYY-MM-DD or 'YYYY-MM-DD HH:MM'). Defaults to now (PHT).",
    )
    parser.add_argument(
        "--historical-replay",
        action="store_true",
        help=(
            "Enable historical Open Data archive replay: evaluates openness strictly by "
            "published_at <= as_of <= closing_at (still quarantining Cancelled/Failed and expired notices)."
        ),
    )
    return parser


def main(argv: Optional[List[str]] = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)
    as_of_dt = parse_as_of_arg(args.as_of_date)

    metrics = run_pipeline(
        input_paths=args.input,
        config_path=args.config,
        output_dir=args.output_dir,
        as_of_dt=as_of_dt,
        historical_replay_mode=args.historical_replay,
    )

    print("=== PhilGEPS B2B Bid Triage Complete ===")
    print(f"As-Of (Asia/Manila): {metrics.as_of_datetime_pht} | Replay Mode: {metrics.historical_replay_mode}")
    print(f"Raw Rows Ingested:   {metrics.raw_rows_ingested:,}")
    print(f"Future-Excluded:     {metrics.future_published_excluded_rows:,}")
    print(f"Quarantined Rows:    {metrics.quarantined_rows:,} -> {Path(args.output_dir) / 'exceptions_log.csv'}")
    print(f"Unique Open Tenders: {metrics.unique_open_tenders:,} (rolled up {metrics.rolled_up_line_items:,} line items)")
    print(
        f"Qualified ICT Bids:  {metrics.qualified_tenders:,} ({metrics.qualification_rate_pct:.2f}%) | "
        f"Pipeline ABC: PHP {metrics.qualified_pipeline_abc_php:,.2f}"
    )
    print(f"SLA Breakdown:       {metrics.sla_breakdown}")
    print(f"Deliverables:        {Path(args.output_dir) / 'b2b_bid_pipeline.xlsx'} | {Path(args.output_dir) / 'dashboard.html'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
