import { useRef, useState } from 'react';
import { FileSpreadsheet, Play, RotateCcw, Upload } from 'lucide-react';
import type { PipelineMetrics, TriageBundle } from '../types';
import { VERTICAL_PRESETS } from '../lib/presets';
import { runBrowserTriage } from '../lib/philgepsEngine';

function formatWholePhp(amount: number): string {
  return `₱${Math.round(amount).toLocaleString('en-PH')}`;
}

interface AnalyticsViewProps {
  metrics: PipelineMetrics;
}

export function AnalyticsView({ metrics }: AnalyticsViewProps) {
  const maxAgencyAbc = Math.max(...metrics.top_agencies.map((a) => a.total_abc_php), 1);

  return (
    <div>
      {/* Asymmetric 2fr : 1fr editorial pair — one dominant chart beside a narrower ledger */}
      <div className="editorial-grid">
        <section className="panel panel-pad">
          <div className="panel-head">
            <div>
              <h2 className="panel-title">Top procuring agencies</h2>
              <p className="panel-sub">Qualified pipeline budget in PHP</p>
            </div>
            <span className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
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
                      background: idx === 0 ? 'var(--accent)' : '#a3a3a3',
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
              <span className="ledger-row-val" style={{ color: 'var(--accent)' }}>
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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handlePresetChange = (nextId: string) => {
    setPresetId(nextId);
    const next = VERTICAL_PRESETS.find((p) => p.id === nextId);
    if (next) {
      setMinAbc(next.minAbcPhp);
      setMaxAbc(next.maxAbcPhp);
      setMinBuffer(next.minBusinessDaysBuffer);
    }
  };

  const handleFilesAdded = (fileList: FileList | null) => {
    if (!fileList) return;
    const csvs = Array.from(fileList).filter((f) => f.name.toLowerCase().endsWith('.csv'));
    if (!csvs.length) {
      setErrorMsg('Select .csv exports from PhilGEPS 1.5 or mPhilGEPS');
      return;
    }
    setErrorMsg(null);
    setSelectedFiles(csvs);
  };

  const handleRunTriage = async () => {
    if (!selectedFiles.length) {
      setErrorMsg('Drop or select at least one PhilGEPS 1.5 or mPhilGEPS CSV export');
      return;
    }
    setIsRunning(true);
    setErrorMsg(null);
    try {
      const result = await runBrowserTriage(selectedFiles, {
        preset: currentPreset,
        minAbcPhp: minAbc,
        maxAbcPhp: maxAbc,
        minBusinessDaysBuffer: minBuffer,
        asOfDate,
        historicalReplayMode: historicalReplay,
      });
      onBundleProduced(result);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse CSV file');
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <section className="panel panel-pad" aria-label="In-browser PhilGEPS CSV triage">
      <div className="panel-head">
        <div>
          <h2 className="panel-title">Run triage on your own PhilGEPS CSV exports</h2>
          <p className="panel-sub">
            Processed locally in your browser with no file upload limit; files never leave your
            machine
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
              disabled={isRunning || selectedFiles.length === 0}
              onClick={handleRunTriage}
              style={{ justifyContent: 'center' }}
            >
              <Play size={16} strokeWidth={1.5} />
              {isRunning ? 'Running triage' : 'Run deterministic triage'}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
