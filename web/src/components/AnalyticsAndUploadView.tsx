import { useRef, useState } from 'react';
import { FileSpreadsheet, Play, RotateCcw, Upload } from 'lucide-react';
import type { PipelineMetrics, TriageBundle } from '../types';
import { VERTICAL_PRESETS, formatPhp, formatPhpCompact } from '../lib/presets';
import { runBrowserTriage } from '../lib/philgepsEngine';

interface AnalyticsAndUploadViewProps {
  metrics: PipelineMetrics;
  isCustomUpload?: boolean;
  onBundleProduced: (bundle: TriageBundle) => void;
  onResetDemo: () => void;
}

export function AnalyticsAndUploadView({
  metrics,
  isCustomUpload,
  onBundleProduced,
  onResetDemo,
}: AnalyticsAndUploadViewProps) {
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
      setErrorMsg('Please select .csv exports from PhilGEPS 1.5 or mPhilGEPS.');
      return;
    }
    setErrorMsg(null);
    setSelectedFiles(csvs);
  };

  const handleRunTriage = async () => {
    if (!selectedFiles.length) {
      setErrorMsg('Drop or select at least one PhilGEPS 1.5 or mPhilGEPS CSV export first.');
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
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse CSV file.');
    } finally {
      setIsRunning(false);
    }
  };

  const activeTotal = Math.max(metrics.qualified_tenders, 1);
  const maxAgencyAbc = Math.max(...metrics.top_agencies.map((a) => a.total_abc_php), 1);

  return (
    <div>
      {/* Live Client-Side CSV Drop-In Workbench */}
      <section className="panel panel-pad upload-panel" aria-label="Live PhilGEPS CSV Drop-In Triage">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Live PhilGEPS CSV Drop-In Engine (100% In-Browser)</h2>
            <p className="panel-sub">
              Drop any official PhilGEPS 1.5 or mPhilGEPS CSV export (even 50+ MB files — bypasses
              serverless upload caps; data never leaves your browser).
            </p>
          </div>
          {isCustomUpload ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onResetDemo}>
              <RotateCcw size={14} />
              Restore Verified 2026 Q3 Dataset
            </button>
          ) : null}
        </div>

        <div className="upload-grid">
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
              <Upload size={24} style={{ color: 'var(--brand-primary)' }} />
              <div className="dropzone-title">
                Drop PhilGEPS 1.5 or mPhilGEPS CSV files here, or click to browse
              </div>
              <div className="dropzone-sub">
                Auto-detects both official 47-col &amp; 45-col schemas &middot; Normalizes dates to
                Asia/Manila (PHT) &middot; Quarantines dirty records
              </div>
              {selectedFiles.length > 0 ? (
                <div className="file-list">
                  {selectedFiles.map((f) => (
                    <span key={f.name} className="file-pill">
                      <FileSpreadsheet size={13} />
                      {f.name} ({(f.size / (1024 * 1024)).toFixed(2)} MB)
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
            {errorMsg ? <div className="error-banner">{errorMsg}</div> : null}
          </div>

          <div className="config-form">
            <div className="field full">
              <label htmlFor="preset-select">Supplier Vertical Preset</label>
              <select
                id="preset-select"
                className="select"
                value={presetId}
                onChange={(e) => handlePresetChange(e.target.value)}
              >
                {VERTICAL_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} — {p.description}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="min-abc-input">Min ABC (PHP)</label>
              <input
                id="min-abc-input"
                type="number"
                className="input"
                step={50000}
                min={0}
                value={minAbc}
                onChange={(e) => setMinAbc(Number(e.target.value))}
              />
            </div>

            <div className="field">
              <label htmlFor="max-abc-input">Max ABC (PHP)</label>
              <input
                id="max-abc-input"
                type="number"
                className="input"
                step={500000}
                min={0}
                value={maxAbc}
                onChange={(e) => setMaxAbc(Number(e.target.value))}
              />
            </div>

            <div className="field">
              <label htmlFor="asof-date-input">As-Of Date (Asia/Manila)</label>
              <input
                id="asof-date-input"
                type="date"
                className="input"
                value={asOfDate}
                onChange={(e) => setAsOfDate(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="buffer-days-input">Min Lead-Time Buffer (Biz Days)</label>
              <input
                id="buffer-days-input"
                type="number"
                className="input"
                min={0}
                max={15}
                value={minBuffer}
                onChange={(e) => setMinBuffer(Number(e.target.value))}
              />
            </div>

            <div className="field full">
              <label className="checkbox-row" style={{ textTransform: 'none', letterSpacing: 0 }}>
                <input
                  id="replay-mode-toggle"
                  type="checkbox"
                  checked={historicalReplay}
                  onChange={(e) => setHistoricalReplay(e.target.checked)}
                />
                Historical archive replay mode (evaluate quarterly CSV exports strictly by publish
                &le; as-of &le; closing)
              </label>
            </div>

            <div className="field full" style={{ marginTop: 4 }}>
              <button
                id="run-browser-triage-btn"
                type="button"
                className="btn btn-primary"
                disabled={isRunning || selectedFiles.length === 0}
                onClick={handleRunTriage}
                style={{ justifyContent: 'center' }}
              >
                <Play size={14} />
                {isRunning ? 'Running Deterministic Triage...' : 'Run Deterministic Triage'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Executive Analytics Grid */}
      <div className="grid-2">
        <section className="panel panel-pad">
          <div className="panel-header">
            <h2 className="panel-title">SLA Urgency Breakdown</h2>
            <span className="panel-sub">Philippine business days remaining</span>
          </div>

          {(
            [
              ['CRITICAL', '≤ 3 biz days', 'var(--sla-critical-bar)'],
              ['HIGH', '4–7 biz days', 'var(--sla-high-bar)'],
              ['STANDARD', '> 7 biz days', 'var(--sla-std-bar)'],
            ] as const
          ).map(([tier, rule, color]) => {
            const cnt = metrics.sla_breakdown[tier];
            const abc = metrics.sla_abc_breakdown[tier];
            const pct = (cnt / activeTotal) * 100;
            return (
              <div className="bar-row" key={tier}>
                <div className="bar-meta">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className={`sla-pill sla-${tier}`}>{tier}</span>
                    <span className="cell-secondary" style={{ marginTop: 0 }}>
                      {rule}
                    </span>
                  </div>
                  <div className="bar-value">
                    <strong>{cnt.toLocaleString()} bids</strong> ({formatPhpCompact(abc)})
                  </div>
                </div>
                <div className="bar-track">
                  <div
                    className="bar-fill"
                    style={{ width: `${Math.max(pct, cnt > 0 ? 2 : 0)}%`, background: color }}
                  />
                </div>
              </div>
            );
          })}

          <div
            style={{
              marginTop: 14,
              padding: '10px 12px',
              background: 'var(--bg-subtle)',
              borderRadius: 'var(--radius-sm)',
              fontSize: 12.5,
              color: 'var(--ink-secondary)',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <span className="sla-pill sla-EXPIRED">EXPIRED</span>
            <span>
              <strong>{metrics.sla_breakdown.EXPIRED.toLocaleString()}</strong> past-closing rows
              quarantined to <span className="code-chip">exceptions_log.csv</span>
            </span>
          </div>
        </section>

        <section className="panel panel-pad">
          <div className="panel-header">
            <h2 className="panel-title">Top Procuring Agencies</h2>
            <span className="panel-sub">Ranked by Qualified Pipeline ABC</span>
          </div>

          {metrics.top_agencies.length === 0 ? (
            <div className="empty-state">No qualified bids in current run.</div>
          ) : (
            metrics.top_agencies.slice(0, 6).map((ag) => (
              <div className="bar-row" key={ag.agency}>
                <div className="bar-meta">
                  <span className="bar-label" title={ag.agency}>
                    {ag.agency}
                  </span>
                  <span className="bar-value">
                    <strong>{formatPhpCompact(ag.total_abc_php)}</strong> ({ag.qualified_bids} bid
                    {ag.qualified_bids === 1 ? '' : 's'})
                  </span>
                </div>
                <div className="bar-track">
                  <div
                    className="bar-fill"
                    style={{
                      width: `${Math.max((ag.total_abc_php / maxAgencyAbc) * 100, 3)}%`,
                      background: 'var(--brand-primary)',
                    }}
                  />
                </div>
              </div>
            ))
          )}
        </section>
      </div>

      <div className="grid-2">
        <section className="panel panel-pad">
          <div className="panel-header">
            <h2 className="panel-title">Reconciliation &amp; Disqualification Funnel</h2>
            <span className="panel-sub">Tender-grain deduplication audit</span>
          </div>
          <div className="funnel-grid">
            <div className="funnel-box">
              <div className="f-label">Future-Excluded</div>
              <div className="f-val">{metrics.future_published_excluded_rows.toLocaleString()}</div>
            </div>
            <div className="funnel-box">
              <div className="f-label">Line Items Rolled Up</div>
              <div className="f-val">{metrics.rolled_up_line_items.toLocaleString()}</div>
            </div>
            <div className="funnel-box">
              <div className="f-label">Lead-Time Blocked</div>
              <div className="f-val">{metrics.insufficient_lead_time_tenders.toLocaleString()}</div>
            </div>
          </div>

          <table className="data-table">
            <thead>
              <tr>
                <th>Disqualification Reason</th>
                <th className="num">Open Tenders</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(metrics.disqualification_breakdown).map(([reason, cnt]) => (
                <tr key={reason}>
                  <td>
                    <span className="code-chip">{reason}</span>
                  </td>
                  <td className="num cell-primary">{cnt.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="panel panel-pad">
          <div className="panel-header">
            <h2 className="panel-title">Regional Pipeline Coverage</h2>
            <span className="panel-sub">Normalized Philippine regions</span>
          </div>
          <table className="data-table">
            <thead>
              <tr>
                <th>Region</th>
                <th className="num">Qualified Bids</th>
                <th className="num">Qualified ABC (PHP)</th>
              </tr>
            </thead>
            <tbody>
              {metrics.region_breakdown.map((r) => (
                <tr key={r.region}>
                  <td className="cell-primary">{r.region}</td>
                  <td className="num">{r.qualified_bids.toLocaleString()}</td>
                  <td className="num cell-primary">{formatPhp(r.total_abc_php)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}
