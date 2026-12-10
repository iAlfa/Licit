import { useCallback, useEffect, useRef, useState } from 'react';
import { Calendar, Check, Copy, FileSpreadsheet, Printer, ShieldAlert, Table2, X } from 'lucide-react';
import type {
  DealChecklist,
  DealStage,
  DealWorkflowState,
  EligibilityProfile,
  QualifiedBid,
} from '../types';
import { evaluateBidEligibility } from '../lib/eligibility';
import { formatPhp } from '../lib/presets';
import { getUrgencyTone, smartCaseProcurementText } from '../lib/formatDisplay';
import {
  CHECKLIST_ITEMS,
  DEAL_STAGES,
  NO_BID_REASONS,
  bidKey,
  checklistProgress,
  defaultDealState,
  downloadBidCalendarInvite,
  exportCrmReadyCsv,
  formatGoogleSheetsTsv,
  formatSalesBrief,
} from '../lib/workflow';

interface BidDrawerProps {
  bid: QualifiedBid | null;
  dealState: DealWorkflowState | null;
  eligibility?: EligibilityProfile;
  maxSlccPhp?: number | null;
  onUpdateDeal: (key: string, patch: Partial<DealWorkflowState>) => void;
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

export function BidDrawer({
  bid,
  dealState,
  eligibility,
  maxSlccPhp = null,
  onUpdateDeal,
  onClose,
}: BidDrawerProps) {
  const drawerRef = useRef<HTMLElement>(null);
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<number | undefined>(undefined);
  const requestClose = useCallback(() => {
    if (closeTimer.current !== undefined) return;
    setClosing(true);
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = undefined;
      setClosing(false);
      onClose();
    }, 180);
  }, [onClose]);
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  const [copiedBrief, setCopiedBrief] = useState(false);
  const [copiedSheets, setCopiedSheets] = useState(false);

  useEffect(() => {
    if (!bid) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    drawerRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        requestClose();
        return;
      }
      if (e.key !== 'Tab' || !drawerRef.current) return;
      const focusable = drawerRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [bid, requestClose]);

  if (!bid) return null;

  const key = bidKey(bid);
  const state = dealState ?? defaultDealState();
  const progress = checklistProgress(state.checklist);
  const breakdownItems = parseScoreBreakdown(bid.score_breakdown);
  const assessment = evaluateBidEligibility(bid, eligibility, maxSlccPhp);
  const showSlccBadge =
    assessment.slccStatus !== 'UNCONFIGURED' &&
    (assessment.slccStatus !== 'EXEMPT_AMP' ||
      (maxSlccPhp !== null && maxSlccPhp > 0) ||
      bid.slcc_status === 'EXEMPT_AMP');

  const handleToggleChecklist = (field: keyof DealChecklist) => {
    onUpdateDeal(key, {
      checklist: {
        ...state.checklist,
        [field]: !state.checklist[field],
      },
    });
  };

  const handleCopyBrief = async () => {
    const text = formatSalesBrief(bid, state);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedBrief(true);
      setTimeout(() => setCopiedBrief(false), 1800);
    } catch {
      // Clipboard fallback
    }
  };

  const handleCopySheetsRow = async () => {
    const tsv = formatGoogleSheetsTsv([bid], { [key]: state }, eligibility, maxSlccPhp, true);
    try {
      await navigator.clipboard.writeText(tsv);
      setCopiedSheets(true);
      setTimeout(() => setCopiedSheets(false), 1800);
    } catch {
      // Clipboard fallback
    }
  };

  return (
    <div
      className={`drawer-backdrop${closing ? ' closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-bid-title"
      onClick={requestClose}
    >
      <aside className={`drawer${closing ? ' closing' : ''}`} ref={drawerRef} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {(() => {
                const tone = getUrgencyTone(bid.business_days_remaining);
                const badgeTier =
                  tone === 'imminent'
                    ? 'CRITICAL'
                    : tone === 'soon' || bid.sla_tier === 'HIGH'
                      ? 'HIGH'
                      : 'STANDARD';
                return (
                  <span className={`countdown-chip countdown-${badgeTier}`}>
                    <span className={`sla-dot dot-${badgeTier.toLowerCase()}`} />
                    {bid.business_days_remaining}d left
                  </span>
                );
              })()}
              <span className="ref-code" translate="no">#{bid.bid_reference_no}</span>
              <span className="cell-meta" style={{ marginTop: 0 }}>
                {bid.source_system}
              </span>
              {showSlccBadge ? (
                <span className={`slcc-chip slcc-${assessment.slccStatus}`} style={{ marginTop: 0 }}>
                  {assessment.slccStatus === 'ELIGIBLE'
                    ? 'SLCC Eligible'
                    : assessment.slccStatus === 'NEEDS_JV'
                      ? 'Exceeds 2× SLCC (JV)'
                      : 'AMP · SLCC exempt'}
                </span>
              ) : null}
              {assessment.docBlockers.length > 0 ? (
                <span className="slcc-chip elig-chip-blocked" style={{ marginTop: 0 }}>
                  {assessment.docBlockers.length === 1
                    ? `${assessment.docBlockers[0].label} expires before close`
                    : `${assessment.docBlockers.length} docs expire before close`}
                </span>
              ) : null}
              {state.lastWebhookPushedAt ? (
                <span
                  className="slcc-chip pushed-chip"
                  style={{ marginTop: 0 }}
                  title={`Dispatched to webhook on ${state.lastWebhookPushedAt}`}
                >
                  Pushed
                </span>
              ) : null}
            </div>
            <h2 id="drawer-bid-title" className="drawer-title">
              {smartCaseProcurementText(bid.notice_title)}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-quiet"
            onClick={requestClose}
            aria-label="Close bid details"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <div className="drawer-body">
          {/* 1-Click Workflow Handoff Bridges */}
          <div className="handoff-row" aria-label="Workflow handoff actions">
            <button
              id="drawer-ics-btn"
              type="button"
              className="handoff-btn"
              onClick={() => downloadBidCalendarInvite(bid)}
              title="Download 48h advance deadline reminder (.ics)"
            >
              <Calendar size={16} strokeWidth={1.5} />
              <span>Calendar .ics</span>
            </button>
            <button
              id="drawer-copy-brief-btn"
              type="button"
              className="handoff-btn"
              onClick={handleCopyBrief}
              title="Copy formatted brief for Slack, Teams, or Email"
            >
              {copiedBrief ? (
                <Check size={16} strokeWidth={1.5} style={{ color: 'var(--sla-standard)' }} />
              ) : (
                <Copy size={16} strokeWidth={1.5} />
              )}
              <span>{copiedBrief ? 'Copied' : 'Copy brief'}</span>
            </button>
            <button
              id="drawer-copy-sheets-btn"
              type="button"
              className="handoff-btn"
              onClick={handleCopySheetsRow}
              title="Copy sanitized TSV row for Google Sheets"
            >
              {copiedSheets ? (
                <Check size={16} strokeWidth={1.5} style={{ color: 'var(--sla-standard)' }} />
              ) : (
                <Table2 size={16} strokeWidth={1.5} />
              )}
              <span>{copiedSheets ? 'Sheets copied' : 'Copy for Sheets'}</span>
            </button>
            <button
              id="drawer-crm-csv-btn"
              type="button"
              className="handoff-btn"
              onClick={() => exportCrmReadyCsv([bid], { [key]: state }, `philgeps_${bid.bid_reference_no}_crm.csv`)}
              title="Export CRM-mapped deal row"
            >
              <FileSpreadsheet size={16} strokeWidth={1.5} />
              <span>CRM CSV</span>
            </button>
            <button
              id="drawer-print-btn"
              type="button"
              className="handoff-btn"
              onClick={() => window.print()}
              title="Print 1-page Bid/No-Bid approval sheet"
            >
              <Printer size={16} strokeWidth={1.5} />
              <span>Print sign-off</span>
            </button>
          </div>

          {/* Bid / No-Bid Sales Decision & Assignment */}
          <section className="drawer-section" aria-label="Deal decision and ownership">
            <div className="panel-head" style={{ marginBottom: 0 }}>
              <span className="panel-title">Sales decision &amp; ownership</span>
              <span className="cell-meta" style={{ marginTop: 0 }}>
                Saved automatically in browser
              </span>
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="drawer-stage-select">Stage</label>
                <select
                  id="drawer-stage-select"
                  className="select"
                  value={state.stage}
                  onChange={(e) => {
                    const nextStage = e.target.value as DealStage;
                    onUpdateDeal(key, {
                      stage: nextStage,
                      noBidReason: nextStage === 'No-Bid' ? state.noBidReason : '',
                    });
                  }}
                >
                  {DEAL_STAGES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="drawer-owner-input">Deal owner</label>
                <input
                  id="drawer-owner-input"
                  type="text"
                  className="input"
                  placeholder="Initials or name"
                  value={state.owner}
                  onChange={(e) => onUpdateDeal(key, { owner: e.target.value })}
                />
              </div>

              {state.stage === 'No-Bid' ? (
                <div className="field full">
                  <label htmlFor="drawer-nobid-reason">No-Bid reason</label>
                  <select
                    id="drawer-nobid-reason"
                    className="select"
                    value={state.noBidReason}
                    onChange={(e) => onUpdateDeal(key, { noBidReason: e.target.value })}
                  >
                    <option value="">Select reason</option>
                    {NO_BID_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              <div className="field full">
                <label htmlFor="drawer-notes-input">Internal deal notes</label>
                <textarea
                  id="drawer-notes-input"
                  className="textarea"
                  placeholder="Distributor quote status, BAC pre-bid notes, margin check"
                  value={state.notes}
                  onChange={(e) => onUpdateDeal(key, { notes: e.target.value })}
                />
              </div>
            </div>
          </section>

          {/* RA 9184 / RA 12009 Bid Readiness Checklist */}
          <section className="drawer-section" aria-label="RA 9184 bid readiness checklist">
            <div className="panel-head" style={{ marginBottom: 0 }}>
              <span className="panel-title">RA 9184 / 12009 bid readiness</span>
              <span className="mono" style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                {progress.done}/{progress.total} ready ({progress.pct}%)
              </span>
            </div>
            {assessment.docBlockers.length > 0 || assessment.docWarningsSoon.length > 0 ? (
              <div
                id="drawer-eligibility-alert"
                className={`drawer-elig-alert ${assessment.docBlockers.length > 0 ? 'blocked' : 'warn'}`}
              >
                <ShieldAlert size={15} strokeWidth={1.6} style={{ flexShrink: 0, marginTop: 1 }} />
                <div>
                  {assessment.docBlockers.map((d) => (
                    <div key={d.docKey}>
                      <strong>{d.label}</strong> expires <span className="mono">{d.expiryDate}</span>{' '}
                      (before close <span className="mono">{d.closingDate}</span>)
                    </div>
                  ))}
                  {assessment.docWarningsSoon.map((d) => (
                    <div key={d.docKey}>
                      <strong>{d.label}</strong> expires <span className="mono">{d.expiryDate}</span>{' '}
                      ({d.daysUntilExpiryFromClose}d after close)
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="chart-track">
              <div
                className="chart-fill"
                style={{
                  width: `${progress.pct}%`,
                  background: progress.pct === 100 ? 'var(--sla-standard)' : 'var(--accent)',
                }}
              />
            </div>
            <div className="checklist-list">
              {CHECKLIST_ITEMS.map((item) => (
                <label key={item.key} className="checklist-item">
                  <input
                    type="checkbox"
                    checked={state.checklist[item.key]}
                    onChange={() => handleToggleChecklist(item.key)}
                  />
                  <div>
                    <div style={{ fontWeight: 500, color: 'var(--ink-primary)' }}>{item.label}</div>
                    <div className="cell-meta" style={{ marginTop: 2 }}>
                      {item.hint}
                    </div>
                  </div>
                </label>
              ))}
            </div>
          </section>

          {/* Tender Financials & Score */}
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
                      background: idx === 0 ? 'var(--accent)' : 'var(--bar-muted)',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="meta-grid">
            <div className="meta-box" style={{ gridColumn: '1 / -1' }}>
              <div className="meta-box-label">Procuring entity</div>
              <div className="meta-box-val" title={bid.procuring_entity}>
                {smartCaseProcurementText(bid.procuring_entity)}
              </div>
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
