import { useDeferredValue, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import type { PipelineMetrics, QualifiedBid, SlaTier } from '../types';
import { triggerCsvDownload } from '../lib/philgepsEngine';

export type SlaFilter = 'ALL' | SlaTier;

interface PipelineViewProps {
  bids: QualifiedBid[];
  metrics: PipelineMetrics;
  slaFilter: SlaFilter;
  onSlaFilterChange: (tier: SlaFilter) => void;
  globalSearch: string;
  selectedBid: QualifiedBid | null;
  onSelectBid: (bid: QualifiedBid) => void;
}

function formatWholePhp(amount: number): string {
  return `₱${Math.round(amount).toLocaleString('en-PH')}`;
}

export function PipelineView({
  bids,
  metrics,
  slaFilter,
  onSlaFilterChange,
  globalSearch,
  selectedBid,
  onSelectBid,
}: PipelineViewProps) {
  const [regionFilter, setRegionFilter] = useState<string>('ALL');
  const [systemFilter, setSystemFilter] = useState<string>('ALL');
  const [minAbc, setMinAbc] = useState<number>(0);
  const deferredSearch = useDeferredValue(globalSearch);

  const regions = useMemo(() => {
    const set = new Set<string>();
    for (const b of bids) set.add(b.region);
    return Array.from(set).sort();
  }, [bids]);

  const systems = useMemo(() => {
    const set = new Set<string>();
    for (const b of bids) set.add(b.source_system);
    return Array.from(set).sort();
  }, [bids]);

  const filteredBids = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return bids.filter((b) => {
      if (slaFilter !== 'ALL' && b.sla_tier !== slaFilter) return false;
      if (regionFilter !== 'ALL' && b.region !== regionFilter) return false;
      if (systemFilter !== 'ALL' && b.source_system !== systemFilter) return false;
      if (minAbc > 0 && b.abc_php < minAbc) return false;
      if (q) {
        const hay =
          `${b.bid_reference_no} ${b.procuring_entity} ${b.notice_title} ${b.procurement_category} ${b.matched_keywords} ${b.region}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [bids, slaFilter, regionFilter, systemFilter, minAbc, deferredSearch]);

  const filteredAbc = useMemo(
    () => filteredBids.reduce((sum, b) => sum + b.abc_php, 0),
    [filteredBids]
  );

  const totalBids = Math.max(metrics.qualified_tenders, 1);
  const critPct = (metrics.sla_breakdown.CRITICAL / totalBids) * 100;
  const highPct = (metrics.sla_breakdown.HIGH / totalBids) * 100;
  const stdPct = (metrics.sla_breakdown.STANDARD / totalBids) * 100;

  return (
    <div>
      {/* Bright Moment: SLA Pressure & Pipeline Allocation Strip */}
      <section className="sla-strip-card" aria-label="SLA deadline distribution">
        <div className="sla-strip-head">
          <span className="sla-strip-title">Deadline pressure across open bids</span>
          <div className="sla-strip-legend">
            <button
              type="button"
              className="legend-item"
              onClick={() => onSlaFilterChange(slaFilter === 'CRITICAL' ? 'ALL' : 'CRITICAL')}
            >
              <span className="sla-dot dot-critical" />
              <span>Critical &le;3d</span>
              <strong>{metrics.sla_breakdown.CRITICAL}</strong>
              <span className="mono">({formatWholePhp(metrics.sla_abc_breakdown.CRITICAL)})</span>
            </button>
            <button
              type="button"
              className="legend-item"
              onClick={() => onSlaFilterChange(slaFilter === 'HIGH' ? 'ALL' : 'HIGH')}
            >
              <span className="sla-dot dot-high" />
              <span>High 4–7d</span>
              <strong>{metrics.sla_breakdown.HIGH}</strong>
              <span className="mono">({formatWholePhp(metrics.sla_abc_breakdown.HIGH)})</span>
            </button>
            <button
              type="button"
              className="legend-item"
              onClick={() => onSlaFilterChange(slaFilter === 'STANDARD' ? 'ALL' : 'STANDARD')}
            >
              <span className="sla-dot dot-standard" />
              <span>Standard &gt;7d</span>
              <strong>{metrics.sla_breakdown.STANDARD}</strong>
              <span className="mono">({formatWholePhp(metrics.sla_abc_breakdown.STANDARD)})</span>
            </button>
          </div>
        </div>
        <div className="stacked-bar" role="img" aria-label="Proportional SLA tier breakdown">
          {critPct > 0 ? (
            <div
              className="stacked-seg"
              style={{ width: `${critPct}%`, background: 'var(--sla-critical)' }}
            />
          ) : null}
          {highPct > 0 ? (
            <div
              className="stacked-seg"
              style={{ width: `${highPct}%`, background: 'var(--sla-high)' }}
            />
          ) : null}
          {stdPct > 0 ? (
            <div
              className="stacked-seg"
              style={{ width: `${stdPct}%`, background: 'var(--sla-standard)' }}
            />
          ) : null}
        </div>
      </section>

      <section className="panel" aria-label="Qualified bid docket">
        <div className="toolbar">
          <div className="seg-group" role="group" aria-label="Filter by SLA window">
            {(
              [
                ['ALL', 'All', bids.length],
                ['CRITICAL', 'Critical', metrics.sla_breakdown.CRITICAL],
                ['HIGH', 'High', metrics.sla_breakdown.HIGH],
                ['STANDARD', 'Standard', metrics.sla_breakdown.STANDARD],
              ] as const
            ).map(([tier, label, count]) => (
              <button
                key={tier}
                id={`filter-sla-${tier.toLowerCase()}`}
                type="button"
                className={`seg-btn ${slaFilter === tier ? 'active' : ''}`}
                onClick={() => onSlaFilterChange(tier)}
              >
                {tier !== 'ALL' ? (
                  <span className={`sla-dot dot-${tier.toLowerCase()}`} />
                ) : null}
                <span>{label}</span>
                <span className="mono" style={{ color: 'var(--ink-muted)' }}>
                  {count}
                </span>
              </button>
            ))}
          </div>

          <div className="toolbar-group">
            <select
              id="pipeline-region-filter"
              aria-label="Filter by region"
              className="select"
              value={regionFilter}
              onChange={(e) => setRegionFilter(e.target.value)}
            >
              <option value="ALL">All regions</option>
              {regions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>

            <select
              id="pipeline-system-filter"
              aria-label="Filter by portal"
              className="select"
              value={systemFilter}
              onChange={(e) => setSystemFilter(e.target.value)}
            >
              <option value="ALL">All portals</option>
              {systems.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <select
              id="pipeline-min-abc"
              aria-label="Minimum budget"
              className="select"
              value={String(minAbc)}
              onChange={(e) => setMinAbc(Number(e.target.value))}
            >
              <option value="0">Any budget</option>
              <option value="500000">&ge; ₱500,000</option>
              <option value="1000000">&ge; ₱1,000,000</option>
              <option value="5000000">&ge; ₱5,000,000</option>
              <option value="10000000">&ge; ₱10,000,000</option>
            </select>

            <button
              id="export-filtered-csv"
              type="button"
              className="btn btn-secondary"
              disabled={filteredBids.length === 0}
              onClick={() => triggerCsvDownload(filteredBids, 'qualified_bids_filtered.csv')}
            >
              <Download size={16} strokeWidth={1.5} />
              Export CSV
            </button>
          </div>
        </div>

        {filteredBids.length === 0 ? (
          <div className="empty-state">No bids match the active filters</div>
        ) : (
          <div className="table-scroll">
            <table className="docket-table">
              <thead>
                <tr>
                  <th className="num">Rank</th>
                  <th>Window</th>
                  <th className="num">Score</th>
                  <th>Ref ID</th>
                  <th>Procuring entity</th>
                  <th>Notice &amp; category</th>
                  <th className="num">Budget (PHP)</th>
                </tr>
              </thead>
              <tbody>
                {filteredBids.map((bid) => {
                  const isSelected =
                    selectedBid?.bid_reference_no === bid.bid_reference_no &&
                    selectedBid?.source_system === bid.source_system;
                  return (
                    <tr
                      key={`${bid.source_system}-${bid.bid_reference_no}`}
                      className={`clickable ${isSelected ? 'selected' : ''}`}
                      tabIndex={0}
                      onClick={() => onSelectBid(bid)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectBid(bid);
                        }
                      }}
                    >
                      <td className="num">{bid.rank}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <span className={`countdown-chip countdown-${bid.sla_tier}`}>
                          <span className={`sla-dot dot-${bid.sla_tier.toLowerCase()}`} />
                          {bid.business_days_remaining}d
                        </span>
                        <div className="cell-meta mono" style={{ whiteSpace: 'nowrap' }}>
                          {bid.closing_datetime_pht.replace(' PHT', '').replace(' (EOD assumed)', '*')}
                        </div>
                      </td>
                      <td className="num">
                        <div className="cell-main">{bid.lead_score}</div>
                        <div className="cell-meta">of 100</div>
                      </td>
                      <td>
                        <div className="ref-code">{bid.bid_reference_no}</div>
                        <div className="cell-meta">{bid.source_system}</div>
                      </td>
                      <td className="agency-col">
                        <div className="cell-main">{bid.procuring_entity}</div>
                        <div className="cell-meta">{bid.region}</div>
                      </td>
                      <td>
                        <div className="title-clamp cell-main" title={bid.notice_title}>
                          {bid.notice_title}
                        </div>
                        <div className="cell-meta">
                          {bid.procurement_category} &middot; {bid.line_item_count} item
                          {bid.line_item_count === 1 ? '' : 's'}
                        </div>
                      </td>
                      <td className="num cell-main">{formatWholePhp(bid.abc_php)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="table-foot">
          <span>
            Showing <span className="mono">{filteredBids.length}</span> of{' '}
            <span className="mono">{bids.length}</span> bids &middot; Filtered total{' '}
            <span className="mono">{formatWholePhp(filteredAbc)}</span>
          </span>
          <span>Select a row to inspect score breakdown (* 17:00 PHT end-of-day assumed)</span>
        </div>
      </section>
    </div>
  );
}
