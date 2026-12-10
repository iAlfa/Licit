import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  ChevronUp,
  Download,
  FileSpreadsheet,
  ListFilter,
  Menu,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import type {
  DealWorkflowState,
  EligibilityProfile,
  LiveRulesConfig,
  QualifiedBid,
  ThemeMode,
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
import { WelcomeView } from './components/WelcomeView';
import { PipelineView, type SlaFilter } from './components/PipelineView';
import { ExceptionsView } from './components/ExceptionsView';
import { OverviewView, UploadView } from './components/AnalyticsAndUploadView';
import { BidDrawer } from './components/BidDrawer';

type ActiveView = 'overview' | 'pipeline' | 'exceptions' | 'upload';

const VIEW_LABELS: Record<ActiveView, string> = {
  overview: 'Overview',
  pipeline: 'Bid queue',
  exceptions: 'Filtered out',
  upload: 'Upload CSV',
};

const DEFAULT_RULES: LiveRulesConfig = {
  presetId: 'ict',
  minAbcPhp: VERTICAL_PRESETS[0].minAbcPhp,
  maxAbcPhp: VERTICAL_PRESETS[0].maxAbcPhp,
  minBusinessDaysBuffer: VERTICAL_PRESETS[0].minBusinessDaysBuffer,
  maxSlccPhp: null,
  hideExceedsSlcc: false,
};

function formatDocketDateParts(asOfPht: string): { monthDay: string; year: string } {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(asOfPht);
  if (!m) return { monthDay: asOfPht, year: '' };
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const monthName = months[Number(m[2]) - 1] ?? m[2];
  return {
    monthDay: `${monthName} ${Number(m[3])}`,
    year: m[1],
  };
}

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

const PHP_FORMAT = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 });

function formatWholePhp(amount: number): string {
  return PHP_FORMAT.format(Math.round(amount));
}

