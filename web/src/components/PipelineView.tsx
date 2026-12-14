import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  FileCode,
  FileSpreadsheet,
  HelpCircle,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  DealStage,
  DealWorkflowState,
  EligibilityProfile,
  LiveRulesConfig,
  PipelineMetrics,
  QualifiedBid,
  SlaTier,
} from '../types';
import { VERTICAL_PRESETS } from '../lib/presets';
import {
  emptyEligibilityProfile,
  evaluateBidEligibility,
  hasAnyEligibilityConfig,
} from '../lib/eligibility';
import {
  formatClosingTimestamp,
  getUrgencyTone,
  smartCaseProcurementText,
} from '../lib/formatDisplay';
import {
  DEAL_STAGES,
  MAX_WEBHOOK_BATCH_SIZE,
  bidKey,
  checklistProgress,
  downloadSupplierProfileYaml,
  exportCrmReadyCsv,
  exportHubSpotDealsCsv,
  formatGoogleSheetsTsv,
  formatStandupDigest,
  pushBidsToWebhook,
} from '../lib/workflow';

export type SlaFilter = 'ALL' | SlaTier | 'DUE_1D' | 'DUE_2_3D' | 'OVER_3D';
export type StageFilter = 'ALL' | 'HIDE_NOBID' | DealStage;
type PipelineColKey = 'rank' | 'window' | 'score' | 'entity' | 'notice' | 'stage' | 'budget';

const PIPELINE_COL_HELP: Array<{
  key: PipelineColKey;
  label: string;
  num?: boolean;
  help: string;
}> = [
  {
    key: 'rank',
    label: 'Rank',
    num: true,
    help: 'Queue priority order: 1) SLA window (Critical → High → Standard), 2) Lead Score (high to low), 3) Fewer business days remaining, 4) Higher ABC budget.',
  },
  {
    key: 'window',
    label: 'Window',
    help: 'Remaining Philippine business days until Closing Date (excludes weekends & PH holidays). Critical ≤3d, High 4–7d, Standard >7d. Dates ending in * default to 5:00 PM PHT.',
  },
  {
    key: 'score',
    label: 'Score',
    num: true,
    help: '0–100 priority fit score: Budget sweet spot (35 pts) + Category & keyword match (35 pts) + SLA urgency (20 pts) + Priority region & preferred mode (10 pts). Click any row for exact points.',
  },
  {
    key: 'entity',
    label: 'Procuring entity',
    help: 'Issuing Philippine government agency, LGU, GOCC, or state university, its canonicalized region, official Bid Reference Number, and PhilGEPS portal.',
  },
  {
    key: 'notice',
    label: 'Notice & category',
    help: 'Tender title, PhilGEPS category, rolled-up line-item count, plus live SLCC (50% rule) and RA 9184 document-expiry flags.',
  },
  {
    key: 'stage',
    label: 'Stage',
    help: 'Internal Bid/No-Bid sales tracking stage (New → Evaluating → Pursuing → Submitted / No-Bid), owner, RA 9184 readiness count, and webhook status.',
  },
  {
    key: 'budget',
    label: 'Budget (PHP)',
    num: true,
    help: 'Approved Budget for the Contract (ABC) in Philippine Pesos — the statutory bid ceiling under RA 9184.',
  },
];

interface PipelineViewProps {
  bids: QualifiedBid[];
  metrics: PipelineMetrics;
  hasOpenTenders: boolean;
  rules: LiveRulesConfig;
  onRulesChange: (next: LiveRulesConfig) => void;
  onResetRules: () => void;
  eligibility: EligibilityProfile;
  onEligibilityChange: (next: EligibilityProfile) => void;
  webhookUrl: string;
  onWebhookUrlChange: (url: string) => void;
  onMarkBidsWebhookPushed: (keys: string[]) => void;
  slaFilter: SlaFilter;
  onSlaFilterChange: (tier: SlaFilter) => void;
  selectedBid: QualifiedBid | null;
  onSelectBid: (bid: QualifiedBid) => void;
  deals: Record<string, DealWorkflowState>;
  onBulkUpdateDeals: (keys: string[], patch: Partial<DealWorkflowState>) => void;
}

