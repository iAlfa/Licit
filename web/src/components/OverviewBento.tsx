import { useMemo } from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { PipelineMetrics, QualifiedBid } from '../types';
import { formatCompactPhp, formatWholePhp } from '../lib/formatDisplay';
import type { SlaFilter } from './PipelineView';

interface OverviewBentoProps {
  metrics: PipelineMetrics;
  qualifiedBids: QualifiedBid[];
  onJumpToPipeline: (tier?: SlaFilter) => void;
}

interface ClosingBucket {
  dateKey: string;
  label: string;
  count: number;
  totalAbc: number;
  isImminent: boolean;
}

function formatShortClosingDate(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!m) return isoDate;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mon = months[Number(m[2]) - 1] ?? m[2];
  return `${mon} ${Number(m[3])}`;
}

export function OverviewBento({
  metrics,
  qualifiedBids,
  onJumpToPipeline,
}: OverviewBentoProps) {
  const { due1d, due2to3d, over3d } = useMemo(() => {
    const d1: QualifiedBid[] = [];
    const d23: QualifiedBid[] = [];
    const gt3: QualifiedBid[] = [];
    for (const b of qualifiedBids) {
      if (b.business_days_remaining <= 1) d1.push(b);
      else if (b.business_days_remaining <= 3) d23.push(b);
      else gt3.push(b);
    }
    return { due1d: d1, due2to3d: d23, over3d: gt3 };
  }, [qualifiedBids]);

  const due1dAbc = useMemo(() => due1d.reduce((s, b) => s + b.abc_php, 0), [due1d]);
  const due23Abc = useMemo(() => due2to3d.reduce((s, b) => s + b.abc_php, 0), [due2to3d]);
  const over3dAbc = useMemo(() => over3d.reduce((s, b) => s + b.abc_php, 0), [over3d]);

  // Parity with metrics.sla_breakdown.CRITICAL (business_days_remaining <= 3)
  const criticalTotal = due1d.length + due2to3d.length;

  const rawTotal = Math.max(metrics.raw_rows_ingested, 1);
  const openTotal = metrics.unique_open_tenders;
  const qualifiedTotal = metrics.qualified_tenders;
  const droppedTotal = metrics.quarantined_rows + metrics.future_published_excluded_rows;

  const openPctOfRaw = (openTotal / rawTotal) * 100;
  const qualifiedPctOfOpen = openTotal > 0 ? (qualifiedTotal / openTotal) * 100 : 0;
  const droppedPctOfRaw = (droppedTotal / rawTotal) * 100;

  // Log-scaled readable widths so qualified (e.g. 60 of 13,000) never collapses to a 1px sliver
  const logMax = Math.log10(rawTotal + 1);
  const openBarWidth = openTotal > 0 ? Math.max((Math.log10(openTotal + 1) / logMax) * 100, 28) : 0;
  const qualBarWidth = qualifiedTotal > 0 ? Math.max((Math.log10(qualifiedTotal + 1) / logMax) * 100, 22) : 0;

  const closingBuckets = useMemo<ClosingBucket[]>(() => {
    const map = new Map<string, { count: number; totalAbc: number; minBiz: number }>();
    for (const b of qualifiedBids) {
      const dateKey = b.closing_datetime_pht.slice(0, 10);
      const prev = map.get(dateKey) ?? { count: 0, totalAbc: 0, minBiz: b.business_days_remaining };
      prev.count += 1;
      prev.totalAbc += b.abc_php;
      prev.minBiz = Math.min(prev.minBiz, b.business_days_remaining);
      map.set(dateKey, prev);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(0, 7)
      .map(([dateKey, v]) => ({
        dateKey,
        label: formatShortClosingDate(dateKey),
        count: v.count,
        totalAbc: v.totalAbc,
        isImminent: v.minBiz <= 3,
      }));
  }, [qualifiedBids]);

  const maxBucketCount = Math.max(...closingBuckets.map((b) => b.count), 1);
  const peakImminentCount = Math.max(
    ...closingBuckets.filter((b) => b.isImminent).map((b) => b.count),
    0
  );

  return (
    <section className="bento-strip" aria-label="Pipeline triage summary">
      {/* 1. Triage Funnel Card (White) */}
      <article className="bento-card bento-stagger-1">
        <div className="bento-card-head">
          <div>
            <h2 className="bento-card-title">Triage funnel</h2>
            <p className="bento-card-sub">
              {droppedTotal.toLocaleString('en-PH')} dropped ({droppedPctOfRaw.toFixed(1)}%)
            </p>
          </div>
          <span className="bento-pill-neutral tabular-nums">
            {metrics.qualification_rate_pct.toFixed(1)}% fit
          </span>
        </div>

        <div className="funnel-rows">
          <div className="funnel-row">
            <div className="funnel-row-meta">
              <span className="funnel-row-label">Raw intake</span>
              <span className="funnel-row-val tabular-nums">
                {metrics.raw_rows_ingested.toLocaleString('en-PH')}
              </span>
            </div>
            <div className="funnel-track">
              <div className="funnel-fill funnel-fill-raw" style={{ width: '100%' }} />
            </div>
          </div>

          <div className="funnel-row">
            <div className="funnel-row-meta">
              <span className="funnel-row-label">Open tenders</span>
              <span className="funnel-row-val tabular-nums">
                {openTotal.toLocaleString('en-PH')}
                <span className="funnel-row-pct">{openPctOfRaw.toFixed(1)}%</span>
              </span>
            </div>
            <div className="funnel-track">
              <div
                className="funnel-fill funnel-fill-open"
                style={{ width: `${openBarWidth}%` }}
              />
            </div>
          </div>

          <div className="funnel-row">
            <div className="funnel-row-meta">
              <span className="funnel-row-label">Qualified</span>
              <span className="funnel-row-val tabular-nums">
                {qualifiedTotal.toLocaleString('en-PH')}
                <span className="funnel-row-pct">{qualifiedPctOfOpen.toFixed(1)}%</span>
              </span>
            </div>
            <div className="funnel-track">
              <div
                className="funnel-fill funnel-fill-qualified"
                style={{ width: `${qualBarWidth}%` }}
              />
            </div>
          </div>
        </div>
      </article>

      {/* 2. Deadline Urgency Split Card (White) */}
      <article className="bento-card bento-stagger-2">
        <div className="bento-card-head">
          <div>
            <h2 className="bento-card-title">Deadline urgency</h2>
            <p className="bento-card-sub">PH business days remaining</p>
          </div>
          <button
            type="button"
            className="bento-link-btn"
            onClick={() => onJumpToPipeline('ALL')}
            title="Open full bid queue"
          >
            <span>Queue</span>
            <ArrowUpRight size={13} strokeWidth={1.75} />
          </button>
        </div>

        <div className="urgency-rows">
          <button
            id="bento-filter-due-1d"
            type="button"
            className="urgency-row"
            onClick={() => onJumpToPipeline('DUE_1D')}
          >
            <span className="urgency-row-left">
              <span className="urgency-dot urgency-dot-red" />
              <span className="urgency-label">Due &le; 1d</span>
            </span>
            <span className="urgency-row-right tabular-nums">
              <span className="urgency-abc">{formatCompactPhp(due1dAbc)}</span>
              <span className="urgency-count urgency-count-red">{due1d.length}</span>
            </span>
          </button>

          <button
            id="bento-filter-due-2-3d"
            type="button"
            className="urgency-row"
            onClick={() => onJumpToPipeline('DUE_2_3D')}
          >
            <span className="urgency-row-left">
              <span className="urgency-dot urgency-dot-amber" />
              <span className="urgency-label">2&ndash;3d</span>
            </span>
            <span className="urgency-row-right tabular-nums">
              <span className="urgency-abc">{formatCompactPhp(due23Abc)}</span>
              <span className="urgency-count urgency-count-amber">{due2to3d.length}</span>
            </span>
          </button>

          <button
            id="bento-filter-over-3d"
            type="button"
            className="urgency-row"
            onClick={() => onJumpToPipeline('OVER_3D')}
          >
            <span className="urgency-row-left">
              <span className="urgency-dot urgency-dot-periwinkle" />
              <span className="urgency-label">&gt; 3d</span>
            </span>
            <span className="urgency-row-right tabular-nums">
              <span className="urgency-abc">{formatCompactPhp(over3dAbc)}</span>
              <span className="urgency-count urgency-count-neutral">{over3d.length}</span>
            </span>
          </button>
        </div>
      </article>

      {/* 3. Closing Schedule & Pipeline Card (Dark Charcoal #1C1C1E) */}
      <article className="bento-card bento-card-dark bento-stagger-3">
        <div className="dark-hero-metrics">
          <div className="dark-metric">
            <span className="dark-pill-bar dark-pill-lime" aria-hidden="true" />
            <div>
              <div className="dark-metric-label">Qualified Pipeline ABC</div>
              <div className="dark-metric-value tabular-nums">
                {formatCompactPhp(metrics.qualified_pipeline_abc_php)}
              </div>
            </div>
          </div>

          <div className="dark-metric">
            <span className="dark-pill-bar dark-pill-periwinkle" aria-hidden="true" />
            <div>
              <div className="dark-metric-label">Closing &le; 3 Days</div>
              <div className="dark-metric-value tabular-nums">{criticalTotal}</div>
            </div>
          </div>
        </div>

        <div className="capsule-chart" role="img" aria-label="Upcoming tender closings by date">
          {closingBuckets.length === 0 ? (
            <div className="capsule-empty">No upcoming closing dates</div>
          ) : (
            closingBuckets.map((bucket) => {
              const heightPct = Math.max((bucket.count / maxBucketCount) * 100, 18);
              const isPeak = bucket.isImminent && bucket.count === peakImminentCount && peakImminentCount > 0;
              const barVariant = isPeak
                ? 'capsule-bar-lime'
                : bucket.isImminent
                  ? 'capsule-bar-periwinkle'
                  : 'capsule-bar-hatched';
              return (
                <div
                  key={bucket.dateKey}
                  className="capsule-col"
                  title={`${bucket.label}: ${bucket.count} tender${bucket.count === 1 ? '' : 's'} (${formatWholePhp(bucket.totalAbc)})`}
                >
                  <span className="capsule-count tabular-nums">{bucket.count}</span>
                  <div className="capsule-track">
                    <div
                      className={`capsule-bar ${barVariant}`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                  <span className="capsule-label">{bucket.label}</span>
                </div>
              );
            })
          )}
        </div>
      </article>
    </section>
  );
}
