import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  FileSpreadsheet,
  ListFilter,
  Upload,
} from 'lucide-react';
import type { QualifiedBid, TriageBundle } from './types';
import { KpiStrip } from './components/KpiStrip';
import { PipelineView } from './components/PipelineView';
import { ExceptionsView } from './components/ExceptionsView';
import { AnalyticsAndUploadView } from './components/AnalyticsAndUploadView';
import { BidDrawer } from './components/BidDrawer';
import { triggerCsvDownload } from './lib/philgepsEngine';

type ActiveTab = 'pipeline' | 'exceptions' | 'analytics';

export default function App() {
  const [demoBundle, setDemoBundle] = useState<TriageBundle | null>(null);
  const [activeBundle, setActiveBundle] = useState<TriageBundle | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('pipeline');
  const [selectedBid, setSelectedBid] = useState<QualifiedBid | null>(null);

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
        setActiveBundle(data);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load verified pipeline data.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loadError) {
    return (
      <main className="workspace">
        <div className="error-banner">Could not load pipeline dataset: {loadError}</div>
      </main>
    );
  }

  if (!activeBundle) {
    return (
      <main className="workspace">
        <div className="empty-state">Loading verified PhilGEPS 2026 Q3 pipeline data...</div>
      </main>
    );
  }

  const { metrics } = activeBundle;
  const accounted =
    metrics.valid_line_item_rows +
    metrics.quarantined_rows +
    metrics.future_published_excluded_rows;
  const isReconciled = accounted === metrics.raw_rows_ingested;

  const handleCustomBundle = (nextBundle: TriageBundle) => {
    setActiveBundle(nextBundle);
    setSelectedBid(null);
    setActiveTab('pipeline');
  };

  const handleResetDemo = () => {
    if (demoBundle) {
      setActiveBundle(demoBundle);
      setSelectedBid(null);
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-group">
            <h1 className="brand-title">
              <span className="brand-mark" aria-hidden="true">
                PG
              </span>
              PhilGEPS B2B Bid Triage &amp; Pipeline Tracker
            </h1>
            <div className="brand-sub">
              <span>{metrics.supplier_vertical}</span>
              <span>&middot;</span>
              <span className="mono">As-Of {metrics.as_of_datetime_pht}</span>
            </div>
          </div>

          <div className="topbar-actions">
            <button
              id="nav-upload-cta"
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setActiveTab('analytics')}
            >
              <Upload size={14} />
              Upload PhilGEPS CSV
            </button>

            {activeBundle.is_custom_upload ? (
              <button
                id="download-custom-qualified-csv"
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  triggerCsvDownload(activeBundle.qualified_bids, 'qualified_bids.csv')
                }
              >
                <FileSpreadsheet size={14} />
                Export Qualified CSV
              </button>
            ) : (
              <a
                id="download-excel-workbook"
                href="/downloads/b2b_bid_pipeline.xlsx"
                download="b2b_bid_pipeline.xlsx"
                className="btn btn-secondary btn-sm"
              >
                <FileSpreadsheet size={14} />
                Download Excel (.xlsx)
              </a>
            )}
          </div>
        </div>
      </header>

      <main className="workspace">
        <div className="context-strip">
          <div className="context-strip-left">
            {isReconciled ? (
              <span className="reconciled-tag">
                <CheckCircle2 size={13} />
                100% Reconciled &middot; 0 Silent Drops
              </span>
            ) : null}
            {activeBundle.is_custom_upload ? (
              <span className="custom-tag">Custom Browser Upload</span>
            ) : null}
            <span>
              Source: <strong>{activeBundle.bundle_source}</strong>
            </span>
          </div>
          <div>
            <span className="mono">
              {metrics.input_files.join(' + ')}
            </span>
          </div>
        </div>

        <KpiStrip metrics={metrics} />

        <nav className="nav-tabs" aria-label="Workspace Sections">
          <div className="tab-list" role="tablist">
            <button
              id="tab-pipeline"
              role="tab"
              aria-selected={activeTab === 'pipeline'}
              type="button"
              className={`tab-btn ${activeTab === 'pipeline' ? 'active' : ''}`}
              onClick={() => setActiveTab('pipeline')}
            >
              <ListFilter size={15} />
              Qualified Pipeline
              <span className="tab-count">{metrics.qualified_tenders}</span>
            </button>

            <button
              id="tab-exceptions"
              role="tab"
              aria-selected={activeTab === 'exceptions'}
              type="button"
              className={`tab-btn ${activeTab === 'exceptions' ? 'active' : ''}`}
              onClick={() => setActiveTab('exceptions')}
            >
              <AlertTriangle size={15} />
              Exceptions Log
              <span className="tab-count">{metrics.quarantined_rows.toLocaleString()}</span>
            </button>

            <button
              id="tab-analytics"
              role="tab"
              aria-selected={activeTab === 'analytics'}
              type="button"
              className={`tab-btn ${activeTab === 'analytics' ? 'active' : ''}`}
              onClick={() => setActiveTab('analytics')}
            >
              <BarChart3 size={15} />
              Analytics &amp; Live CSV Triage
            </button>
          </div>
        </nav>

        {activeTab === 'pipeline' ? (
          <PipelineView bids={activeBundle.qualified_bids} onSelectBid={setSelectedBid} />
        ) : activeTab === 'exceptions' ? (
          <ExceptionsView
            metrics={metrics}
            exceptionsPreview={activeBundle.exceptions_preview}
            allExceptions={activeBundle.all_exceptions}
            totalExceptionsCount={activeBundle.exceptions_total_count}
            isCustomUpload={activeBundle.is_custom_upload}
          />
        ) : (
          <AnalyticsAndUploadView
            metrics={metrics}
            isCustomUpload={activeBundle.is_custom_upload}
            onBundleProduced={handleCustomBundle}
            onResetDemo={handleResetDemo}
          />
        )}
      </main>

      <footer className="footer">
        <div>
          Data Provenance: Unmodified slices of official PhilGEPS 1.5 &amp; mPhilGEPS 2026 Q3 Open
          Data CSVs (zero synthetic records). Deterministic SLA math in Asia/Manila (PHT).
        </div>
        <div>
          <a
            href="https://github.com/iAlfa/Numbers"
            target="_blank"
            rel="noopener noreferrer"
          >
            GitHub Repository (Python Engine &amp; 41 Pytest QA Suite)
          </a>
        </div>
      </footer>

      <BidDrawer bid={selectedBid} onClose={() => setSelectedBid(null)} />
    </div>
  );
}
