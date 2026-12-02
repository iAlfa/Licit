import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  Download,
  ExternalLink,
  FileSpreadsheet,
  ListFilter,
  Menu,
  Monitor,
  Moon,
  Search,
  Sun,
  Upload,
} from 'lucide-react';
import type {
  DealWorkflowState,
  LiveRulesConfig,
  QualifiedBid,
  ThemeMode,
  TriageBundle,
  WorkspaceStore,
} from './types';
import { VERTICAL_PRESETS } from './lib/presets';
import { reTriageBundle } from './lib/philgepsEngine';
import {
  bidKey,
  defaultDealState,
  downloadWorkspaceBackup,
  loadWorkspaceStore,
  saveWorkspaceStore,
} from './lib/workflow';
import { KpiStrip } from './components/KpiStrip';
import { PipelineView, type SlaFilter } from './components/PipelineView';
import { ExceptionsView } from './components/ExceptionsView';
import { AnalyticsView, UploadView } from './components/AnalyticsAndUploadView';
import { BidDrawer } from './components/BidDrawer';
import { triggerCsvDownload } from './lib/philgepsEngine';

type ActiveView = 'pipeline' | 'exceptions' | 'analytics' | 'upload';

const VIEW_LABELS: Record<ActiveView, string> = {
  pipeline: 'Pipeline',
  exceptions: 'Exceptions',
  analytics: 'Analytics',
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

export default function App() {
  const [demoBundle, setDemoBundle] = useState<TriageBundle | null>(null);
  const [sourceBundle, setSourceBundle] = useState<TriageBundle | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<ActiveView>('pipeline');
  const [slaFilter, setSlaFilter] = useState<SlaFilter>('ALL');
  const [globalSearch, setGlobalSearch] = useState<string>('');
  const [selectedBid, setSelectedBid] = useState<QualifiedBid | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [rules, setRules] = useState<LiveRulesConfig>(DEFAULT_RULES);
  const [workspace, setWorkspace] = useState<WorkspaceStore>(() => loadWorkspaceStore());

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  // Sync theme to document root + listen to OS theme changes when set to 'system'
  useEffect(() => {
    saveWorkspaceStore(workspace);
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
  }, [workspace]);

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
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Re-triage instantaneously whenever live rules change (falls back to exact Python bundle on defaults)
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
        <div className="empty-state">Loading verified PhilGEPS Q3 2026 docket</div>
      </main>
    );
  }

  const { metrics } = activeBundle;
  const accounted =
    metrics.valid_line_item_rows +
    metrics.quarantined_rows +
    metrics.future_published_excluded_rows;
  const isReconciled = accounted === metrics.raw_rows_ingested;
  const dateParts = formatDocketDateParts(metrics.as_of_datetime_pht);

  const handleThemeChange = (theme: ThemeMode) => {
    setWorkspace((prev) => ({ ...prev, theme }));
  };

  const handleUpdateDeal = (key: string, patch: Partial<DealWorkflowState>) => {
    setWorkspace((prev) => {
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
    setWorkspace((prev) => {
      const nextDeals = { ...prev.deals };
      const now = new Date().toISOString();
      for (const k of keys) {
        const current = nextDeals[k] ?? defaultDealState();
        nextDeals[k] = { ...current, ...patch, updatedAt: now };
      }
      return { ...prev, deals: nextDeals };
    });
  };

  const handleRestoreBackup = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<WorkspaceStore>;
      if (parsed.deals && typeof parsed.deals === 'object') {
        setWorkspace((prev) => ({
          version: 1,
          theme:
            parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'system'
              ? parsed.theme
              : prev.theme,
          deals: parsed.deals!,
        }));
      }
    } catch {
      // Ignore invalid backup file
    }
  };

  const handleCustomBundle = (nextBundle: TriageBundle) => {
    setSourceBundle(nextBundle);
    setSelectedBid(null);
    setSlaFilter('ALL');
    setActiveView('pipeline');
  };

  const handleResetDemo = () => {
    if (demoBundle) {
      setSourceBundle(demoBundle);
      setRules(DEFAULT_RULES);
      setSelectedBid(null);
      setSlaFilter('ALL');
    }
  };

  const jumpToSla = (tier: SlaFilter) => {
    setSlaFilter(tier);
    setActiveView('pipeline');
    setMobileMenuOpen(false);
  };

  const navigate = (view: ActiveView) => {
    setActiveView(view);
    setMobileMenuOpen(false);
  };

  const activeDealState = selectedBid ? workspace.deals[bidKey(selectedBid)] ?? null : null;

  return (
    <div className="app-layout">
      <aside className={`sidebar ${mobileMenuOpen ? 'mobile-open' : ''}`} aria-label="Workspace navigation">
        <div className="sidebar-brand">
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
        </div>

        <div className="sidebar-search">
          <Search size={16} strokeWidth={1.5} className="sidebar-search-icon" />
          <input
            ref={searchInputRef}
            id="sidebar-search"
            type="search"
            className="sidebar-search-input"
            placeholder="Search"
            aria-label="Search bids and exceptions"
            value={globalSearch}
            onChange={(e) => setGlobalSearch(e.target.value)}
          />
          <kbd className="keycap" aria-hidden="true">
            /
          </kbd>
        </div>

        <div className="sidebar-section-label">Workspace</div>
        <nav className="nav-stack" aria-label="Primary sections">
          <button
            id="tab-pipeline"
            type="button"
            className={`nav-row ${activeView === 'pipeline' ? 'active' : ''}`}
            onClick={() => navigate('pipeline')}
          >
            <span className="nav-row-icon">
              <ListFilter size={16} strokeWidth={1.5} />
            </span>
            <span className="nav-row-label">Pipeline</span>
            <span className="nav-row-count">{metrics.qualified_tenders}</span>
          </button>

          <button
            id="tab-exceptions"
            type="button"
            className={`nav-row ${activeView === 'exceptions' ? 'active' : ''}`}
            onClick={() => navigate('exceptions')}
          >
            <span className="nav-row-icon">
              <AlertTriangle size={16} strokeWidth={1.5} />
            </span>
            <span className="nav-row-label">Exceptions</span>
            <span className="nav-row-count">{metrics.quarantined_rows.toLocaleString()}</span>
          </button>

          <button
            id="tab-analytics"
            type="button"
            className={`nav-row ${activeView === 'analytics' ? 'active' : ''}`}
            onClick={() => navigate('analytics')}
          >
            <span className="nav-row-icon">
              <BarChart3 size={16} strokeWidth={1.5} />
            </span>
            <span className="nav-row-label">Analytics</span>
          </button>

          <button
            id="tab-upload"
            type="button"
            className={`nav-row ${activeView === 'upload' ? 'active' : ''}`}
            onClick={() => navigate('upload')}
          >
            <span className="nav-row-icon">
              <Upload size={16} strokeWidth={1.5} />
            </span>
            <span className="nav-row-label">Upload CSV</span>
          </button>
        </nav>

        <div className="sidebar-section-label">SLA windows</div>
        <div className="nav-stack" role="group" aria-label="Quick SLA filters">
          <button
            type="button"
            className={`nav-row ${activeView === 'pipeline' && slaFilter === 'CRITICAL' ? 'active' : ''}`}
            onClick={() => jumpToSla(slaFilter === 'CRITICAL' ? 'ALL' : 'CRITICAL')}
          >
            <span className="nav-row-icon">
              <span className="sla-dot dot-critical" />
            </span>
            <span className="nav-row-label">Critical &le;3d</span>
            <span className="nav-row-count">{metrics.sla_breakdown.CRITICAL}</span>
          </button>

          <button
            type="button"
            className={`nav-row ${activeView === 'pipeline' && slaFilter === 'HIGH' ? 'active' : ''}`}
            onClick={() => jumpToSla(slaFilter === 'HIGH' ? 'ALL' : 'HIGH')}
          >
            <span className="nav-row-icon">
              <span className="sla-dot dot-high" />
            </span>
            <span className="nav-row-label">High 4–7d</span>
            <span className="nav-row-count">{metrics.sla_breakdown.HIGH}</span>
          </button>

          <button
            type="button"
            className={`nav-row ${activeView === 'pipeline' && slaFilter === 'STANDARD' ? 'active' : ''}`}
            onClick={() => jumpToSla(slaFilter === 'STANDARD' ? 'ALL' : 'STANDARD')}
          >
            <span className="nav-row-icon">
              <span className="sla-dot dot-standard" />
            </span>
            <span className="nav-row-label">Standard &gt;7d</span>
            <span className="nav-row-count">{metrics.sla_breakdown.STANDARD}</span>
          </button>

          <button
            type="button"
            className={`nav-row ${activeView === 'exceptions' ? 'active' : ''}`}
            onClick={() => navigate('exceptions')}
          >
            <span className="nav-row-icon">
              <span className="sla-dot dot-expired" />
            </span>
            <span className="nav-row-label">Expired</span>
            <span className="nav-row-count">{metrics.sla_breakdown.EXPIRED.toLocaleString()}</span>
          </button>
        </div>

        <div className="sidebar-foot">
          <div className="theme-switch" role="group" aria-label="Appearance theme">
            <button
              id="theme-light-btn"
              type="button"
              className={`theme-btn ${workspace.theme === 'light' ? 'active' : ''}`}
              onClick={() => handleThemeChange('light')}
              title="Warm Stone Light"
            >
              <Sun size={14} strokeWidth={1.5} />
              <span>Light</span>
            </button>
            <button
              id="theme-dark-btn"
              type="button"
              className={`theme-btn ${workspace.theme === 'dark' ? 'active' : ''}`}
              onClick={() => handleThemeChange('dark')}
              title="Graphite Dark"
            >
              <Moon size={14} strokeWidth={1.5} />
              <span>Dark</span>
            </button>
            <button
              id="theme-system-btn"
              type="button"
              className={`theme-btn ${workspace.theme === 'system' ? 'active' : ''}`}
              onClick={() => handleThemeChange('system')}
              title="Follow system appearance"
            >
              <Monitor size={14} strokeWidth={1.5} />
              <span>Auto</span>
            </button>
          </div>

          <div className="sidebar-foot-links">
            <button
              type="button"
              className="sidebar-foot-btn"
              onClick={() => downloadWorkspaceBackup(workspace)}
            >
              <Download size={16} strokeWidth={1.5} />
              <span>Backup workspace JSON</span>
            </button>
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
              type="button"
              className="sidebar-foot-btn"
              onClick={() => restoreInputRef.current?.click()}
            >
              <Upload size={16} strokeWidth={1.5} />
              <span>Restore workspace JSON</span>
            </button>
            <a href="https://github.com/iAlfa/Numbers" target="_blank" rel="noopener noreferrer">
              <ExternalLink size={16} strokeWidth={1.5} />
              <span>Repository &amp; 41 tests</span>
            </a>
          </div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="btn btn-quiet mobile-menu-btn"
              aria-label="Toggle navigation"
              onClick={() => setMobileMenuOpen((v) => !v)}
            >
              <Menu size={16} strokeWidth={1.5} />
            </button>
            <span className="breadcrumb">{VIEW_LABELS[activeView]}</span>
            {isReconciled ? (
              <span className="reconcile-note">
                <Check size={16} strokeWidth={1.5} style={{ color: 'var(--sla-standard)' }} />
                <span>100% reconciled</span>
              </span>
            ) : null}
            {activeBundle.is_custom_upload ? (
              <span className="custom-tag" style={{ fontSize: 12, color: 'var(--accent-ink)', fontFamily: 'var(--font-mono)' }}>
                Custom CSV
              </span>
            ) : null}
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
            <button
              id="nav-upload-cta"
              type="button"
              className="btn btn-primary"
              onClick={() => navigate('upload')}
            >
              <Upload size={16} strokeWidth={1.5} />
              Upload CSV
            </button>
          </div>
        </header>

        <main className="content-wrap">
          <div className="page-header">
            <div>
              <h1 className="page-title">
                {dateParts.monthDay}{' '}
                {dateParts.year ? <span className="page-title-muted">{dateParts.year}</span> : null}
              </h1>
              <p className="page-subtitle">
                {metrics.supplier_vertical} &middot; {metrics.input_files.join(' + ')}
              </p>
            </div>
            <div className="source-meta">As-of {metrics.as_of_datetime_pht}</div>
          </div>

          <KpiStrip metrics={metrics} />

          {activeView === 'pipeline' ? (
            <PipelineView
              bids={activeBundle.qualified_bids}
              metrics={metrics}
              hasOpenTenders={Boolean(activeBundle.open_tenders?.length)}
              rules={rules}
              onRulesChange={setRules}
              onResetRules={() => setRules(DEFAULT_RULES)}
              slaFilter={slaFilter}
              onSlaFilterChange={setSlaFilter}
              globalSearch={globalSearch}
              selectedBid={selectedBid}
              onSelectBid={setSelectedBid}
              deals={workspace.deals}
              onBulkUpdateDeals={handleBulkUpdateDeals}
            />
          ) : activeView === 'exceptions' ? (
            <ExceptionsView
              metrics={metrics}
              exceptionsPreview={activeBundle.exceptions_preview}
              allExceptions={activeBundle.all_exceptions}
              totalExceptionsCount={activeBundle.exceptions_total_count}
              isCustomUpload={activeBundle.is_custom_upload}
              globalSearch={globalSearch}
            />
          ) : activeView === 'analytics' ? (
            <AnalyticsView metrics={metrics} />
          ) : (
            <UploadView
              isCustomUpload={activeBundle.is_custom_upload}
              onBundleProduced={handleCustomBundle}
              onResetDemo={handleResetDemo}
            />
          )}
        </main>
      </div>

      <BidDrawer
        bid={selectedBid}
        dealState={activeDealState}
        onUpdateDeal={handleUpdateDeal}
        onClose={() => setSelectedBid(null)}
      />
    </div>
  );
}
