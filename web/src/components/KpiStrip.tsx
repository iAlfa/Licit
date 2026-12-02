import type { PipelineMetrics } from '../types';

interface KpiStripProps {
  metrics: PipelineMetrics;
}

function formatWholePhp(amount: number): string {
  return `₱${Math.round(amount).toLocaleString('en-PH')}`;
}

export function KpiStrip({ metrics }: KpiStripProps) {
  const avgDeal =
    metrics.qualified_tenders > 0
      ? metrics.qualified_pipeline_abc_php / metrics.qualified_tenders
      : 0;
  const quarantinePct =
    metrics.raw_rows_ingested > 0
      ? ((metrics.quarantined_rows / metrics.raw_rows_ingested) * 100).toFixed(1)
      : '0.0';

  return (
    <section className="kpi-row" aria-label="Key pipeline figures">
      <div className="kpi-card">
        <div className="kpi-label">Raw rows processed</div>
        <div className="kpi-figure">{metrics.raw_rows_ingested.toLocaleString()}</div>
        <div className="kpi-delta">
          <span className="kpi-delta-strong">{metrics.unique_open_tenders.toLocaleString()}</span>{' '}
          open tenders after {metrics.rolled_up_line_items.toLocaleString()} item rollups
        </div>
      </div>

      <div className="kpi-card">
        <div className="kpi-label">Qualified bids</div>
        <div className="kpi-figure">{metrics.qualified_tenders.toLocaleString()}</div>
        <div className="kpi-delta">
          <span className="kpi-delta-strong">{metrics.qualification_rate_pct.toFixed(1)}%</span> of{' '}
          {metrics.unique_open_tenders.toLocaleString()} open tenders
        </div>
      </div>

      <div className="kpi-card">
        <div className="kpi-label">Qualified pipeline</div>
        <div className="kpi-figure">{formatWholePhp(metrics.qualified_pipeline_abc_php)}</div>
        <div className="kpi-delta">
          Average <span className="kpi-delta-strong">{formatWholePhp(avgDeal)}</span> per tender
        </div>
      </div>

      <div className="kpi-card">
        <div className="kpi-label">Quarantined rows</div>
        <div className="kpi-figure">{metrics.quarantined_rows.toLocaleString()}</div>
        <div className="kpi-delta">
          <span className="kpi-delta-strong">{quarantinePct}%</span> isolated to exceptions log
        </div>
      </div>
    </section>
  );
}
