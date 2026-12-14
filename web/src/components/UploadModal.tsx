import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  Link2,
  Play,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import type { LiveRulesConfig, TriageBundle } from '../types';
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
import { ProcessingOverlay } from './ProcessingOverlay';

interface UploadModalProps {
  open: boolean;
  isCustomUpload?: boolean;
  currentRules: LiveRulesConfig;
  onClose: () => void;
  onBundleProduced: (bundle: TriageBundle, nextRules: LiveRulesConfig) => void;
  onResetDemo: () => void;
}

export function UploadModal({
  open,
  isCustomUpload,
  currentRules,
  onClose,
  onBundleProduced,
  onResetDemo,
}: UploadModalProps) {
  const modalRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);

  const [presetId, setPresetId] = useState<string>(currentRules.presetId);
  const currentPreset = VERTICAL_PRESETS.find((p) => p.id === presetId) ?? VERTICAL_PRESETS[0];

  const [minAbc, setMinAbc] = useState<number>(currentRules.minAbcPhp);
  const [maxAbc, setMaxAbc] = useState<number>(currentRules.maxAbcPhp);
  const [minBuffer, setMinBuffer] = useState<number>(currentRules.minBusinessDaysBuffer);
  const [maxSlccInput, setMaxSlccInput] = useState<string>(
    currentRules.maxSlccPhp !== null ? String(currentRules.maxSlccPhp) : ''
  );
  const [asOfDate, setAsOfDate] = useState<string>('2026-07-15');
  const [historicalReplay, setHistoricalReplay] = useState<boolean>(true);
  const [isRunning, setIsRunning] = useState(false);
  const [triageProgress, setTriageProgress] = useState<BrowserTriageProgress | null>(null);
  const [inspections, setInspections] = useState<CsvSchemaInspection[]>([]);
  const [remoteUrl, setRemoteUrl] = useState('');
  const [isFetchingUrl, setIsFetchingUrl] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const prevActive = document.activeElement as HTMLElement | null;
    modalRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isRunning && !isFetchingUrl) {
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !modalRef.current) return;
      const focusable = modalRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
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
      prevActive?.focus?.();
    };
  }, [open, isRunning, isFetchingUrl, onClose]);

  if (!open) return null;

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
    const parsedSlcc = maxSlccInput.trim() ? Number(maxSlccInput.replace(/,/g, '')) : null;
    const validSlcc =
      parsedSlcc !== null && Number.isFinite(parsedSlcc) && parsedSlcc > 0 ? parsedSlcc : null;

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
      onBundleProduced(result, {
        ...currentRules,
        presetId,
        minAbcPhp: minAbc,
        maxAbcPhp: maxAbc,
        minBusinessDaysBuffer: minBuffer,
        maxSlccPhp: validSlcc,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse CSV file');
    } finally {
      setIsRunning(false);
      setTriageProgress(null);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isRunning && !isFetchingUrl) onClose();
      }}
    >
      <div
        ref={modalRef}
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="upload-modal-title"
        tabIndex={-1}
      >
        <div className="modal-head">
          <div>
            <h2 id="upload-modal-title" className="modal-title">
              Upload PhilGEPS CSV
            </h2>
            <p className="modal-sub">
              Runs 100% locally in your browser (up to 50 MB/file) &middot; PhilGEPS 1.5 &amp; mPhilGEPS
            </p>
          </div>
          <div className="modal-head-actions">
            {isCustomUpload ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  onResetDemo();
                  onClose();
                }}
              >
                <RotateCcw size={14} strokeWidth={1.5} />
                Restore Q3 2026 sample
              </button>
            ) : null}
            <button
              id="close-upload-modal-btn"
              type="button"
              className="btn btn-quiet btn-sm"
              aria-label="Close upload modal"
              disabled={isRunning || isFetchingUrl}
              onClick={onClose}
            >
              <X size={16} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          <div className="upload-modal-grid">
            <div className="upload-modal-col">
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
                <Upload size={18} strokeWidth={1.6} style={{ color: 'var(--ink-primary)' }} />
                <div className="dropzone-title">
                  Drop PhilGEPS 1.5 or mPhilGEPS CSVs, or click to browse
                </div>
                <div className="dropzone-sub">
                  Auto-detects 47-col &amp; 45-col schemas &middot; Normalizes to Asia/Manila
                </div>
                {selectedFiles.length > 0 ? (
                  <div className="file-list">
                    {selectedFiles.map((f) => (
                      <span key={f.name} className="file-chip">
                        <FileSpreadsheet size={14} strokeWidth={1.5} />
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
                            ? `${item.detectedPortal} schema verified (${item.headerCount} cols)`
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
                  Or load from published Google Sheet / HTTPS CSV URL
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
                    <Link2 size={15} strokeWidth={1.5} />
                    {isFetchingUrl ? 'Loading' : 'Load link'}
                  </button>
                </div>
                <p className="remote-feed-hint">
                  Google Sheets: File &rarr; Share &rarr; Publish to web &rarr; CSV
                </p>
              </div>

              {errorMsg ? <div className="error-box">{errorMsg}</div> : null}
            </div>

            <div className="upload-modal-col">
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
                  <label htmlFor="min-abc-input">Min budget (PHP)</label>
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
                  <label htmlFor="max-abc-input">Max budget (PHP)</label>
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
                  <label htmlFor="slcc-ceiling-input">Largest SLCC (PHP, opt.)</label>
                  <input
                    id="slcc-ceiling-input"
                    type="number"
                    className="input mono"
                    placeholder="e.g. 5000000"
                    min={0}
                    step={100000}
                    value={maxSlccInput}
                    onChange={(e) => setMaxSlccInput(e.target.value)}
                  />
                </div>

                <div className="field">
                  <label htmlFor="buffer-days-input">Lead-time buffer (days)</label>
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
                  <label htmlFor="asof-date-input">As-of date (Asia/Manila)</label>
                  <input
                    id="asof-date-input"
                    type="date"
                    className="input mono"
                    value={asOfDate}
                    onChange={(e) => setAsOfDate(e.target.value)}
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
                    Historical archive replay (evaluate by publish &le; as-of &le; closing)
                  </label>
                </div>

                <div className="field full">
                  <button
                    id="run-browser-triage-btn"
                    type="button"
                    className="btn btn-dark-cta"
                    disabled={isRunning || selectedFiles.length === 0 || hasSchemaError}
                    onClick={handleRunTriage}
                  >
                    <Play size={15} strokeWidth={1.75} />
                    {isRunning
                      ? triageProgress
                        ? `Processing ${triageProgress.rowsProcessed.toLocaleString('en-PH')} rows…`
                        : 'Running triage…'
                      : 'Run triage'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <ProcessingOverlay
        visible={isRunning || isFetchingUrl}
        mode={isFetchingUrl ? 'sheet' : 'csv'}
        progress={triageProgress}
      />
    </div>
  );
}
