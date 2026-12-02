import { useEffect } from 'react';
import { X } from 'lucide-react';
import type { QualifiedBid } from '../types';
import { formatPhp } from '../lib/presets';

interface BidDrawerProps {
  bid: QualifiedBid | null;
  onClose: () => void;
}

function parseScoreBreakdown(breakdown: string): Array<{ label: string; score: number; max: number }> {
  const maxMap: Record<string, number> = {
    Budget: 35,
    Fit: 35,
    SLA: 20,
    'Geo/Mode': 10,
  };
  return breakdown.split('|').map((part) => {
    const [k, v] = part.split(':').map((s) => s.trim());
    return {
      label: k || 'Factor',
      score: Number(v) || 0,
      max: maxMap[k] ?? 35,
    };
  });
}

export function BidDrawer({ bid, onClose }: BidDrawerProps) {
  useEffect(() => {
    if (!bid) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bid, onClose]);

  if (!bid) return null;

  const breakdownItems = parseScoreBreakdown(bid.score_breakdown);

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-bid-title"
      onClick={onClose}
    >
      <aside className="drawer" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className={`countdown-chip countdown-${bid.sla_tier}`}>
                <span className={`sla-dot dot-${bid.sla_tier.toLowerCase()}`} />
                {bid.business_days_remaining}d left
              </span>
              <span className="ref-code">#{bid.bid_reference_no}</span>
              <span className="cell-meta" style={{ marginTop: 0 }}>
                {bid.source_system}
              </span>
            </div>
            <h2 id="drawer-bid-title" className="drawer-title">
              {bid.notice_title}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-quiet"
            onClick={onClose}
            aria-label="Close bid details"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <div className="drawer-body">
          <div className="drawer-callout">
            <div className="drawer-callout-label">Recommended action · Rank #{bid.rank}</div>
            <div>{bid.recommended_action}</div>
          </div>

          <div className="meta-grid">
            <div className="meta-box">
              <div className="meta-box-label">Approved budget (ABC)</div>
              <div className="meta-box-val mono">{formatPhp(bid.abc_php)}</div>
            </div>
            <div className="meta-box">
              <div className="meta-box-label">Submission window</div>
              <div className="meta-box-val">
                {bid.business_days_remaining} business day
                {bid.business_days_remaining === 1 ? '' : 's'}{' '}
                <span className="cell-meta">({bid.calendar_days_remaining} calendar)</span>
              </div>
            </div>
            <div className="meta-box">
              <div className="meta-box-label">Closing deadline</div>
              <div className="meta-box-val mono" style={{ fontSize: 13 }}>
                {bid.closing_datetime_pht}
              </div>
            </div>
            <div className="meta-box">
              <div className="meta-box-label">Published date</div>
              <div className="meta-box-val mono" style={{ fontSize: 13 }}>
                {bid.published_date_pht}
              </div>
            </div>
          </div>

          <div>
            <div className="panel-head" style={{ marginBottom: 8 }}>
              <span className="panel-title">Score breakdown</span>
              <span className="mono" style={{ fontSize: 14, fontWeight: 500 }}>
                {bid.lead_score} / 100
              </span>
            </div>
            {breakdownItems.map((item, idx) => (
              <div className="chart-row" key={item.label}>
                <span className="chart-row-label">{item.label}</span>
                <span className="chart-row-val">
                  {item.score} / {item.max}
                </span>
                <div className="chart-track">
                  <div
                    className="chart-fill"
                    style={{
                      width: `${Math.min(100, (item.score / item.max) * 100)}%`,
                      background: idx === 0 ? 'var(--accent)' : '#737373',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="meta-grid">
            <div className="meta-box" style={{ gridColumn: '1 / -1' }}>
              <div className="meta-box-label">Procuring entity</div>
              <div className="meta-box-val">{bid.procuring_entity}</div>
            </div>
            <div className="meta-box">
              <div className="meta-box-label">Region &amp; delivery</div>
              <div className="meta-box-val">
                {bid.region}
                {bid.area_of_delivery && bid.area_of_delivery !== bid.region
                  ? ` · ${bid.area_of_delivery}`
                  : ''}
              </div>
            </div>
            <div className="meta-box">
              <div className="meta-box-label">Procurement mode</div>
              <div className="meta-box-val">{bid.procurement_mode}</div>
            </div>
            <div className="meta-box">
              <div className="meta-box-label">Category &amp; line items</div>
              <div className="meta-box-val">
                {bid.procurement_category} ({bid.line_item_count})
              </div>
            </div>
            <div className="meta-box">
              <div className="meta-box-label">Matched keywords</div>
              <div className="meta-box-val">
                {bid.matched_keywords || (bid.matched_category ? 'Category match' : '—')}
              </div>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
