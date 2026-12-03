import type { PipelineMetrics } from '../types';

interface KpiStripProps {
  metrics: PipelineMetrics;
  imminentCount?: number;
}

function formatCompactPhp(amount: number): string {
  if (amount >= 1_000_000_000) return `₱${(amount / 1_000_000_000).toFixed(2)}B`;
  if (amount >= 1_000_000) return `₱${(amount / 1_000_000).toFixed(1)}M`;
  if (amount >= 1_000) return `₱${Math.round(amount / 1_000)}K`;
  return `₱${Math.round(amount).toLocaleString('en-PH')}`;
}

export function KpiStrip({ metrics, imminentCount = 0 }: KpiStripProps) {
  const avgDeal =
    metrics.qualified_tenders > 0
      ? metrics.qualified_pipeline_abc_php / metrics.qualified_tenders
      : 0;
  const filteredPct =
    metrics.raw_rows_ingested > 0
      ? ((metrics.quarantined_rows / metrics.raw_rows_ingested) * 100).toFixed(1)
      : '0.0';

  const criticalCount = metrics.sla_breakdown.CRITICAL;
  const dueClass =
    imminentCount > 0
      ? 'kpi-figure-urgent'
      : criticalCount > 0
        ? 'kpi-figure-soon'
        : '';

  return (
    <section className="kpi-strip" aria-label="Pipeline summary figures">
      <div className="kpi-cell">
        <div className="kpi-label">Due &le;3 days</div>
        <div className={`kpi-figure ${dueClass}`}>{criticalCount.toLocaleString()}</div>
        <div className="kpi-delta">
          {imminentCount > 0 ? (
            <>
              <span className="kpi-delta-strong">{imminentCount} due &le;1d</span> &middot;{' '}
            </>
          ) : null}
          <span className="kpi-delta-strong">
            {formatCompactPhp(metrics.sla_abc_breakdown.CRITICAL)}
          </span>{' '}
          closing next
        </div>
      </div>

      <div className="kpi-cell">
        <div className="kpi-label">Matching tenders</div>
        <div className="kpi-figure">{metrics.qualified_tenders.toLocaleString()}</div>
        <div className="kpi-delta">
          <span className="kpi-delta-strong">{metrics.qualification_rate_pct.toFixed(1)}%</span> of{' '}
          {metrics.unique_open_tenders.toLocaleString()} open bids
        </div>
      </div>

      <div className="kpi-cell">
        <div className="kpi-label">Pipeline budget (ABC)</div>
        <div className="kpi-figure">{formatCompactPhp(metrics.qualified_pipeline_abc_php)}</div>
        <div className="kpi-delta">
          Avg <span className="kpi-delta-strong">{formatCompactPhp(avgDeal)}</span> per tender
        </div>
      </div>

      <div className="kpi-cell">
        <div className="kpi-label">Filtered out</div>
        <div className="kpi-figure kpi-figure-muted">
          {metrics.quarantined_rows.toLocaleString()}
        </div>
        <div className="kpi-delta">
          <span className="kpi-delta-strong">{filteredPct}%</span> closed or invalid of{' '}
          {metrics.raw_rows_ingested.toLocaleString()} lines
        </div>
      </div>
    </section>
  );
}
