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
        <div className="drawer-header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <span className={`sla-pill sla-${bid.sla_tier}`}>{bid.sla_tier}</span>
              <span className="code-chip">Ref #{bid.bid_reference_no}</span>
              <span className="cell-secondary" style={{ marginTop: 0 }}>
                {bid.source_system}
              </span>
            </div>
            <h2 id="drawer-bid-title" style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.35 }}>
              {bid.notice_title}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            aria-label="Close bid detail drawer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="drawer-body">
          <div className="action-callout">
            <strong>Recommended Sales Action (Rank #{bid.rank})</strong>
            {bid.recommended_action}
          </div>

          <div className="detail-grid">
            <div className="detail-item">
              <div className="d-lbl">Approved Budget (ABC)</div>
              <div className="d-val num" style={{ textAlign: 'left', fontSize: 16 }}>
                {formatPhp(bid.abc_php)}
              </div>
            </div>
            <div className="detail-item">
              <div className="d-lbl">Remaining Window (PHT)</div>
              <div className="d-val">
                {bid.business_days_remaining} business day{bid.business_days_remaining === 1 ? '' : 's'}{' '}
                <span className="cell-secondary">({bid.calendar_days_remaining} cal days)</span>
              </div>
            </div>
            <div className="detail-item">
              <div className="d-lbl">Closing Deadline</div>
              <div className="d-val mono" style={{ fontSize: 12.5 }}>
                {bid.closing_datetime_pht}
              </div>
            </div>
            <div className="detail-item">
              <div className="d-lbl">Published Date</div>
              <div className="d-val mono" style={{ fontSize: 12.5 }}>
                {bid.published_date_pht}
              </div>
            </div>
          </div>

          <div>
            <div className="panel-header" style={{ marginBottom: 10, paddingBottom: 8 }}>
              <span className="panel-title">Deterministic Lead Score</span>
              <span className="mono" style={{ fontWeight: 800, fontSize: 15 }}>
                {bid.lead_score} / 100
              </span>
            </div>
            {breakdownItems.map((item) => (
              <div className="bar-row" key={item.label}>
                <div className="bar-meta">
                  <span className="bar-label">{item.label}</span>
                  <span className="bar-value">
                    <strong>{item.score}</strong> / {item.max} pts
                  </span>
                </div>
                <div className="bar-track">
                  <div
                    className="bar-fill"
                    style={{
                      width: `${Math.min(100, (item.score / item.max) * 100)}%`,
                      background: 'var(--brand-primary)',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="detail-grid">
            <div className="detail-item" style={{ gridColumn: '1 / -1' }}>
              <div className="d-lbl">Procuring Entity</div>
              <div className="d-val">{bid.procuring_entity}</div>
            </div>
            <div className="detail-item">
              <div className="d-lbl">Region / Delivery Area</div>
              <div className="d-val">
                {bid.region}
                {bid.area_of_delivery && bid.area_of_delivery !== bid.region
                  ? ` — ${bid.area_of_delivery}`
                  : ''}
              </div>
            </div>
            <div className="detail-item">
              <div className="d-lbl">Procurement Mode</div>
              <div className="d-val">{bid.procurement_mode}</div>
            </div>
            <div className="detail-item">
              <div className="d-lbl">Category &amp; Line Items</div>
              <div className="d-val">
                {bid.procurement_category} ({bid.line_item_count} item
                {bid.line_item_count === 1 ? '' : 's'})
              </div>
            </div>
            <div className="detail-item">
              <div className="d-lbl">Matched Vertical Signals</div>
              <div className="d-val">
                {bid.matched_keywords || (bid.matched_category ? 'Exact Category Match' : '—')}
              </div>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
