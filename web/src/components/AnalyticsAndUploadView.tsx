import { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  FileSpreadsheet,
  Link2,
  Play,
  RotateCcw,
  Upload,
} from 'lucide-react';
import type { PipelineMetrics, TriageBundle } from '../types';
import { VERTICAL_PRESETS } from '../lib/presets';
import {
  type BrowserTriageProgress,
  type CsvSchemaInspection,
  inspectCsvFiles,
  runBrowserTriage,
} from '../lib/philgepsEngine';
import {
  MAX_CSV_FILE_BYTES,
  normalizeRemoteCsvUrl,
  validateCsvUploadFiles,
} from '../lib/security';
import { KpiStrip } from './KpiStrip';
import type { SlaFilter } from './PipelineView';

function formatWholePhp(amount: number): string {
  return `₱${Math.round(amount).toLocaleString('en-PH')}`;
}

interface OverviewViewProps {
  metrics: PipelineMetrics;
  onJumpToPipeline: (tier?: SlaFilter) => void;
}

export function OverviewView({ metrics, onJumpToPipeline }: OverviewViewProps) {
  const maxAgencyAbc = Math.max(...metrics.top_agencies.map((a) => a.total_abc_php), 1);
  const totalBids = Math.max(metrics.qualified_tenders, 1);
  const critPct = (metrics.sla_breakdown.CRITICAL / totalBids) * 100;
  const highPct = (metrics.sla_breakdown.HIGH / totalBids) * 100;
  const stdPct = (metrics.sla_breakdown.STANDARD / totalBids) * 100;

  const hasCritical = metrics.sla_breakdown.CRITICAL > 0;

  return (
    <div>
      <KpiStrip metrics={metrics} />

      {/* Deadline Pressure Proportion Card + 1-click transition to Operational Queue */}
      <section className="sla-strip-card" aria-label="SLA deadline distribution">
        <div className="sla-strip-head">
          <div>
            <div className="sla-strip-title">Deadline pressure across qualified bids</div>
            <div className="cell-meta" style={{ marginTop: 2 }}>
              Remaining Philippine business days (excludes weekends &amp; PH holidays)
            </div>
          </div>

          <div className="sla-strip-actions">
            <div className="sla-strip-legend">
              <button
                type="button"
                className="legend-item"
                onClick={() => onJumpToPipeline('CRITICAL')}
              >
                <span className="sla-dot dot-critical" />
                <span>Critical &le;3d</span>
                <strong>{metrics.sla_breakdown.CRITICAL}</strong>
                <span>({formatWholePhp(metrics.sla_abc_breakdown.CRITICAL)})</span>
              </button>
              <button
                type="button"
                className="legend-item"
                onClick={() => onJumpToPipeline('HIGH')}
              >
                <span className="sla-dot dot-high" />
                <span>High 4–7d</span>
                <strong>{metrics.sla_breakdown.HIGH}</strong>
                <span>({formatWholePhp(metrics.sla_abc_breakdown.HIGH)})</span>
              </button>
              <button
                type="button"
                className="legend-item"
                onClick={() => onJumpToPipeline('STANDARD')}
              >
                <span className="sla-dot dot-standard" />
                <span>Standard &gt;7d</span>
                <strong>{metrics.sla_breakdown.STANDARD}</strong>
                <span>({formatWholePhp(metrics.sla_abc_breakdown.STANDARD)})</span>
              </button>
            </div>

            <button
              id="overview-open-bids-cta"
              type="button"
              className="btn btn-primary"
              onClick={() => onJumpToPipeline(hasCritical ? 'CRITICAL' : 'ALL')}
            >
              <span>
                {hasCritical
                  ? `Open ${metrics.sla_breakdown.CRITICAL} critical bids`
                  : `Open ${metrics.qualified_tenders} qualified bids`}
              </span>
              <ArrowRight size={16} strokeWidth={1.5} />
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

      {/* Asymmetric 2fr : 1fr editorial pair — one dominant chart beside a narrower ledger */}
      <div className="editorial-grid">
        <section className="panel panel-pad">
          <div className="panel-head">
            <div>
              <h2 className="panel-title">Top procuring agencies</h2>
              <p className="panel-sub">Qualified pipeline budget in PHP</p>
            </div>
            <span className="cell-meta" style={{ marginTop: 0 }}>
              {metrics.top_agencies.length} agencies shown
            </span>
          </div>

          {metrics.top_agencies.length === 0 ? (
            <div className="empty-state">No qualified bids in current run</div>
          ) : (
            metrics.top_agencies.map((ag, idx) => (
              <div className="chart-row" key={ag.agency}>
                <div>
                  <div className="chart-row-label" title={ag.agency}>
                    {ag.agency}
                  </div>
                  <div className="cell-meta">
                    {ag.qualified_bids} qualified bid{ag.qualified_bids === 1 ? '' : 's'}
                  </div>
                </div>
                <div className="chart-row-val">{formatWholePhp(ag.total_abc_php)}</div>
                <div className="chart-track">
                  <div
                    className="chart-fill"
                    style={{
                      width: `${Math.max((ag.total_abc_php / maxAgencyAbc) * 100, 2)}%`,
                      background: idx === 0 ? 'var(--accent)' : 'var(--bar-muted)',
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
              <h2 className="panel-title">Reconciliation ledger</h2>
              <p className="panel-sub">Every ingested row accounted for</p>
            </div>
          </div>

          <div className="ledger-list">
            <div className="ledger-row">
              <span className="ledger-row-label">Raw rows ingested</span>
              <span className="ledger-row-val">{metrics.raw_rows_ingested.toLocaleString()}</span>
            </div>
            <div className="ledger-row">
              <span className="ledger-row-label">Published after as-of date</span>
              <span className="ledger-row-val">
                {metrics.future_published_excluded_rows.toLocaleString()}
              </span>
            </div>
            <div className="ledger-row">
              <span className="ledger-row-label">Quarantined to exceptions</span>
              <span className="ledger-row-val">{metrics.quarantined_rows.toLocaleString()}</span>
            </div>
            <div className="ledger-row">
              <span className="ledger-row-label">Valid open line-item rows</span>
              <span className="ledger-row-val">{metrics.valid_line_item_rows.toLocaleString()}</span>
            </div>
            <div className="ledger-row">
              <span className="ledger-row-label">Multi-item rows rolled up</span>
              <span className="ledger-row-val">{metrics.rolled_up_line_items.toLocaleString()}</span>
            </div>
            <div className="ledger-row">
              <span className="ledger-row-label">Unique open tenders</span>
              <span className="ledger-row-val">{metrics.unique_open_tenders.toLocaleString()}</span>
            </div>
            <div className="ledger-row">
              <span className="ledger-row-label">Qualified bids</span>
              <span className="ledger-row-val" style={{ color: 'var(--accent-ink)' }}>
                {metrics.qualified_tenders.toLocaleString()}
              </span>
            </div>
          </div>

          <div className="panel-head" style={{ marginTop: 24, marginBottom: 8 }}>
            <h3 className="panel-title">Disqualification breakdown</h3>
          </div>
          <div className="ledger-list">
            {Object.entries(metrics.disqualification_breakdown).map(([reason, cnt]) => (
              <div className="ledger-row" key={reason}>
                <span className="mono" style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                  {reason}
                </span>
                <span className="ledger-row-val">{cnt.toLocaleString()}</span>
              </div>
            ))}
          </div>

          {metrics.input_files.length > 0 ? (
            <details className="source-files-details">
              <summary>
                Source files ({metrics.input_files.length})
              </summary>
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

      {/* Regional coverage table */}
      <section className="panel">
        <div className="panel-pad" style={{ paddingBottom: 12 }}>
          <div className="panel-head" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="panel-title">Regional distribution</h2>
              <p className="panel-sub">Canonicalized Philippine regions across both portals</p>
            </div>
          </div>
        </div>
        <div className="table-scroll">
          <table className="docket-table">
            <thead>
              <tr>
                <th>Region</th>
                <th className="num">Qualified bids</th>
                <th className="num">Qualified budget (PHP)</th>
                <th className="num">Share of pipeline</th>
              </tr>
            </thead>
            <tbody>
              {metrics.region_breakdown.map((r) => {
                const share =
                  metrics.qualified_pipeline_abc_php > 0
                    ? ((r.total_abc_php / metrics.qualified_pipeline_abc_php) * 100).toFixed(1)
                    : '0.0';
                return (
                  <tr key={r.region}>
                    <td className="cell-main">{r.region}</td>
                    <td className="num">{r.qualified_bids.toLocaleString()}</td>
                    <td className="num cell-main">{formatWholePhp(r.total_abc_php)}</td>
                    <td className="num" style={{ color: 'var(--ink-muted)' }}>
                      {share}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

interface UploadViewProps {
  isCustomUpload?: boolean;
  onBundleProduced: (bundle: TriageBundle) => void;
  onResetDemo: () => void;
}

export function UploadView({ isCustomUpload, onBundleProduced, onResetDemo }: UploadViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);

  const [presetId, setPresetId] = useState<string>('ict');
  const currentPreset = VERTICAL_PRESETS.find((p) => p.id === presetId) ?? VERTICAL_PRESETS[0];

  const [minAbc, setMinAbc] = useState<number>(currentPreset.minAbcPhp);
  const [maxAbc, setMaxAbc] = useState<number>(currentPreset.maxAbcPhp);
  const [minBuffer, setMinBuffer] = useState<number>(currentPreset.minBusinessDaysBuffer);
  const [asOfDate, setAsOfDate] = useState<string>('2026-07-15');
  const [historicalReplay, setHistoricalReplay] = useState<boolean>(true);
  const [isRunning, setIsRunning] = useState(false);
  const [triageProgress, setTriageProgress] = useState<BrowserTriageProgress | null>(null);
  const [inspections, setInspections] = useState<CsvSchemaInspection[]>([]);
  const [remoteUrl, setRemoteUrl] = useState('');
  const [isFetchingUrl, setIsFetchingUrl] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const hasSchemaError = inspections.some((item) => !item.ok);

  const handlePresetChange = (nextId: string) => {
    setPresetId(nextId);
    const next = VERTICAL_PRESETS.find((p) => p.id === nextId);
    if (next) {
      setMinAbc(next.minAbcPhp);
      setMaxAbc(next.maxAbcPhp);
      setMinBuffer(next.minBusinessDaysBuffer);
    }
  };

  const inspectAndSelectFiles = async (files: File[]) => {
    setSelectedFiles(files);
    try {
      const results = await inspectCsvFiles(files);
      setInspections(results);
    } catch {
      setInspections([]);
    }
  };

  const handleFilesAdded = (fileList: FileList | null) => {
    if (!fileList) return;
    const res = validateCsvUploadFiles(Array.from(fileList));
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setErrorMsg(null);
    void inspectAndSelectFiles(res.csvFiles);
  };

  const handleFetchRemoteCsv = async () => {
    const urlCheck = normalizeRemoteCsvUrl(remoteUrl);
    if (!urlCheck.ok) {
      setErrorMsg(urlCheck.error);
      return;
    }
    setIsFetchingUrl(true);
    setErrorMsg(null);
    try {
      const res = await fetch(urlCheck.fetchUrl, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) {
        setErrorMsg(
          `Remote link returned HTTP ${res.status}. For Google Sheets, use File → Share → Publish to web → CSV.`
        );
        return;
      }
      const lenHeader = Number(res.headers.get('content-length') || '0');
      if (lenHeader > MAX_CSV_FILE_BYTES) {
        setErrorMsg('Remote CSV exceeds the 50 MB browser limit.');
        return;
      }
      const text = await res.text();
      if (!text.trim() || text.length > MAX_CSV_FILE_BYTES) {
        setErrorMsg('Remote CSV is empty or exceeds the 50 MB browser limit.');
        return;
      }
      if (text.trimStart().startsWith('<!doctype html') || text.trimStart().startsWith('<html')) {
        setErrorMsg(
          'Link returned an HTML sign-in page instead of CSV. In Google Sheets, go to File → Share → Publish to web → CSV and paste that link.'
        );
        return;
      }
      const fetchedFile = new File([text], urlCheck.suggestedName, { type: 'text/csv' });
      await inspectAndSelectFiles([fetchedFile]);
    } catch {
      setErrorMsg(
        'Could not fetch remote CSV URL (check CORS or public sharing permissions; Google Sheets requires Publish to web → CSV).'
      );
    } finally {
      setIsFetchingUrl(false);
    }
  };

  const handleRunTriage = async () => {
    if (!selectedFiles.length) {
      setErrorMsg('Drop or select at least one PhilGEPS 1.5 or mPhilGEPS CSV export');
      return;
    }
    if (hasSchemaError) {
      setErrorMsg('Resolve the missing required columns flagged below before running triage.');
      return;
    }
    setIsRunning(true);
    setTriageProgress(null);
    setErrorMsg(null);
    try {
      const result = await runBrowserTriage(
        selectedFiles,
        {
          preset: currentPreset,
          minAbcPhp: minAbc,
          maxAbcPhp: maxAbc,
          minBusinessDaysBuffer: minBuffer,
          asOfDate,
          historicalReplayMode: historicalReplay,
        },
        (progress) => setTriageProgress(progress)
      );
      onBundleProduced(result);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse CSV file');
    } finally {
      setIsRunning(false);
      setTriageProgress(null);
    }
  };

  return (
    <section className="panel panel-pad" aria-label="In-browser PhilGEPS CSV triage">
      <div className="panel-head">
        <div>
          <h2 className="panel-title">Run triage on your own PhilGEPS CSV exports</h2>
          <p className="panel-sub">
            Processed locally in your browser (up to 50 MB/file, 100 MB combined); files never leave
            your machine
          </p>
        </div>
        {isCustomUpload ? (
          <button type="button" className="btn btn-secondary" onClick={onResetDemo}>
            <RotateCcw size={16} strokeWidth={1.5} />
            Restore Q3 2026 dataset
          </button>
        ) : null}
      </div>

      <div className="upload-layout">
        <div>
          <input
            ref={fileInputRef}
            id="csv-file-input"
            type="file"
            accept=".csv,text/csv"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => handleFilesAdded(e.target.files)}
          />
          <div
            role="button"
            tabIndex={0}
            className={`dropzone ${dragging ? 'dragging' : ''}`}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleFilesAdded(e.dataTransfer.files);
            }}
          >
            <Upload size={16} strokeWidth={1.5} style={{ color: 'var(--ink-secondary)' }} />
            <div className="dropzone-title">
              Drop PhilGEPS 1.5 or mPhilGEPS CSV files, or click to select
            </div>
            <div className="dropzone-sub">
              Auto-detects 47-col and 45-col schemas &middot; Normalizes dates to Asia/Manila
            </div>
            {selectedFiles.length > 0 ? (
              <div className="file-list">
                {selectedFiles.map((f) => (
                  <span key={f.name} className="file-chip">
                    <FileSpreadsheet size={16} strokeWidth={1.5} />
                    {f.name} ({(f.size / (1024 * 1024)).toFixed(2)} MB)
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          {inspections.length > 0 ? (
            <div id="csv-schema-diagnostics" className="schema-check-list" role="status">
              {inspections.map((item) => (
                <div
                  key={item.fileName}
                  className={`schema-check-item ${item.ok ? 'ok' : 'err'}`}
                >
                  {item.ok ? (
                    <CheckCircle2 size={15} strokeWidth={1.6} style={{ flexShrink: 0, marginTop: 1 }} />
                  ) : (
                    <AlertCircle size={15} strokeWidth={1.6} style={{ flexShrink: 0, marginTop: 1 }} />
                  )}
                  <div>
                    <div>
                      <strong>{item.fileName}</strong> &middot;{' '}
                      {item.ok
                        ? `${item.detectedPortal} schema verified (${item.headerCount} columns)`
                        : 'Schema drift / missing columns'}
                    </div>
                    {!item.ok ? (
                      <div className="schema-missing-detail">
                        Missing: {item.missingRequiredColumns.join(', ')}
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          <div className="remote-feed-bar">
            <label htmlFor="remote-csv-url" className="remote-feed-label">
              Or load from a published Google Sheet / HTTPS CSV link
            </label>
            <div className="remote-feed-row">
              <input
                id="remote-csv-url"
                type="url"
                className="input"
                placeholder="https://docs.google.com/spreadsheets/d/..."
                value={remoteUrl}
                onChange={(e) => setRemoteUrl(e.target.value)}
              />
              <button
                id="fetch-remote-csv-btn"
                type="button"
                className="btn btn-secondary"
                disabled={isFetchingUrl || !remoteUrl.trim()}
                onClick={handleFetchRemoteCsv}
              >
                <Link2 size={16} strokeWidth={1.5} />
                {isFetchingUrl ? 'Loading' : 'Load link'}
              </button>
            </div>
            <p className="remote-feed-hint">
              Google Sheets: File &rarr; Share &rarr; Publish to web &rarr; Comma-separated values (.csv)
            </p>
          </div>

          {errorMsg ? <div className="error-box">{errorMsg}</div> : null}
        </div>

        <div className="form-grid">
          <div className="field full">
            <label htmlFor="preset-select">Supplier vertical</label>
            <select
              id="preset-select"
              className="select"
              value={presetId}
              onChange={(e) => handlePresetChange(e.target.value)}
            >
              {VERTICAL_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="min-abc-input">Minimum budget (PHP)</label>
            <input
              id="min-abc-input"
              type="number"
              className="input mono"
              step={50000}
              min={0}
              value={minAbc}
              onChange={(e) => setMinAbc(Number(e.target.value))}
            />
          </div>

          <div className="field">
            <label htmlFor="max-abc-input">Maximum budget (PHP)</label>
            <input
              id="max-abc-input"
              type="number"
              className="input mono"
              step={500000}
              min={0}
              value={maxAbc}
              onChange={(e) => setMaxAbc(Number(e.target.value))}
            />
          </div>

          <div className="field">
            <label htmlFor="asof-date-input">As-of date (Asia/Manila)</label>
            <input
              id="asof-date-input"
              type="date"
              className="input mono"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="buffer-days-input">Lead-time buffer (business days)</label>
            <input
              id="buffer-days-input"
              type="number"
              className="input mono"
              min={0}
              max={15}
              value={minBuffer}
              onChange={(e) => setMinBuffer(Number(e.target.value))}
            />
          </div>

          <div className="field full">
            <label className="check-row">
              <input
                id="replay-mode-toggle"
                type="checkbox"
                checked={historicalReplay}
                onChange={(e) => setHistoricalReplay(e.target.checked)}
              />
              Historical archive replay (evaluate quarterly CSVs by publish &le; as-of &le; closing)
            </label>
          </div>

          <div className="field full">
            <button
              id="run-browser-triage-btn"
              type="button"
              className="btn btn-primary"
              disabled={isRunning || selectedFiles.length === 0 || hasSchemaError}
              onClick={handleRunTriage}
              style={{ justifyContent: 'center' }}
            >
              <Play size={16} strokeWidth={1.5} />
              {isRunning
                ? triageProgress
                  ? `Processing file ${triageProgress.fileIndex}/${triageProgress.totalFiles} (${triageProgress.rowsProcessed.toLocaleString()} rows)`
                  : 'Running triage...'
                : 'Run deterministic triage'}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
