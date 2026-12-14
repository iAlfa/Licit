import { useMemo } from 'react';
import { ArrowRight } from 'lucide-react';
import type { PipelineMetrics, QualifiedBid } from '../types';
import {
  compareBidsByDeadline,
  formatClosingTimestamp,
  formatWholePhp,
  getUrgencyTone,
  smartCaseProcurementText,
} from '../lib/formatDisplay';
import { OverviewBento } from './OverviewBento';
import type { SlaFilter } from './PipelineView';

const DISQUAL_LABELS: Record<string, string> = {
  OUT_OF_SCOPE_CLASSIFICATION: 'Outside classification scope',
  BELOW_MIN_ABC: 'Below minimum budget',
  ABOVE_MAX_ABC: 'Above maximum budget',
  EXCLUDED_KEYWORD_MATCH: 'Excluded notice keywords',
  NON_TARGET_VERTICAL: 'Outside selected vertical',
  INSUFFICIENT_LEAD_TIME: 'Below minimum lead-time days',
  EXCEEDS_2X_SLCC: 'Exceeds 2× SLCC ceiling',
  EXPIRED_PAST_CLOSING: 'Past closing deadline',
};

interface OverviewViewProps {
  metrics: PipelineMetrics;
  qualifiedBids: QualifiedBid[];
  onSelectBid: (bid: QualifiedBid) => void;
  onJumpToPipeline: (tier?: SlaFilter) => void;
}

