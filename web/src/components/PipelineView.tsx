import { useDeferredValue, useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import type {
  DealStage,
  DealWorkflowState,
  LiveRulesConfig,
  PipelineMetrics,
  QualifiedBid,
  SlaTier,
} from '../types';
import { VERTICAL_PRESETS } from '../lib/presets';
import {
  DEAL_STAGES,
  bidKey,
  checklistProgress,
  downloadSupplierProfileYaml,
  exportCrmReadyCsv,
  formatStandupDigest,
} from '../lib/workflow';

export type SlaFilter = 'ALL' | SlaTier;
export type StageFilter = 'ALL' | 'HIDE_NOBID' | DealStage;

interface PipelineViewProps {
  bids: QualifiedBid[];
  metrics: PipelineMetrics;
  hasOpenTenders: boolean;
  rules: LiveRulesConfig;
  onRulesChange: (next: LiveRulesConfig) => void;
  onResetRules: () => void;
  slaFilter: SlaFilter;
  onSlaFilterChange: (tier: SlaFilter) => void;
  globalSearch: string;
  selectedBid: QualifiedBid | null;
  onSelectBid: (bid: QualifiedBid) => void;
  deals: Record<string, DealWorkflowState>;
  onBulkUpdateDeals: (keys: string[], patch: Partial<DealWorkflowState>) => void;
}

function formatWholePhp(amount: number): string {
  return `₱${Math.round(amount).toLocaleString('en-PH')}`;
}

export function PipelineView({
  bids,
  metrics,
  hasOpenTenders,
  rules,
  onRulesChange,
  onResetRules,
  slaFilter,
  onSlaFilterChange,
  globalSearch,
  selectedBid,
  onSelectBid,
  deals,
  onBulkUpdateDeals,
}: PipelineViewProps) {
  const [regionFilter, setRegionFilter] = useState<string>('ALL');
  const [systemFilter, setSystemFilter] = useState<string>('ALL');
  const [stageFilter, setStageFilter] = useState<StageFilter>('HIDE_NOBID');
  const [minAbc, setMinAbc] = useState<number>(0);
  const [rulesOpen, setRulesOpen] = useState<boolean>(false);
  const [checkedKeys, setCheckedKeys] = useState<Set<string>>(new Set());
  const [copiedDigest, setCopiedDigest] = useState(false);
  const [bulkOwner, setBulkOwner] = useState('');
  const deferredSearch = useDeferredValue(globalSearch);

  const currentPreset = VERTICAL_PRESETS.find((p) => p.id === rules.presetId) ?? VERTICAL_PRESETS[0];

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
      const dStage = deals[bidKey(b)]?.stage ?? 'New';
      if (stageFilter === 'HIDE_NOBID' && dStage === 'No-Bid') return false;
      if (stageFilter !== 'ALL' && stageFilter !== 'HIDE_NOBID' && dStage !== stageFilter) return false;
      if (q) {
        const hay =
          `${b.bid_reference_no} ${b.procuring_entity} ${b.notice_title} ${b.procurement_category} ${b.matched_keywords} ${b.region}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [bids, slaFilter, regionFilter, systemFilter, minAbc, stageFilter, deals, deferredSearch]);

  const filteredAbc = useMemo(
    () => filteredBids.reduce((sum, b) => sum + b.abc_php, 0),
    [filteredBids]
  );

  const selectedBidsList = useMemo(
    () => filteredBids.filter((b) => checkedKeys.has(bidKey(b))),
    [filteredBids, checkedKeys]
  );

  const allVisibleChecked =
    filteredBids.length > 0 && filteredBids.every((b) => checkedKeys.has(bidKey(b)));

  const toggleAllVisible = () => {
    if (allVisibleChecked) {
      setCheckedKeys(new Set());
    } else {
      setCheckedKeys(new Set(filteredBids.map((b) => bidKey(b))));
    }
  };

  const toggleRowCheck = (k: string) => {
    setCheckedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  const handleCopyDigest = async () => {
    const target = selectedBidsList.length > 0 ? selectedBidsList : filteredBids.slice(0, 10);
    const text = formatStandupDigest(target, deals);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedDigest(true);
      setTimeout(() => setCopiedDigest(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const totalBids = Math.max(metrics.qualified_tenders, 1);
  const critPct = (metrics.sla_breakdown.CRITICAL / totalBids) * 100;
  const highPct = (metrics.sla_breakdown.HIGH / totalBids) * 100;
  const stdPct = (metrics.sla_breakdown.STANDARD / totalBids) * 100;

  return (
    <div>
      {/* SLA Pressure Proportion Strip */}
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
            <div className="stacked-seg" style={{ width: `${critPct}%`, background: 'var(--sla-critical)' }} />
          ) : null}
          {highPct > 0 ? (
            <div className="stacked-seg" style={{ width: `${highPct}%`, background: 'var(--sla-high)' }} />
          ) : null}
          {stdPct > 0 ? (
            <div className="stacked-seg" style={{ width: `${stdPct}%`, background: 'var(--sla-standard)' }} />
          ) : null}
        </div>
      </section>

      {/* Collapsible Live Qualification Rules & SLCC Workbench */}
      {rulesOpen && hasOpenTenders ? (
        <section className="rules-panel" aria-label="Live qualification rules">
          <div className="panel-head" style={{ marginBottom: 12 }}>
            <div>
              <h2 className="panel-title">Live qualification &amp; SLCC rules</h2>
              <p className="panel-sub">
                Retargets all {metrics.unique_open_tenders.toLocaleString()} validated open tenders
                instantly in your browser
              </p>
            </div>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => setRulesOpen(false)}>
              <X size={16} strokeWidth={1.5} />
              Close
            </button>
          </div>

          <div className="rules-grid">
            <div className="field">
              <label htmlFor="live-preset-select">B2B supplier vertical</label>
              <select
                id="live-preset-select"
                className="select"
                value={rules.presetId}
                onChange={(e) => {
                  const p = VERTICAL_PRESETS.find((item) => item.id === e.target.value);
                  if (!p) return;
                  onRulesChange({
                    ...rules,
                    presetId: p.id,
                    minAbcPhp: p.minAbcPhp,
                    maxAbcPhp: p.maxAbcPhp,
                    minBusinessDaysBuffer: p.minBusinessDaysBuffer,
                  });
                }}
              >
                {VERTICAL_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="live-min-abc">Min ABC (PHP)</label>
              <input
                id="live-min-abc"
                type="number"
                className="input mono"
                step={50000}
                min={0}
                value={rules.minAbcPhp}
                onChange={(e) =>
                  onRulesChange({ ...rules, minAbcPhp: Math.max(0, Number(e.target.value) || 0) })
                }
              />
            </div>

            <div className="field">
              <label htmlFor="live-max-abc">Max ABC (PHP)</label>
              <input
                id="live-max-abc"
                type="number"
                className="input mono"
                step={500000}
                min={0}
                value={rules.maxAbcPhp}
                onChange={(e) =>
                  onRulesChange({ ...rules, maxAbcPhp: Math.max(0, Number(e.target.value) || 0) })
                }
              />
            </div>

            <div className="field">
              <label htmlFor="live-buffer-days">Min lead time (biz days)</label>
              <input
                id="live-buffer-days"
                type="number"
                className="input mono"
                min={0}
                max={15}
                value={rules.minBusinessDaysBuffer}
                onChange={(e) =>
                  onRulesChange({
                    ...rules,
                    minBusinessDaysBuffer: Math.max(0, Number(e.target.value) || 0),
                  })
                }
              />
            </div>

            <div className="field">
              <label htmlFor="live-slcc-input">Max SLCC contract (optional)</label>
              <input
                id="live-slcc-input"
                type="number"
                className="input mono"
                placeholder="No ceiling"
                step={500000}
                min={0}
                value={rules.maxSlccPhp ?? ''}
                onChange={(e) => {
                  const val = e.target.value.trim();
                  onRulesChange({
                    ...rules,
                    maxSlccPhp: val === '' ? null : Math.max(0, Number(val) || 0),
                  });
                }}
              />
            </div>
          </div>

          <div className="rules-foot">
            <label className="check-row">
              <input
                id="live-hide-slcc"
                type="checkbox"
                checked={rules.hideExceedsSlcc}
                disabled={!rules.maxSlccPhp}
                onChange={(e) => onRulesChange({ ...rules, hideExceedsSlcc: e.target.checked })}
              />
              Hide Public Bidding tenders exceeding 2&times; SLCC (RA 9184 50% requirement)
            </label>

            <div className="toolbar-group">
              <button type="button" className="btn btn-quiet btn-sm" onClick={onResetRules}>
                <RotateCcw size={16} strokeWidth={1.5} />
                Reset defaults
              </button>
              <button
                id="export-supplier-yaml-btn"
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => downloadSupplierProfileYaml(currentPreset, rules)}
              >
                <FileCode size={16} strokeWidth={1.5} />
                Export supplier_profile.yaml
              </button>
            </div>
          </div>
        </section>
      ) : null}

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
                {tier !== 'ALL' ? <span className={`sla-dot dot-${tier.toLowerCase()}`} /> : null}
                <span>{label}</span>
                <span className="mono" style={{ color: 'var(--ink-muted)' }}>
                  {count}
                </span>
              </button>
            ))}
          </div>

          <div className="toolbar-group">
            {hasOpenTenders ? (
              <button
                id="toggle-rules-btn"
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setRulesOpen((v) => !v)}
              >
                <SlidersHorizontal size={16} strokeWidth={1.5} />
                {rulesOpen ? 'Hide rules' : 'Tune rules & SLCC'}
              </button>
            ) : null}

            <select
              id="pipeline-stage-filter"
              aria-label="Filter by sales stage"
              className="select"
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value as StageFilter)}
            >
              <option value="HIDE_NOBID">Active stages (hide No-Bid)</option>
              <option value="ALL">All stages</option>
              {DEAL_STAGES.map((st) => (
                <option key={st} value={st}>
                  Stage: {st}
                </option>
              ))}
            </select>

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
              className="btn btn-secondary btn-sm"
              disabled={filteredBids.length === 0}
              onClick={() => exportCrmReadyCsv(filteredBids, deals, 'philgeps_crm_pipeline.csv')}
            >
              <Download size={16} strokeWidth={1.5} />
              CRM CSV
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
                  <th style={{ width: 36 }}>
                    <input
                      type="checkbox"
                      aria-label="Select all visible bids"
                      checked={allVisibleChecked}
                      onChange={toggleAllVisible}
                    />
                  </th>
                  <th className="num">Rank</th>
                  <th>Window</th>
                  <th className="num">Score</th>
                  <th>Ref ID</th>
                  <th>Procuring entity</th>
                  <th>Notice &amp; category</th>
                  <th>Stage</th>
                  <th className="num">Budget (PHP)</th>
                </tr>
              </thead>
              <tbody>
                {filteredBids.map((bid) => {
                  const key = bidKey(bid);
                  const deal = deals[key];
                  const stage = deal?.stage ?? 'New';
                  const prog = deal ? checklistProgress(deal.checklist) : null;
                  const isSelected =
                    selectedBid?.bid_reference_no === bid.bid_reference_no &&
                    selectedBid?.source_system === bid.source_system;
                  const isChecked = checkedKeys.has(key);

                  return (
                    <tr
                      key={key}
                      className={`clickable ${isSelected ? 'selected' : ''} ${stage === 'No-Bid' ? 'row-nobid' : ''}`}
                      tabIndex={0}
                      onClick={() => onSelectBid(bid)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectBid(bid);
                        }
                      }}
                    >
                      <td onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select Ref ${bid.bid_reference_no}`}
                          checked={isChecked}
                          onChange={() => toggleRowCheck(key)}
                        />
                      </td>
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
                        {bid.slcc_status && bid.slcc_status !== 'UNCONFIGURED' ? (
                          <span className={`slcc-chip slcc-${bid.slcc_status}`}>
                            {bid.slcc_status === 'ELIGIBLE'
                              ? 'SLCC Eligible'
                              : bid.slcc_status === 'NEEDS_JV'
                                ? 'Needs JV (>2× SLCC)'
                                : 'AMP · SLCC N/A'}
                          </span>
                        ) : null}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <span className={`stage-chip stage-${stage}`}>{stage}</span>
                        <div className="cell-meta">
                          {deal?.owner ? `@${deal.owner}` : 'Unassigned'}
                          {prog && prog.done > 0 ? ` · ${prog.done}/6` : ''}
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
          <button type="button" className="btn btn-quiet btn-sm" onClick={handleCopyDigest}>
            {copiedDigest ? (
              <Check size={16} strokeWidth={1.5} style={{ color: 'var(--sla-standard)' }} />
            ) : (
              <Copy size={16} strokeWidth={1.5} />
            )}
            {copiedDigest ? 'Standup digest copied' : 'Copy top 10 standup digest'}
          </button>
        </div>
      </section>

      {/* Floating Multi-Select Bulk Action Bar */}
      {selectedBidsList.length > 0 ? (
        <div className="bulk-bar" role="region" aria-label="Bulk bid actions">
          <span className="bulk-count">{selectedBidsList.length} selected</span>

          <select
            aria-label="Set stage for selected bids"
            className="select"
            style={{ height: 32 }}
            defaultValue=""
            onChange={(e) => {
              if (!e.target.value) return;
              onBulkUpdateDeals(
                selectedBidsList.map((b) => bidKey(b)),
                { stage: e.target.value as DealStage }
              );
              e.target.value = '';
            }}
          >
            <option value="">Set stage...</option>
            {DEAL_STAGES.map((st) => (
              <option key={st} value={st}>
                Mark {st}
              </option>
            ))}
          </select>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <input
              type="text"
              className="input"
              style={{ height: 32, width: 112 }}
              placeholder="Owner..."
              value={bulkOwner}
              onChange={(e) => setBulkOwner(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!bulkOwner.trim()}
              onClick={() => {
                onBulkUpdateDeals(
                  selectedBidsList.map((b) => bidKey(b)),
                  { owner: bulkOwner.trim() }
                );
                setBulkOwner('');
              }}
            >
              Assign
            </button>
          </div>

          <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopyDigest}>
            <Copy size={16} strokeWidth={1.5} />
            {copiedDigest ? 'Copied' : 'Standup digest'}
          </button>

          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() =>
              exportCrmReadyCsv(selectedBidsList, deals, 'philgeps_selected_crm.csv')
            }
          >
            <Download size={16} strokeWidth={1.5} />
            Export CRM CSV
          </button>

          <button
            type="button"
            className="btn btn-quiet btn-sm"
            onClick={() => setCheckedKeys(new Set())}
          >
            Clear
          </button>
        </div>
      ) : null}
    </div>
  );
}
