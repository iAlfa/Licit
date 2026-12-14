import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  ChevronUp,
  Download,
  FileSpreadsheet,
  ListFilter,
  Menu,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Upload,
  X,
} from 'lucide-react';
import type {
  DealWorkflowState,
  EligibilityProfile,
  LiveRulesConfig,
  QualifiedBid,
  TriageBundle,
  WorkspaceStore,
} from './types';
import { VERTICAL_PRESETS } from './lib/presets';
import { emptyEligibilityProfile } from './lib/eligibility';
import { reTriageBundle, triggerCsvDownload } from './lib/philgepsEngine';
import {
  MAX_BACKUP_JSON_BYTES,
  parseWorkspaceBackupJson,
} from './lib/security';
import {
  WORKSPACE_STORAGE_KEY,
  bidKey,
  defaultDealState,
  downloadWorkspaceBackup,
  loadWorkspaceStore,
  saveWorkspaceStore,
} from './lib/workflow';
import { PipelineView, type SlaFilter } from './components/PipelineView';
import { ExceptionsView } from './components/ExceptionsView';
import { OverviewView } from './components/AnalyticsAndUploadView';
import { UploadModal } from './components/UploadModal';
import { BidDrawer } from './components/BidDrawer';

type ActiveView = 'overview' | 'pipeline' | 'exceptions';

const VIEW_LABELS: Record<ActiveView, string> = {
  overview: 'Overview',
  pipeline: 'Bid queue',
  exceptions: 'Filtered out',
};

const DEFAULT_RULES: LiveRulesConfig = {
  presetId: 'ict',
  minAbcPhp: VERTICAL_PRESETS[0].minAbcPhp,
  maxAbcPhp: VERTICAL_PRESETS[0].maxAbcPhp,
  minBusinessDaysBuffer: VERTICAL_PRESETS[0].minBusinessDaysBuffer,
  maxSlccPhp: null,
  hideExceedsSlcc: false,
};

function isDefaultRules(rules: LiveRulesConfig): boolean {
  return (
    rules.presetId === DEFAULT_RULES.presetId &&
    rules.minAbcPhp === DEFAULT_RULES.minAbcPhp &&
    rules.maxAbcPhp === DEFAULT_RULES.maxAbcPhp &&
    rules.minBusinessDaysBuffer === DEFAULT_RULES.minBusinessDaysBuffer &&
    rules.maxSlccPhp === null &&
    rules.hideExceedsSlcc === false
  );
}

const PHP_FORMAT = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  maximumFractionDigits: 0,
});

function formatWholePhp(amount: number): string {
  return PHP_FORMAT.format(Math.round(amount));
}