export default function App() {
  const [demoBundle, setDemoBundle] = useState<TriageBundle | null>(null);
  const [sourceBundle, setSourceBundle] = useState<TriageBundle | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // First-time landing state: start at Welcome vertical selector before entering workspace
  const [enteredWorkspace, setEnteredWorkspace] = useState<boolean>(false);
  const [welcomeTransition, setWelcomeTransition] = useState<'idle' | 'entering' | 'leaving'>('idle');
  const [activeView, setActiveView] = useState<ActiveView>('overview');
  const [slaFilter, setSlaFilter] = useState<SlaFilter>('ALL');
  const [selectedBid, setSelectedBid] = useState<QualifiedBid | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [storageWarning, setStorageWarning] = useState<boolean>(false);

  const [rules, setRules] = useState<LiveRulesConfig>(DEFAULT_RULES);
  const [workspace, setWorkspace] = useState<WorkspaceStore>(() => loadWorkspaceStore());
  const workspaceRef = useRef<WorkspaceStore>(workspace);

  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const toolsMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (welcomeTransition === 'idle') return;
    const ms = welcomeTransition === 'leaving' ? 480 : 420;
    const id = window.setTimeout(() => setWelcomeTransition('idle'), ms);
    return () => window.clearTimeout(id);
  }, [welcomeTransition]);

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
    const applyTheme = () => {
      const dark =
        workspace.theme === 'dark' ||
        (workspace.theme === 'system' &&
          window.matchMedia &&
          window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    };
    applyTheme();
    if (workspace.theme !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', applyTheme);
    return () => mq.removeEventListener('change', applyTheme);
  }, [workspace.theme]);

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
      if (!enteredWorkspace || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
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
  }, [enteredWorkspace, activeView]);

  const activeBundle = useMemo(() => {
    if (!sourceBundle) return null;
    if (!sourceBundle.is_custom_upload && isDefaultRules(rules)) {
      return sourceBundle;
    }
    return reTriageBundle(sourceBundle, rules);
  }, [sourceBundle, rules]);

  if (loadError) {
    return (
      <main className="content-wrap">
        <div className="error-box">Could not load pipeline dataset: {loadError}</div>
      </main>
    );
  }

  if (!activeBundle) {
    return (
      <main className="content-wrap">
        <div className="empty-state">Loading PhilGEPS Q3 2026 procurement data</div>
      </main>
    );
  }

  const handleThemeChange = (theme: ThemeMode) => {
    commitWorkspace((prev) => ({ ...prev, theme }));
  };

  const isDark =
    workspace.theme === 'dark' ||
    (workspace.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  if (!enteredWorkspace) {
    return (
      <WelcomeView
        bundle={sourceBundle ?? activeBundle}
        theme={workspace.theme}
        onThemeChange={handleThemeChange}
        initialSlccPhp={rules.maxSlccPhp}
        className={welcomeTransition === 'entering' ? 'welcome-entering' : ''}
        onSelectVertical={(nextRules) => {
          setRules(nextRules);
          setSlaFilter('ALL');
          setSelectedBid(null);
          setActiveView('overview');
          setWelcomeTransition('leaving');
          setEnteredWorkspace(true);
        }}
        onGoToUpload={() => {
          setActiveView('upload');
          setWelcomeTransition('leaving');
          setEnteredWorkspace(true);
        }}
      />
    );
  }

  const { metrics } = activeBundle;
  const dateParts = formatDocketDateParts(metrics.as_of_datetime_pht);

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

  const handleCustomBundle = (nextBundle: TriageBundle) => {
    setSourceBundle(nextBundle);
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
    {
      setSourceBundle(demoBundle);
      setRules(DEFAULT_RULES);
      setSelectedBid(null);
      setSlaFilter('ALL');
    }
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
    <>
      <div
        className={`app-layout ${isCollapsed ? 'sidebar-collapsed' : ''} ${
          welcomeTransition === 'leaving' ? 'workspace-entering' : ''
        }`.trim()}
      >
        <a className="skip-link" href="#main-content">Skip to main content</a>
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
              title="All verticals (Landing screen)"
              onClick={() => {
                setMobileMenuOpen(false);
                setWelcomeTransition('entering');
                setEnteredWorkspace(false);
              }}
            >
            <span className="brand-glyph" aria-hidden="true">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path
                  d="M2 3h8M2 6h6M2 9h4"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <span className="brand-name">PhilGEPS Triage</span>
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

        <div className="sidebar-section-label">Workspace</div>
        <nav className="nav-stack" aria-label="Primary sections">
          <button
            id="tab-overview"
            type="button"
            title="Overview"
            className={`nav-row ${activeView === 'overview' ? 'active' : ''}`}
            onClick={() => navigate('overview')}
          >
            <span className="nav-row-icon">
              <BarChart3 size={16} strokeWidth={1.5} />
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
              <ListFilter size={16} strokeWidth={1.5} />
            </span>
            <span className="nav-row-label">Bid queue</span>
            <span className="nav-row-count">{metrics.qualified_tenders}</span>
          </button>

          <button
            id="tab-exceptions"
            type="button"
            title={`Filtered out (${metrics.quarantined_rows.toLocaleString('en-PH')} closed or invalid rows)`}
            className={`nav-row ${activeView === 'exceptions' ? 'active' : ''}`}
            onClick={() => navigate('exceptions')}
          >
            <span className="nav-row-icon">
              <AlertTriangle size={16} strokeWidth={1.5} />
            </span>
            <span className="nav-row-label">Filtered out</span>
          </button>

          <button
            id="tab-upload"
            type="button"
            title="Upload CSV"
            className={`nav-row ${activeView === 'upload' ? 'active' : ''}`}
            onClick={() => navigate('upload')}
          >
            <span className="nav-row-icon">
              <Upload size={16} strokeWidth={1.5} />
            </span>
            <span className="nav-row-label">Upload CSV</span>
          </button>
        </nav>

        <div className="sidebar-foot">
          <button
            id="theme-toggle-btn"
            type="button"
            className="sidebar-menu-trigger"
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={() => handleThemeChange(isDark ? 'light' : 'dark')}
          >
            <span className="sidebar-menu-trigger-left">
              {isDark ? <Sun size={15} strokeWidth={1.5} /> : <Moon size={15} strokeWidth={1.5} />}
              <span>{isDark ? 'Light mode' : 'Dark mode'}</span>
            </span>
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
                  transition: 'transform 160ms var(--ease)',
                }}
              />
            </button>

            {toolsMenuOpen ? (
              <div className="sidebar-dropdown" role="menu" aria-label="Workspace data and tools">
                <div className="sidebar-dropdown-hint">
                  Deal stages, notes &amp; RA 9184 checklists save in this browser. Export JSON to share or back up.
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

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-inner">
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
              <span className="breadcrumb">{VIEW_LABELS[activeView]}</span>
              <span className="topbar-meta">
                {activeBundle.is_custom_upload ? 'Uploaded CSV' : 'Q3 2026 sample'}
              </span>
            </div>

            <div className="topbar-right">
              {activeBundle.is_custom_upload ? (
                <button
                  id="download-custom-qualified-csv"
                  type="button"
                  className="btn btn-secondary"
                  onClick={() =>
                    triggerCsvDownload(activeBundle.qualified_bids, 'qualified_bids.csv')
                  }
                >
                  <FileSpreadsheet size={16} strokeWidth={1.5} />
                  Export CSV
                </button>
              ) : (
                <a
                  id="download-excel-workbook"
                  href="/downloads/b2b_bid_pipeline.xlsx"
                  download="b2b_bid_pipeline.xlsx"
                  className="btn btn-secondary"
                >
                  <FileSpreadsheet size={16} strokeWidth={1.5} />
                  Excel workbook
                </a>
              )}
            </div>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="content-wrap">
          {storageWarning ? (
            <div
              id="storage-warning-banner"
              className="storage-warning-banner"
              role="status"
            >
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
            <div className="error-box" role="alert" style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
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
              <>
                <div className="page-header">
                  <div>
                    <h1 className="page-title">
                      {dateParts.monthDay}{' '}
                      {dateParts.year ? <span className="page-title-muted">{dateParts.year}</span> : null}
                    </h1>
                    <p className="page-subtitle">
                      {metrics.supplier_vertical} &middot;{' '}
                      {activeBundle.is_custom_upload ? 'Your CSV upload' : 'Q3 2026 sample dataset'} &middot;{' '}
                      {Array.from(
                        new Set([
                          ...(activeBundle.open_tenders?.map((t) => t.s) ?? []),
                          ...Object.keys(metrics.source_system_breakdown),
                        ])
                      )
                        .sort()
                        .join(' & ') || 'PhilGEPS 1.5 & mPhilGEPS'}
                    </p>
                  </div>
                  <div className="page-header-actions">
                    {activeBundle.open_tenders?.length ? (
                      <label className="overview-vertical-picker">
                        <span className="overview-vertical-label">Vertical</span>
                        <select
                          id="overview-vertical-select"
                          className="select"
                          aria-label="Supplier vertical"
                          value={rules.presetId}
                          onChange={(e) => handleChangeVertical(e.target.value)}
                        >
                          {VERTICAL_PRESETS.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}
                    <div className="source-meta">Cutoff {metrics.as_of_datetime_pht}</div>
                  </div>
                </div>
                <OverviewView
                  metrics={metrics}
                  qualifiedBids={activeBundle.qualified_bids}
                  onSelectBid={setSelectedBid}
                  onJumpToPipeline={jumpToPipeline}
                />
              </>
            ) : activeView === 'pipeline' ? (
              <>
                <div className="page-header" style={{ marginBottom: 16 }}>
                  <div>
                    <h1 className="page-title" style={{ fontSize: 26 }}>
                      Bid queue
                    </h1>
                    <p className="page-subtitle">
                      {metrics.supplier_vertical} &middot; {metrics.qualified_tenders} open tenders (
                      {formatWholePhp(metrics.qualified_pipeline_abc_php)}) &middot;{' '}
                      {activeBundle.is_custom_upload ? 'Your CSV upload' : 'Q3 2026 sample'}
                    </p>
                  </div>
                  <div className="source-meta">Cutoff {metrics.as_of_datetime_pht}</div>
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
            ) : activeView === 'exceptions' ? (
              <>
                <div className="page-header" style={{ marginBottom: 16 }}>
                  <div>
                    <h1 className="page-title" style={{ fontSize: 26 }}>
                      Filtered &amp; disqualified rows
                    </h1>
                    <p className="page-subtitle">
                      {metrics.quarantined_rows.toLocaleString('en-PH')} closed, award-only, or malformed
                      lines dropped from {metrics.raw_rows_ingested.toLocaleString('en-PH')} raw rows
                    </p>
                  </div>
                  <div className="source-meta">Cutoff {metrics.as_of_datetime_pht}</div>
                </div>
                <ExceptionsView
                  metrics={metrics}
                  exceptionsPreview={activeBundle.exceptions_preview}
                  allExceptions={activeBundle.all_exceptions}
                  totalExceptionsCount={activeBundle.exceptions_total_count}
                  isCustomUpload={activeBundle.is_custom_upload}
                />
              </>
            ) : (
              <>
                <div className="page-header" style={{ marginBottom: 16 }}>
                  <div>
                    <h1 className="page-title" style={{ fontSize: 26 }}>
                      Upload PhilGEPS CSV
                    </h1>
                    <p className="page-subtitle">
                      Run matching rules and closing-date ranking directly on your own exports
                    </p>
                  </div>
                </div>
                <UploadView
                  isCustomUpload={activeBundle.is_custom_upload}
                  onBundleProduced={handleCustomBundle}
                  onResetDemo={handleResetDemo}
                />
              </>
            )}
          </div>
        </main>
      </div>

      <BidDrawer
        bid={selectedBid}
        dealState={activeDealState}
        eligibility={workspace.eligibility ?? emptyEligibilityProfile()}
        maxSlccPhp={rules.maxSlccPhp}
        onUpdateDeal={handleUpdateDeal}
        onClose={() => setSelectedBid(null)}
      />
    </div>
    {welcomeTransition === 'leaving' ? (
      <WelcomeView
        bundle={sourceBundle ?? activeBundle}
        theme={workspace.theme}
        onThemeChange={handleThemeChange}
        initialSlccPhp={rules.maxSlccPhp}
        className="welcome-leaving"
        onSelectVertical={() => {}}
        onGoToUpload={() => {}}
      />
    ) : null}
    </>
  );
}