const PHP_FORMAT = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 });

function formatWholePhp(amount: number): string {
  return PHP_FORMAT.format(Math.round(amount));
}

export function PipelineView({
  bids,
  metrics,
  hasOpenTenders,
  rules,
  onRulesChange,
  onResetRules,
  eligibility,
  onEligibilityChange,
  webhookUrl,
  onWebhookUrlChange,
  onMarkBidsWebhookPushed,
  slaFilter,
  onSlaFilterChange,
  selectedBid,
  onSelectBid,
  deals,
  onBulkUpdateDeals,
}: PipelineViewProps) {
  const [regionFilter, setRegionFilter] = useState<string>('ALL');
  const [systemFilter, setSystemFilter] = useState<string>('ALL');
  const [stageFilter, setStageFilter] = useState<StageFilter>('HIDE_NOBID');
  const [minAbc, setMinAbc] = useState<number>(0);
  const [onlyBidReady, setOnlyBidReady] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [rulesOpen, setRulesOpen] = useState<boolean>(false);
  const [exportMenuOpen, setExportMenuOpen] = useState<boolean>(false);
  const [sheetsCopied, setSheetsCopied] = useState<boolean>(false);
  const [webhookOpen, setWebhookOpen] = useState<boolean>(false);
  const [webhookDraftUrl, setWebhookDraftUrl] = useState<string | null>(null);
  const [includeAlreadyPushed, setIncludeAlreadyPushed] = useState<boolean>(false);
  const [webhookBusy, setWebhookBusy] = useState<boolean>(false);
  const [webhookFeedback, setWebhookFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [checkedKeys, setCheckedKeys] = useState<Set<string>>(new Set());
  const [copiedDigest, setCopiedDigest] = useState(false);
  const [bulkOwner, setBulkOwner] = useState('');
  const [activeColHelp, setActiveColHelp] = useState<PipelineColKey | null>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const deferredSearch = useDeferredValue(searchQuery);
  const effectiveWebhookUrl = webhookDraftUrl ?? webhookUrl;

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [exportMenuOpen]);

  const currentPreset = VERTICAL_PRESETS.find((p) => p.id === rules.presetId) ?? VERTICAL_PRESETS[0];
  const hasEligConfig = hasAnyEligibilityConfig(eligibility, rules.maxSlccPhp);

  const assessmentByKey = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateBidEligibility>>();
    for (const b of bids) {
      map.set(bidKey(b), evaluateBidEligibility(b, eligibility, rules.maxSlccPhp));
    }
    return map;
  }, [bids, eligibility, rules.maxSlccPhp]);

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
    const tokens = deferredSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return bids.filter((b) => {
      if (slaFilter === 'DUE_1D' && b.business_days_remaining > 1) return false;
      if (slaFilter === 'DUE_2_3D' && (b.business_days_remaining < 2 || b.business_days_remaining > 3)) {
        return false;
      }
      if (slaFilter === 'OVER_3D' && b.business_days_remaining <= 3) return false;
      if (
        (slaFilter === 'CRITICAL' || slaFilter === 'HIGH' || slaFilter === 'STANDARD') &&
        b.sla_tier !== slaFilter
      ) {
        return false;
      }
      if (regionFilter !== 'ALL' && b.region !== regionFilter) return false;
      if (systemFilter !== 'ALL' && b.source_system !== systemFilter) return false;
      if (minAbc > 0 && b.abc_php < minAbc) return false;
      const key = bidKey(b);
      if (onlyBidReady && assessmentByKey.get(key)?.isBidReady === false) return false;
      const dStage = deals[key]?.stage ?? 'New';
      if (stageFilter === 'HIDE_NOBID' && dStage === 'No-Bid') return false;
      if (stageFilter !== 'ALL' && stageFilter !== 'HIDE_NOBID' && dStage !== stageFilter) return false;
      if (tokens.length > 0) {
        const owner = deals[key]?.owner ?? '';
        const hay =
          `${b.bid_reference_no} ${b.solicitation_no} ${b.procuring_entity} ${b.notice_title} ${b.procurement_category} ${b.procurement_mode} ${b.matched_keywords} ${b.region} ${b.area_of_delivery} ${b.source_system} ${owner}`.toLowerCase();
        if (!tokens.every((tok) => hay.includes(tok))) return false;
      }
      return true;
    });
  }, [bids, slaFilter, regionFilter, systemFilter, minAbc, onlyBidReady, assessmentByKey, stageFilter, deals, deferredSearch]);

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

  const handleCopySheetsTsv = async (targetBids: QualifiedBid[]) => {
    const tsv = formatGoogleSheetsTsv(targetBids, deals, eligibility, rules.maxSlccPhp, true);
    try {
      await navigator.clipboard.writeText(tsv);
      setSheetsCopied(true);
      setExportMenuOpen(false);
      setTimeout(() => setSheetsCopied(false), 2200);
    } catch {
      // Ignore clipboard failure
    }
  };

  const webhookPool = selectedBidsList.length > 0 ? selectedBidsList : filteredBids;
  const alreadyPushedInPool = useMemo(
    () => webhookPool.filter((b) => Boolean(deals[bidKey(b)]?.lastWebhookPushedAt)).length,
    [webhookPool, deals]
  );
  const webhookTargetBatch = useMemo(() => {
    const eligible = includeAlreadyPushed
      ? webhookPool
      : webhookPool.filter((b) => !deals[bidKey(b)]?.lastWebhookPushedAt);
    return eligible.slice(0, MAX_WEBHOOK_BATCH_SIZE);
  }, [webhookPool, deals, includeAlreadyPushed]);

  const handleWebhookSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = effectiveWebhookUrl.trim();
    if (webhookTargetBatch.length === 0) {
      setWebhookFeedback({
        kind: 'err',
        text:
          alreadyPushedInPool > 0
            ? 'All matching bids have already been pushed. Check "Include already-pushed bids" to re-send.'
            : 'No matching tenders in the current queue to dispatch.',
      });
      return;
    }
    setWebhookBusy(true);
    setWebhookFeedback(null);
    onWebhookUrlChange(cleaned);
    setWebhookDraftUrl(null);
    const res = await pushBidsToWebhook(
      cleaned,
      webhookTargetBatch,
      deals,
      eligibility,
      rules.maxSlccPhp
    );
    setWebhookBusy(false);
    if (res.ok) {
      onMarkBidsWebhookPushed(res.deliveredKeys);
      setWebhookFeedback({
        kind: 'ok',
        text: `Delivered ${res.deliveredKeys.length} bid${res.deliveredKeys.length === 1 ? '' : 's'} (HTTP ${res.status}).`,
      });
    } else {
      setWebhookFeedback({ kind: 'err', text: res.error });
    }
  };

  return (
    <div>
      {/* Collapsible Eligibility Vault, Live Qualification Rules & SLCC Workbench */}
      {rulesOpen ? (
        <section className="rules-panel" aria-label="Company eligibility and qualification rules">
          <div className="panel-head" style={{ marginBottom: 12 }}>
            <div>
              <h2 className="panel-title">Company eligibility &amp; qualification rules</h2>
              <p className="panel-sub">
                {hasOpenTenders
                  ? `Retargets all ${metrics.unique_open_tenders.toLocaleString('en-PH')} validated open tenders and checks RA 9184 document validity`
                  : 'Checks RA 9184 document expiry against each tender closing deadline'}
              </p>
            </div>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => setRulesOpen(false)}>
              <X size={16} strokeWidth={1.5} />
              Close
            </button>
          </div>

          {hasOpenTenders ? (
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
                  inputMode="numeric"
                  autoComplete="off"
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
                  inputMode="numeric"
                  autoComplete="off"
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
                  inputMode="numeric"
                  autoComplete="off"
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
                  inputMode="numeric"
                  autoComplete="off"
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
          ) : null}

          <div className="eligibility-box">
            <div className="eligibility-box-head">
              <div>
                <div className="eligibility-box-title">
                  <ShieldAlert size={15} strokeWidth={1.6} />
                  <span>Company eligibility &amp; document expiry vault (RA 9184)</span>
                </div>
                <p className="panel-sub" style={{ marginTop: 2 }}>
                  Tenders closing past an expiry date remain visible with risk badges; SLCC 50%
                  checks apply to Competitive / Public Bidding only.
                </p>
              </div>
              {hasEligConfig ? (
                <button
                  id="clear-eligibility-btn"
                  type="button"
                  className="btn btn-quiet btn-sm"
                  onClick={() => onEligibilityChange(emptyEligibilityProfile())}
                >
                  Clear dates
                </button>
              ) : null}
            </div>

            <div className="eligibility-grid">
              <div className="field">
                <label htmlFor="elig-platinum-expiry">PhilGEPS Platinum expiry</label>
                <input
                  id="elig-platinum-expiry"
                  type="date"
                  className="input mono"
                  value={eligibility.platinumExpiry}
                  onChange={(e) =>
                    onEligibilityChange({ ...eligibility, platinumExpiry: e.target.value })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="elig-mayors-expiry">Mayor&apos;s / Business Permit</label>
                <input
                  id="elig-mayors-expiry"
                  type="date"
                  className="input mono"
                  value={eligibility.mayorsPermitExpiry}
                  onChange={(e) =>
                    onEligibilityChange({ ...eligibility, mayorsPermitExpiry: e.target.value })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="elig-tax-expiry">BIR Tax Clearance (EO 398)</label>
                <input
                  id="elig-tax-expiry"
                  type="date"
                  className="input mono"
                  value={eligibility.taxClearanceExpiry}
                  onChange={(e) =>
                    onEligibilityChange({ ...eligibility, taxClearanceExpiry: e.target.value })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="elig-nfcc-expiry">Audited FS / NFCC expiry</label>
                <input
                  id="elig-nfcc-expiry"
                  type="date"
                  className="input mono"
                  value={eligibility.nfccExpiry}
                  onChange={(e) =>
                    onEligibilityChange({ ...eligibility, nfccExpiry: e.target.value })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="elig-pcab-expiry">PCAB License (Civil Works)</label>
                <input
                  id="elig-pcab-expiry"
                  type="date"
                  className="input mono"
                  value={eligibility.pcabLicenseExpiry ?? ''}
                  onChange={(e) =>
                    onEligibilityChange({ ...eligibility, pcabLicenseExpiry: e.target.value })
                  }
                />
              </div>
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
          <div className="toolbar-row-primary">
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
              {slaFilter === 'DUE_1D' || slaFilter === 'DUE_2_3D' || slaFilter === 'OVER_3D' ? (
                <button
                  type="button"
                  className="seg-btn active"
                  onClick={() => onSlaFilterChange('ALL')}
                  title="Clear deadline sub-filter"
                >
                  <span>
                    {slaFilter === 'DUE_1D'
                      ? 'Due ≤ 1d'
                      : slaFilter === 'DUE_2_3D'
                        ? '2–3d'
                        : '> 3d'}
                  </span>
                  <X size={12} strokeWidth={1.8} />
                </button>
              ) : null}
            </div>

            <div className="toolbar-primary-right">
              <div className="table-search-box">
                <Search size={14} strokeWidth={1.6} className="table-search-icon" />
                <input
                  id="pipeline-search-input"
                  type="text"
                  className="table-search-input"
                  placeholder="Search ref ID, agency, keyword…"
                  aria-label="Search pipeline bids"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery ? (
                  <button
                    id="pipeline-search-clear"
                    type="button"
                    className="table-search-clear"
                    aria-label="Clear pipeline search"
                    onClick={() => setSearchQuery('')}
                  >
                    <X size={13} strokeWidth={1.6} />
                  </button>
                ) : (
                  <kbd className="table-search-keycap" aria-hidden="true">
                    /
                  </kbd>
                )}
              </div>

              <div className="export-dropdown-wrap" ref={exportMenuRef}>
                <button
                  id="export-sync-menu-btn"
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-expanded={exportMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => setExportMenuOpen((v) => !v)}
                >
                  <Download size={16} strokeWidth={1.5} />
                  <span>{sheetsCopied ? 'Sheets TSV copied' : 'Sync & Export'}</span>
                  <ChevronDown size={14} strokeWidth={1.5} />
                </button>

                {exportMenuOpen ? (
                  <div id="export-sync-menu" className="export-dropdown" role="menu">
                    <button
                      id="export-filtered-csv"
                      type="button"
                      role="menuitem"
                      className="export-dropdown-item"
                      disabled={filteredBids.length === 0}
                      onClick={() => {
                        exportCrmReadyCsv(filteredBids, deals, 'philgeps_crm_pipeline.csv');
                        setExportMenuOpen(false);
                      }}
                    >
                      <Download size={15} strokeWidth={1.5} />
                      <span>CRM CSV ({filteredBids.length})</span>
                    </button>
                    <button
                      id="export-hubspot-csv"
                      type="button"
                      role="menuitem"
                      className="export-dropdown-item"
                      disabled={filteredBids.length === 0}
                      onClick={() => {
                        exportHubSpotDealsCsv(
                          filteredBids,
                          deals,
                          eligibility,
                          rules.maxSlccPhp,
                          'philgeps_hubspot_deals.csv'
                        );
                        setExportMenuOpen(false);
                      }}
                    >
                      <FileSpreadsheet size={15} strokeWidth={1.5} />
                      <span>HubSpot / Pipedrive CSV</span>
                    </button>
                    <button
                      id="copy-sheets-tsv-btn"
                      type="button"
                      role="menuitem"
                      className="export-dropdown-item"
                      disabled={filteredBids.length === 0}
                      onClick={() => handleCopySheetsTsv(filteredBids)}
                    >
                      {sheetsCopied ? (
                        <Check size={15} strokeWidth={1.5} style={{ color: 'var(--sla-standard)' }} />
                      ) : (
                        <Copy size={15} strokeWidth={1.5} />
                      )}
                      <span>Copy for Google Sheets</span>
                    </button>
                    <div className="sidebar-dropdown-divider" />
                    <button
                      id="open-webhook-panel-btn"
                      type="button"
                      role="menuitem"
                      className="export-dropdown-item"
                      onClick={() => {
                        setWebhookOpen(true);
                        setExportMenuOpen(false);
                      }}
                    >
                      <Send size={15} strokeWidth={1.5} />
                      <span>Push to Webhook…</span>
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          <div className="toolbar-row-filters">
            <button
              id="toggle-rules-btn"
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setRulesOpen((v) => !v)}
            >
              <SlidersHorizontal size={15} strokeWidth={1.5} />
              {rulesOpen ? 'Hide rules' : 'Eligibility & rules'}
            </button>

            <button
              id="filter-bid-ready-btn"
              type="button"
              aria-pressed={onlyBidReady}
              className={`btn btn-sm ${onlyBidReady ? 'btn-primary' : 'btn-secondary'}`}
              title="Filter out tenders blocked by expired eligibility documents or 2× SLCC ceiling"
              onClick={() => setOnlyBidReady((v) => !v)}
            >
              <ShieldCheck size={15} strokeWidth={1.5} />
              Only bid-ready
            </button>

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
          </div>
        </div>

        {webhookOpen ? (
          <form
            id="webhook-dispatch-panel"
            className="webhook-panel"
            onSubmit={handleWebhookSubmit}
          >
            <div className="webhook-panel-head">
              <div>
                <div className="webhook-panel-title">Webhook push (Slack, Make, Zapier, Teams)</div>
                <p className="panel-sub" style={{ marginTop: 2 }}>
                  Same-origin HTTPS relay (allowlisted RevOps hosts, SSRF-blocked, max{' '}
                  {MAX_WEBHOOK_BATCH_SIZE} bids/push).{' '}
                  {selectedBidsList.length > 0
                    ? `${webhookTargetBatch.length} of ${selectedBidsList.length} selected bid(s) queued.`
                    : `${webhookTargetBatch.length} new visible bid(s) queued (cap ${MAX_WEBHOOK_BATCH_SIZE}).`}
                  {alreadyPushedInPool > 0 && !includeAlreadyPushed
                    ? ` Skipping ${alreadyPushedInPool} already pushed.`
                    : ''}
                </p>
              </div>
              <button
                id="close-webhook-panel-btn"
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() => setWebhookOpen(false)}
                aria-label="Close webhook panel"
              >
                <X size={15} strokeWidth={1.5} />
              </button>
            </div>
            <div className="webhook-panel-row">
              <input
                id="webhook-url-input"
                type="url"
                name="webhook-url"
                autoComplete="off"
                spellCheck={false}
                inputMode="url"
                className="input"
                placeholder="https://hooks.slack.com/services/… or Make/Zapier HTTPS endpoint"
                value={effectiveWebhookUrl}
                onChange={(e) => setWebhookDraftUrl(e.target.value)}
              />
              <button
                id="webhook-send-btn"
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={webhookBusy || webhookTargetBatch.length === 0}
              >
                <Send size={15} strokeWidth={1.5} />
                <span>
                  {webhookBusy
                    ? 'Sending…'
                    : `Push ${webhookTargetBatch.length} bid${webhookTargetBatch.length === 1 ? '' : 's'}`}
                </span>
              </button>
            </div>
            {alreadyPushedInPool > 0 ? (
              <label className="check-row" style={{ fontSize: 12 }}>
                <input
                  id="webhook-include-pushed"
                  type="checkbox"
                  checked={includeAlreadyPushed}
                  onChange={(e) => setIncludeAlreadyPushed(e.target.checked)}
                />
                Include {alreadyPushedInPool} already-pushed bid{alreadyPushedInPool === 1 ? '' : 's'}
              </label>
            ) : null}
            {webhookFeedback ? (
              <div
                id="webhook-status-msg"
                role="status"
                className={`webhook-status ${webhookFeedback.kind === 'ok' ? 'ok' : 'err'}`}
              >
                {webhookFeedback.text}
              </div>
            ) : null}
          </form>
        ) : null}

        {activeColHelp ? (
          <div id="pipeline-column-guide" className="column-guide-bar" role="note">
            <span>
              <strong>
                {PIPELINE_COL_HELP.find((c) => c.key === activeColHelp)?.label}:
              </strong>{' '}
              {PIPELINE_COL_HELP.find((c) => c.key === activeColHelp)?.help}
            </span>
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              aria-label="Close column explanation"
              onClick={() => setActiveColHelp(null)}
            >
              <X size={14} strokeWidth={1.5} />
            </button>
          </div>
        ) : null}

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
                  {PIPELINE_COL_HELP.map((col) => {
                    const isActive = activeColHelp === col.key;
                    return (
                      <th key={col.key} className={col.num ? 'num' : undefined}>
                        <button
                          id={`col-help-${col.key}`}
                          type="button"
                          className={`th-help-btn ${isActive ? 'active' : ''}`}
                          title={col.help}
                          aria-expanded={isActive}
                          aria-label={`${col.label}: ${col.help}`}
                          onClick={() =>
                            setActiveColHelp((prev) => (prev === col.key ? null : col.key))
                          }
                        >
                          <span>{col.label}</span>
                          <HelpCircle size={12} strokeWidth={1.7} />
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {filteredBids.map((bid) => {
                  const key = bidKey(bid);
                  const deal = deals[key];
                  const stage = deal?.stage ?? 'New';
                  const prog = deal ? checklistProgress(deal.checklist) : null;
                  const assessment = assessmentByKey.get(key);
                  const slccStatus = assessment?.slccStatus ?? bid.slcc_status;
                  const showSlccBadge =
                    slccStatus &&
                    slccStatus !== 'UNCONFIGURED' &&
                    (slccStatus !== 'EXEMPT_AMP' ||
                      (rules.maxSlccPhp !== null && rules.maxSlccPhp > 0) ||
                      bid.slcc_status === 'EXEMPT_AMP');
                  const isSelected =
                    selectedBid?.bid_reference_no === bid.bid_reference_no &&
                    selectedBid?.source_system === bid.source_system;
                  const isChecked = checkedKeys.has(key);

                  const tone = getUrgencyTone(bid.business_days_remaining);
                  const badgeTier =
                    tone === 'imminent'
                      ? 'CRITICAL'
                      : tone === 'soon' || bid.sla_tier === 'HIGH'
                        ? 'HIGH'
                        : 'STANDARD';
                  const closing = formatClosingTimestamp(bid.closing_datetime_pht);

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
                      <td
                        className="num"
                        title={`Queue priority #${bid.rank} (${bid.sla_tier} · ${bid.lead_score}/100 · ${bid.business_days_remaining}d left)`}
                      >
                        {bid.rank}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <span className={`countdown-chip countdown-${badgeTier}`}>
                          <span className={`sla-dot dot-${badgeTier.toLowerCase()}`} />
                          {bid.business_days_remaining}d
                        </span>
                        <div className="cell-meta mono" style={{ whiteSpace: 'nowrap' }}>
                          {closing.short}
                        </div>
                      </td>
                      <td
                        className="num"
                        title={`Priority fit: ${bid.score_breakdown} — click row for full breakdown`}
                      >
                        <div className="cell-main">{bid.lead_score}</div>
                        <div className="cell-meta">of 100</div>
                      </td>
                      <td className="agency-col">
                        <div className="cell-main agency-truncate" title={bid.procuring_entity}>
                          {smartCaseProcurementText(bid.procuring_entity)}
                        </div>
                        <div className="cell-meta entity-subline">
                          <span className="ref-code" translate="no">#{bid.bid_reference_no}</span>
                          <span aria-hidden="true">&middot;</span>
                          <span>{bid.source_system}</span>
                          <span aria-hidden="true">&middot;</span>
                          <span>{bid.region}</span>
                        </div>
                      </td>
                      <td>
                        <div className="title-clamp cell-main" title={bid.notice_title}>
                          {smartCaseProcurementText(bid.notice_title)}
                        </div>
                        <div className="cell-meta">
                          {bid.procurement_category} &middot; {bid.line_item_count} item
                          {bid.line_item_count === 1 ? '' : 's'}
                        </div>
                        {(showSlccBadge ||
                          (assessment &&
                            (assessment.docBlockers.length > 0 ||
                              assessment.docWarningsSoon.length > 0))) ? (
                          <div className="chip-row">
                            {showSlccBadge ? (
                              <span className={`slcc-chip slcc-${slccStatus}`}>
                                {slccStatus === 'ELIGIBLE'
                                  ? 'SLCC Eligible'
                                  : slccStatus === 'NEEDS_JV'
                                    ? 'Needs JV (>2× SLCC)'
                                    : 'AMP · SLCC exempt'}
                              </span>
                            ) : null}
                            {assessment && assessment.docBlockers.length > 0 ? (
                              <span
                                className="slcc-chip elig-chip-blocked"
                                title={assessment.docBlockers
                                  .map((d) => `${d.label} expires ${d.expiryDate} (before ${d.closingDate})`)
                                  .join('; ')}
                              >
                                {assessment.docBlockers.length === 1
                                  ? `${assessment.docBlockers[0].label} expires before close`
                                  : `${assessment.docBlockers.length} docs expire before close`}
                              </span>
                            ) : assessment && assessment.docWarningsSoon.length > 0 ? (
                              <span
                                className="slcc-chip elig-chip-warn"
                                title={assessment.docWarningsSoon
                                  .map((d) => `${d.label} expires ${d.expiryDate} (${d.daysUntilExpiryFromClose}d after close)`)
                                  .join('; ')}
                              >
                                {assessment.docWarningsSoon[0].label} expires soon
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <span className={`stage-chip stage-${stage}`}>{stage}</span>
                          {deal?.lastWebhookPushedAt ? (
                            <span
                              className="slcc-chip pushed-chip"
                              style={{ marginTop: 0 }}
                              title={`Dispatched to webhook on ${deal.lastWebhookPushedAt}`}
                            >
                              Pushed
                            </span>
                          ) : null}
                        </div>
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
            <option value="">Set stage…</option>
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
              placeholder="Owner…" autoComplete="off" spellCheck={false}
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