export default function App() {
  const [demoBundle, setDemoBundle] = useState<TriageBundle | null>(null);
  const [sourceBundle, setSourceBundle] = useState<TriageBundle | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<ActiveView>('overview');
  const [slaFilter, setSlaFilter] = useState<SlaFilter>('ALL');
  const [selectedBid, setSelectedBid] = useState<QualifiedBid | null>(null);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [storageWarning, setStorageWarning] = useState<boolean>(false);

  const [rules, setRules] = useState<LiveRulesConfig>(DEFAULT_RULES);
  const [workspace, setWorkspace] = useState<WorkspaceStore>(() => loadWorkspaceStore());
  const workspaceRef = useRef<WorkspaceStore>(workspace);

  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const toolsMenuRef = useRef<HTMLDivElement | null>(null);

  const commitWorkspace = (updater: (prev: WorkspaceStore) => WorkspaceStore) => {
    const next = updater(workspaceRef.current);
    workspaceRef.current = next;
    setWorkspace(next);
    const saved = saveWorkspaceStore(next);
    setStorageWarning(!saved);
  };

  useEffect(() => {
    workspaceRef.current = workspace;
  }, [workspace]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== WORKSPACE_STORAGE_KEY || !e.newValue) return;
      const parsed = parseWorkspaceBackupJson(e.newValue);
      if (parsed.ok) {
        workspaceRef.current = parsed.store;
        setWorkspace(parsed.store);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    if (!toolsMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setToolsMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setToolsMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [toolsMenuOpen]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  useEffect(() => {
    let cancelled = false;
    fetch('/data/demo_bundle.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<TriageBundle>;
      })
      .then((data) => {
        if (cancelled) return;
        setDemoBundle(data);
        setSourceBundle(data);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load verified pipeline data');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (uploadModalOpen || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === '/') {
        e.preventDefault();
        if (activeView === 'exceptions') {
          document.getElementById('exceptions-search-input')?.focus();
        } else {
          if (activeView !== 'pipeline') setActiveView('pipeline');
          setTimeout(() => document.getElementById('pipeline-search-input')?.focus(), 0);
        }
      } else if (e.key === '[') {
        e.preventDefault();
        commitWorkspace((prev) => ({ ...prev, sidebarCollapsed: !prev.sidebarCollapsed }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeView, uploadModalOpen]);

  const activeBundle = useMemo(() => {
    if (!sourceBundle) return null;
    if (!sourceBundle.is_custom_upload && isDefaultRules(rules)) {
      return sourceBundle;
    }
    return reTriageBundle(sourceBundle, rules);
  }, [sourceBundle, rules]);

  if (loadError) {
    return (
      <div className="app-shell">
        <main className="workspace-canvas content-wrap">
          <div className="error-box">Could not load pipeline dataset: {loadError}</div>
        </main>
      </div>
    );
  }

  if (!activeBundle) {
    return (
      <div className="app-shell">
        <main className="workspace-canvas content-wrap">
          <div className="empty-state">Loading PhilGEPS Q3 2026 procurement data…</div>
        </main>
      </div>
    );
  }

  const { metrics } = activeBundle;

  const handleUpdateDeal = (key: string, patch: Partial<DealWorkflowState>) => {
    commitWorkspace((prev) => {
      const current = prev.deals[key] ?? defaultDealState();
      return {
        ...prev,
        deals: {
          ...prev.deals,
          [key]: {
            ...current,
            ...patch,
            updatedAt: new Date().toISOString(),
          },
        },
      };
    });
  };

  const handleBulkUpdateDeals = (keys: string[], patch: Partial<DealWorkflowState>) => {
    commitWorkspace((prev) => {
      const nextDeals = { ...prev.deals };
      const now = new Date().toISOString();
      for (const k of keys) {
        const current = nextDeals[k] ?? defaultDealState();
        nextDeals[k] = { ...current, ...patch, updatedAt: now };
      }
      return { ...prev, deals: nextDeals };
    });
  };

  const handleMarkBidsWebhookPushed = (keys: string[]) => {
    if (!keys.length) return;
    commitWorkspace((prev) => {
      const nextDeals = { ...prev.deals };
      const now = new Date().toISOString();
      for (const k of keys) {
        const current = nextDeals[k] ?? defaultDealState();
        nextDeals[k] = { ...current, lastWebhookPushedAt: now };
      }
      return { ...prev, deals: nextDeals };
    });
  };

  const handleEligibilityChange = (nextEligibility: EligibilityProfile) => {
    commitWorkspace((prev) => ({
      ...prev,
      eligibility: nextEligibility,
    }));
  };

  const handleWebhookUrlChange = (nextUrl: string) => {
    commitWorkspace((prev) => ({
      ...prev,
      webhookUrl: nextUrl,
    }));
  };

  const handleRestoreBackup = async (file: File | undefined) => {
    if (!file) return;
    setBackupError(null);
    if (file.size > MAX_BACKUP_JSON_BYTES) {
      setBackupError('Backup file exceeds the 5 MB limit.');
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseWorkspaceBackupJson(text);
      if (!parsed.ok) {
        setBackupError(parsed.error);
        return;
      }
      commitWorkspace((prev) => ({
        ...parsed.store,
        sidebarCollapsed: prev.sidebarCollapsed,
      }));
    } catch {
      setBackupError('Could not read selected backup file.');
    }
  };

  const handleToggleSidebarCollapsed = () => {
    setToolsMenuOpen(false);
    commitWorkspace((prev) => ({ ...prev, sidebarCollapsed: !prev.sidebarCollapsed }));
  };

  const handleCustomBundle = (nextBundle: TriageBundle, nextRules: LiveRulesConfig) => {
    setSourceBundle(nextBundle);
    setRules(nextRules);
    setSelectedBid(null);
    setSlaFilter('ALL');
    setActiveView('overview');
  };

  const handleResetDemo = () => {
    if (!demoBundle) return;
    if (
      sourceBundle !== demoBundle &&
      !window.confirm('Discard your uploaded data and return to the demo dataset? This cannot be undone.')
    ) {
      return;
    }
    setSourceBundle(demoBundle);
    setRules(DEFAULT_RULES);
    setSelectedBid(null);
    setSlaFilter('ALL');
  };

  const jumpToPipeline = (tier: SlaFilter = 'ALL') => {
    setSlaFilter(tier);
    setActiveView('pipeline');
    setMobileMenuOpen(false);
  };

  const navigate = (view: ActiveView) => {
    setActiveView(view);
    setMobileMenuOpen(false);
  };

  const handleChangeVertical = (presetId: string) => {
    const preset = VERTICAL_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setRules((prev) => ({
      ...prev,
      presetId: preset.id,
      minAbcPhp: preset.minAbcPhp,
      maxAbcPhp: preset.maxAbcPhp,
      minBusinessDaysBuffer: preset.minBusinessDaysBuffer,
    }));
    setSlaFilter('ALL');
    setSelectedBid(null);
  };

  const activeDealState = selectedBid ? workspace.deals[bidKey(selectedBid)] ?? null : null;
  const isCollapsed = Boolean(workspace.sidebarCollapsed);

  return (
    <div className={`app-shell ${isCollapsed ? 'sidebar-collapsed' : ''}`}>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>

      <div
        className={`sidebar-backdrop ${mobileMenuOpen ? 'visible' : ''}`}
        aria-hidden="true"
        onClick={() => setMobileMenuOpen(false)}
      />

      <aside className={`sidebar ${mobileMenuOpen ? 'mobile-open' : ''}`} aria-label="Workspace navigation">
        <div className="sidebar-brand">
          <button
            id="brand-home-btn"
            type="button"
            className="sidebar-brand-btn"
            title="Licit — Overview"
            onClick={() => navigate('overview')}
          >
            <span className="brand-glyph" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 64 64" fill="none">
                <path d="M4 12L14 22V50H42L52 60H4V12Z" fill="#584D3D" />
                <path d="M18 4L28 14V36H50L60 46H18V4Z" fill="#EB5E28" />
              </svg>
            </span>
            <span className="brand-name">licit</span>
          </button>

          <button
            id="desktop-sidebar-toggle"
            type="button"
            className="sidebar-icon-btn sidebar-collapse-btn"
            aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={isCollapsed ? 'Expand sidebar ([)' : 'Collapse sidebar ([)'}
            onClick={handleToggleSidebarCollapsed}
          >
            {isCollapsed ? (
              <PanelLeftOpen size={16} strokeWidth={1.5} />
            ) : (
              <PanelLeftClose size={16} strokeWidth={1.5} />
            )}
          </button>

          <button
            id="mobile-sidebar-close-btn"
            type="button"
            className="sidebar-icon-btn mobile-close-btn"
            aria-label="Close navigation menu"
            onClick={() => setMobileMenuOpen(false)}
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <nav className="nav-stack" aria-label="Primary sections">
          <button
            id="tab-overview"
            type="button"
            title="Overview"
            className={`nav-row ${activeView === 'overview' ? 'active' : ''}`}
            onClick={() => navigate('overview')}
          >
            <span className="nav-row-icon">
              <BarChart3 size={16} strokeWidth={1.6} />
            </span>
            <span className="nav-row-label">Overview</span>
          </button>

          <button
            id="tab-pipeline"
            type="button"
            title={`Bid queue (${metrics.qualified_tenders})`}
            className={`nav-row ${activeView === 'pipeline' ? 'active' : ''}`}
            onClick={() => navigate('pipeline')}
          >
            <span className="nav-row-icon">
              <ListFilter size={16} strokeWidth={1.6} />
            </span>
            <span className="nav-row-label">Bid queue</span>
            <span className="nav-row-count tabular-nums">{metrics.qualified_tenders}</span>
          </button>

          <button
            id="tab-exceptions"
            type="button"
            title={`Filtered out (${metrics.quarantined_rows.toLocaleString('en-PH')} closed or invalid rows)`}
            className={`nav-row ${activeView === 'exceptions' ? 'active' : ''}`}
            onClick={() => navigate('exceptions')}
          >
            <span className="nav-row-icon">
              <AlertTriangle size={16} strokeWidth={1.6} />
            </span>
            <span className="nav-row-label">Filtered out</span>
            <span className="nav-row-count tabular-nums">
              {metrics.quarantined_rows.toLocaleString('en-PH')}
            </span>
          </button>
        </nav>

        <div className="sidebar-foot">
          {/* Bottom-left Acid-Lime CTA Card */}
          <div className="sidebar-cta-card">
            <div className="sidebar-cta-title">Upload Your CSV</div>
            <p className="sidebar-cta-copy">
              Client-side RA 9184 tender triage &middot; PhilGEPS 1.5 &amp; mPhilGEPS
            </p>
            <button
              id="open-upload-modal-btn"
              type="button"
              className="sidebar-cta-btn"
              onClick={() => {
                setMobileMenuOpen(false);
                setUploadModalOpen(true);
              }}
            >
              <Upload size={14} strokeWidth={1.8} />
              <span>Upload CSV</span>
            </button>
          </div>

          <button
            id="open-upload-modal-collapsed-btn"
            type="button"
            className="sidebar-cta-icon-only"
            title="Upload Your CSV"
            aria-label="Upload Your CSV"
            onClick={() => setUploadModalOpen(true)}
          >
            <Upload size={16} strokeWidth={1.8} />
          </button>

          <div className="sidebar-menu-wrap" ref={toolsMenuRef}>
            <input
              ref={restoreInputRef}
              type="file"
              accept=".json,application/json"
              style={{ display: 'none' }}
              onChange={(e) => {
                handleRestoreBackup(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            <button
              id="workspace-tools-btn"
              type="button"
              className="sidebar-menu-trigger"
              aria-haspopup="menu"
              aria-expanded={toolsMenuOpen}
              onClick={() => setToolsMenuOpen((v) => !v)}
            >
              <span className="sidebar-menu-trigger-left">
                <MoreHorizontal size={16} strokeWidth={1.5} />
                <span>Workspace tools</span>
              </span>
              <ChevronUp
                size={14}
                strokeWidth={1.5}
                style={{
                  transform: toolsMenuOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                  transition: 'transform 160ms var(--ease-out)',
                }}
              />
            </button>

            {toolsMenuOpen ? (
              <div className="sidebar-dropdown" role="menu" aria-label="Workspace data and tools">
                <div className="sidebar-dropdown-hint">
                  Deal stages, notes &amp; RA 9184 checklists save locally. Export JSON to share or back up.
                </div>
                <button
                  id="export-workspace-json-btn"
                  type="button"
                  role="menuitem"
                  className="sidebar-dropdown-item"
                  onClick={() => {
                    downloadWorkspaceBackup(workspace);
                    setToolsMenuOpen(false);
                  }}
                >
                  <Download size={15} strokeWidth={1.5} />
                  <span>Export deal backup (.json)</span>
                </button>
                <button
                  id="import-workspace-json-btn"
                  type="button"
                  role="menuitem"
                  className="sidebar-dropdown-item"
                  onClick={() => {
                    restoreInputRef.current?.click();
                    setToolsMenuOpen(false);
                  }}
                >
                  <Upload size={15} strokeWidth={1.5} />
                  <span>Import deal backup (.json)</span>
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </aside>

      <div className="workspace-canvas">
        <header className="topbar">
          <div className="topbar-left">
            <button
              id="mobile-menu-open-btn"
              type="button"
              className="btn btn-quiet mobile-menu-btn"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
            >
              <Menu size={16} strokeWidth={1.5} />
            </button>
            <div>
              <div className="topbar-title-row">
                <h1 className="topbar-title">{VIEW_LABELS[activeView]}</h1>
                <span className="topbar-dataset-pill">
                  {activeBundle.is_custom_upload ? 'Uploaded CSV' : 'Q3 2026 sample'}
                </span>
              </div>
              <p className="topbar-subtitle">
                Client-side RA 9184 tender triage &middot; PhilGEPS 1.5 &amp; mPhilGEPS
              </p>
            </div>
          </div>

          <div className="topbar-right">
            {activeBundle.open_tenders?.length ? (
              <div className="sector-pill-wrap">
                <select
                  id="overview-vertical-select"
                  className="sector-select-pill"
                  aria-label="Supplier sector"
                  value={rules.presetId}
                  onChange={(e) => handleChangeVertical(e.target.value)}
                >
                  {VERTICAL_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            {activeBundle.is_custom_upload ? (
              <button
                id="download-custom-qualified-csv"
                type="button"
                className="btn btn-secondary"
                onClick={() =>
                  triggerCsvDownload(activeBundle.qualified_bids, 'qualified_bids.csv')
                }
              >
                <FileSpreadsheet size={15} strokeWidth={1.6} />
                <span>Export CSV</span>
              </button>
            ) : (
              <a
                id="download-excel-workbook"
                href="/downloads/b2b_bid_pipeline.xlsx"
                download="b2b_bid_pipeline.xlsx"
                className="btn btn-secondary"
              >
                <FileSpreadsheet size={15} strokeWidth={1.6} />
                <span>Excel workbook</span>
              </a>
            )}
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="content-wrap">
          {storageWarning ? (
            <div id="storage-warning-banner" className="storage-warning-banner" role="status">
              <span>
                Browser storage is full or unavailable — changes stay active in this tab only. Export
                a Workspace JSON backup before closing.
              </span>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                aria-label="Dismiss storage warning"
                onClick={() => setStorageWarning(false)}
              >
                <X size={14} strokeWidth={1.5} />
              </button>
            </div>
          ) : null}

          {backupError ? (
            <div
              className="error-box"
              role="alert"
              style={{
                marginBottom: 16,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <span>{backupError}</span>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                aria-label="Dismiss backup error"
                onClick={() => setBackupError(null)}
              >
                <X size={14} strokeWidth={1.5} />
              </button>
            </div>
          ) : null}

          <div key={activeView} className="view-transition">
            {activeView === 'overview' ? (
              <OverviewView
                metrics={metrics}
                qualifiedBids={activeBundle.qualified_bids}
                onSelectBid={setSelectedBid}
                onJumpToPipeline={jumpToPipeline}
              />
            ) : activeView === 'pipeline' ? (
              <>
                <div className="view-subbar">
                  <span>
                    {metrics.supplier_vertical} &middot;{' '}
                    <strong className="tabular-nums">{metrics.qualified_tenders}</strong> open tenders (
                    <span className="tabular-nums">{formatWholePhp(metrics.qualified_pipeline_abc_php)}</span>)
                  </span>
                  <span className="mono tabular-nums">Cutoff {metrics.as_of_datetime_pht}</span>
                </div>
                <PipelineView
                  bids={activeBundle.qualified_bids}
                  metrics={metrics}
                  hasOpenTenders={Boolean(activeBundle.open_tenders?.length)}
                  rules={rules}
                  onRulesChange={setRules}
                  onResetRules={() => setRules(DEFAULT_RULES)}
                  eligibility={workspace.eligibility ?? emptyEligibilityProfile()}
                  onEligibilityChange={handleEligibilityChange}
                  webhookUrl={workspace.webhookUrl ?? ''}
                  onWebhookUrlChange={handleWebhookUrlChange}
                  onMarkBidsWebhookPushed={handleMarkBidsWebhookPushed}
                  slaFilter={slaFilter}
                  onSlaFilterChange={setSlaFilter}
                  selectedBid={selectedBid}
                  onSelectBid={setSelectedBid}
                  deals={workspace.deals}
                  onBulkUpdateDeals={handleBulkUpdateDeals}
                />
              </>
            ) : (
              <>
                <div className="view-subbar">
                  <span>
                    <strong className="tabular-nums">
                      {metrics.quarantined_rows.toLocaleString('en-PH')}
                    </strong>{' '}
                    closed, award-only, or malformed lines dropped from{' '}
                    <span className="tabular-nums">
                      {metrics.raw_rows_ingested.toLocaleString('en-PH')}
                    </span>{' '}
                    raw rows
                  </span>
                  <span className="mono tabular-nums">Cutoff {metrics.as_of_datetime_pht}</span>
                </div>
                <ExceptionsView
                  metrics={metrics}
                  exceptionsPreview={activeBundle.exceptions_preview}
                  allExceptions={activeBundle.all_exceptions}
                  totalExceptionsCount={activeBundle.exceptions_total_count}
                  isCustomUpload={activeBundle.is_custom_upload}
                />
              </>
            )}
          </div>
        </main>
      </div>

      {uploadModalOpen ? (
        <UploadModal
          open={uploadModalOpen}
          isCustomUpload={activeBundle.is_custom_upload}
          currentRules={rules}
          onClose={() => setUploadModalOpen(false)}
          onBundleProduced={handleCustomBundle}
          onResetDemo={handleResetDemo}
        />
      ) : null}

      <BidDrawer
        bid={selectedBid}
        dealState={activeDealState}
        eligibility={workspace.eligibility ?? emptyEligibilityProfile()}
        maxSlccPhp={rules.maxSlccPhp}
        onUpdateDeal={handleUpdateDeal}
        onClose={() => setSelectedBid(null)}
      />
    </div>
  );
}
