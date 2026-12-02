import type { PipelineMetrics } from '../types';
import { formatPhp, formatPhpCompact } from '../lib/presets';

interface KpiStripProps {
  metrics: PipelineMetrics;
}

export function KpiStrip({ metrics }: KpiStripProps) {
  const avgDeal =
    metrics.qualified_tenders > 0
      ? metrics.qualified_pipeline_abc_php / metrics.qualified_tenders
      : 0;
  const quarantineRate =
    metrics.raw_rows_ingested > 0
      ? (metrics.quarantined_rows / metrics.raw_rows_ingested) * 100
      : 0;

  return (
    <section className="kpi-grid" aria-label="Pipeline Summary Metrics">
      <div className="kpi-card">
        <span className="kpi-label">Raw Rows Processed</span>
        <span className="kpi-value">{metrics.raw_rows_ingested.toLocaleString()}</span>
        <span className="kpi-meta">
          <strong>{metrics.unique_open_tenders.toLocaleString()}</strong> unique open tenders rolled up
          from {metrics.valid_line_item_rows.toLocaleString()} valid rows
        </span>
      </div>

      <div className="kpi-card">
        <span className="kpi-label">Qualified B2B Bids</span>
        <span className="kpi-value">{metrics.qualified_tenders.toLocaleString()}</span>
        <span className="kpi-meta">
          <strong>{metrics.qualification_rate_pct.toFixed(2)}%</strong> qualification rate &middot;{' '}
          <strong>{metrics.sla_breakdown.CRITICAL}</strong> CRITICAL &middot;{' '}
          <strong>{metrics.sla_breakdown.HIGH}</strong> HIGH
        </span>
      </div>

      <div className="kpi-card">
        <span className="kpi-label">Qualified Pipeline ABC</span>
        <span className="kpi-value">{formatPhpCompact(metrics.qualified_pipeline_abc_php)}</span>
        <span className="kpi-meta">
          {formatPhp(metrics.qualified_pipeline_abc_php)} &middot; Avg{' '}
          <strong>{formatPhpCompact(avgDeal)}</strong>/bid
        </span>
      </div>

      <div className="kpi-card">
        <span className="kpi-label">Quarantined Exceptions</span>
        <span className="kpi-value">{metrics.quarantined_rows.toLocaleString()}</span>
        <span className="kpi-meta">
          <strong>{quarantineRate.toFixed(1)}%</strong> of raw rows isolated to{' '}
          <span className="code-chip">exceptions_log.csv</span>
        </span>
      </div>
    </section>
  );
}