export function OverviewView({
  metrics,
  qualifiedBids,
  onSelectBid,
  onJumpToPipeline,
}: OverviewViewProps) {
  const maxAgencyAbc = Math.max(...metrics.top_agencies.map((a) => a.total_abc_php), 1);
  const hasCritical = metrics.sla_breakdown.CRITICAL > 0;

  const urgentBids = useMemo(() => {
    const sorted = [...qualifiedBids].sort(compareBidsByDeadline);
    if (hasCritical) {
      return sorted.filter((b) => b.sla_tier === 'CRITICAL').slice(0, 10);
    }
    return sorted.slice(0, 8);
  }, [qualifiedBids, hasCritical]);

  return (
    <div>
      <OverviewBento
        metrics={metrics}
        qualifiedBids={qualifiedBids}
        onJumpToPipeline={onJumpToPipeline}
      />

      {/* Primary Action Surface: Live Triage Table */}
      <section className="panel" aria-label="Due soonest qualified tenders" style={{ marginBottom: 16 }}>
        <div className="panel-pad" style={{ paddingBottom: 12 }}>
          <div className="panel-head" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="panel-title">
                {hasCritical
                  ? `Closing within 3 business days (${metrics.sla_breakdown.CRITICAL})`
                  : 'Soonest closing tenders'}
              </h2>
              <p className="panel-sub">
                Select any row to inspect scoring, SLCC capacity, and RA 9184 bid checklist
              </p>
            </div>
            <button
              id="overview-open-bids-cta"
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onJumpToPipeline('ALL')}
            >
              <span>Full bid queue ({metrics.qualified_tenders})</span>
              <ArrowRight size={14} strokeWidth={1.5} />
            </button>
          </div>
        </div>

        {urgentBids.length === 0 ? (
          <div className="empty-state">No open tenders match the current rules</div>
        ) : (
          <div className="table-scroll">
            <table className="docket-table overview-hero-table">
              <thead>
                <tr>
                  <th>Closing (PHT)</th>
                  <th>Portal &amp; ref no.</th>
                  <th>Procuring agency</th>
                  <th>Notice</th>
                  <th className="num">Score</th>
                  <th className="num">Budget (ABC)</th>
                </tr>
              </thead>
              <tbody>
                {urgentBids.map((bid) => {
                  const closing = formatClosingTimestamp(bid.closing_datetime_pht);
                  const tone = getUrgencyTone(bid.business_days_remaining);
                  const badgeTier =
                    tone === 'imminent' ? 'CRITICAL' : tone === 'soon' ? 'HIGH' : 'STANDARD';
                  const agencyText = smartCaseProcurementText(bid.procuring_entity);
                  const noticeText = smartCaseProcurementText(bid.notice_title);
                  return (
                    <tr
                      key={`${bid.source_system}::${bid.bid_reference_no}`}
                      className="clickable"
                      tabIndex={0}
                      onClick={() => onSelectBid(bid)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectBid(bid);
                        }
                      }}
                    >
                      <td>
                        <span className={`countdown-chip countdown-${badgeTier}`}>
                          <span className={`sla-dot dot-${badgeTier.toLowerCase()}`} />
                          {bid.business_days_remaining}d left
                        </span>
                        <div className="cell-meta mono tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                          {closing.short}
                        </div>
                      </td>
                      <td>
                        <span className="ref-code tabular-nums" translate="no">
                          #{bid.bid_reference_no}
                        </span>
                        <div className="cell-meta">{bid.source_system}</div>
                      </td>
                      <td className="agency-col">
                        <div className="cell-main agency-truncate" title={bid.procuring_entity}>
                          {agencyText}
                        </div>
                        <div className="cell-meta">{bid.region}</div>
                      </td>
                      <td>
                        <div className="cell-main title-clamp" title={bid.notice_title}>
                          {noticeText}
                        </div>
                        <div className="cell-meta">
                          {bid.procurement_category}
                          {bid.line_item_count > 1 ? ` · ${bid.line_item_count} line items` : ''}
                        </div>
                      </td>
                      <td className="num">
                        <span className="score-pill tabular-nums">{bid.lead_score}</span>
                      </td>
                      <td className="num cell-main tabular-nums">{formatWholePhp(bid.abc_php)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Compact Secondary Pair: Top Procuring Agencies + Intake & Vertical Audit */}
      <div className="editorial-grid">
        <section className="panel panel-pad">
          <div className="panel-head">
            <div>
              <h2 className="panel-title">Top procuring agencies</h2>
              <p className="panel-sub">Matching pipeline budget in PHP</p>
            </div>
            <span className="cell-meta tabular-nums" style={{ marginTop: 0 }}>
              {metrics.top_agencies.length} agencies
            </span>
          </div>

          {metrics.top_agencies.length === 0 ? (
            <div className="empty-state">No matching tenders in current run</div>
          ) : (
            metrics.top_agencies.map((ag, idx) => (
              <div className="chart-row" key={ag.agency}>
                <div className="chart-row-agency">
                  <div className="chart-row-label" title={ag.agency}>
                    {smartCaseProcurementText(ag.agency)}
                  </div>
                  <div className="cell-meta tabular-nums">
                    {ag.qualified_bids} tender{ag.qualified_bids === 1 ? '' : 's'}
                  </div>
                </div>
                <div className="chart-row-val tabular-nums">{formatWholePhp(ag.total_abc_php)}</div>
                <div className="chart-track">
                  <div
                    className="chart-fill"
                    style={{
                      width: `${Math.max((ag.total_abc_php / maxAgencyAbc) * 100, 3)}%`,
                      background: idx === 0 ? 'var(--accent-lime)' : 'var(--accent-periwinkle)',
                    }}
                  />
                </div>
              </div>
            ))
          )}
        </section>

        <section className="panel panel-pad">
          <div className="panel-head">
            <div>
              <h2 className="panel-title">Intake &amp; vertical audit</h2>
              <p className="panel-sub">Row reconciliation &amp; rule exclusions</p>
            </div>
          </div>

          <div className="ledger-list">
            <div className="ledger-row">
              <span className="ledger-row-label">Raw CSV rows read</span>
              <span className="ledger-row-val tabular-nums">
                {metrics.raw_rows_ingested.toLocaleString('en-PH')}
              </span>
            </div>
            <div className="ledger-row">
              <span className="ledger-row-label">Filtered out (closed or invalid)</span>
              <span className="ledger-row-val tabular-nums">
                {metrics.quarantined_rows.toLocaleString('en-PH')}
              </span>
            </div>
            <div className="ledger-row">
              <span className="ledger-row-label">Unique open tenders</span>
              <span className="ledger-row-val tabular-nums">
                {metrics.unique_open_tenders.toLocaleString('en-PH')}
              </span>
            </div>
            <div className="ledger-row">
              <span className="ledger-row-label">Matching your vertical</span>
              <span className="ledger-row-val tabular-nums" style={{ fontWeight: 600 }}>
                {metrics.qualified_tenders.toLocaleString('en-PH')}
              </span>
            </div>
          </div>

          {Object.keys(metrics.disqualification_breakdown).length > 0 ? (
            <>
              <div className="panel-head" style={{ marginTop: 18, marginBottom: 8 }}>
                <h3 className="panel-title" style={{ fontSize: 13 }}>
                  Filtered by vertical rules
                </h3>
              </div>
              <div className="ledger-list">
                {Object.entries(metrics.disqualification_breakdown).map(([reason, cnt]) => (
                  <div className="ledger-row" key={reason}>
                    <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                      {DISQUAL_LABELS[reason] ?? reason}
                    </span>
                    <span className="ledger-row-val tabular-nums">
                      {cnt.toLocaleString('en-PH')}
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : null}

          {metrics.input_files.length > 0 ? (
            <details className="source-files-details">
              <summary>Source files ({metrics.input_files.length})</summary>
              <ul className="source-files-list">
                {metrics.input_files.map((fname) => (
                  <li key={fname} className="mono">
                    {fname}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>
      </div>
    </div>
  );
}
