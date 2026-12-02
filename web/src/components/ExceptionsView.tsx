import { useDeferredValue, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import type { ExceptionRecord, PipelineMetrics } from '../types';
import { EXCEPTION_META } from '../lib/presets';
import { triggerCsvDownload } from '../lib/philgepsEngine';

interface ExceptionsViewProps {
  metrics: PipelineMetrics;
  exceptionsPreview: ExceptionRecord[];
  allExceptions?: ExceptionRecord[];
  totalExceptionsCount: number;
  isCustomUpload?: boolean;
  globalSearch: string;
}

export function ExceptionsView({
  metrics,
  exceptionsPreview,
  allExceptions,
  totalExceptionsCount,
  isCustomUpload,
  globalSearch,
}: ExceptionsViewProps) {
  const [selectedCode, setSelectedCode] = useState<string>('ALL');
  const deferredSearch = useDeferredValue(globalSearch);

  const breakdownEntries = useMemo(
    () => Object.entries(metrics.exception_breakdown).sort((a, b) => b[1] - a[1]),
    [metrics.exception_breakdown]
  );
  const maxCount = Math.max(...breakdownEntries.map(([, c]) => c), 1);

  const filteredPreview = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return exceptionsPreview.filter((e) => {
      if (selectedCode !== 'ALL' && e.exception_code !== selectedCode) return false;
      if (q) {
        const hay =
          `${e.bid_reference_no} ${e.exception_code} ${e.exception_reason} ${e.procuring_entity} ${e.notice_title} ${e.source_file}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [exceptionsPreview, selectedCode, deferredSearch]);

  return (
    <div>
      <section className="panel panel-pad" style={{ marginBottom: 16 }}>
        <div className="panel-head">
          <div>
            <h2 className="panel-title">Quarantine breakdown</h2>
            <p className="panel-sub">
              Every rejected row is isolated with its source CSV line number and failure code
            </p>
          </div>
          {isCustomUpload && allExceptions ? (
            <button
              id="download-custom-exceptions"
              type="button"
              className="btn btn-secondary"
              onClick={() => triggerCsvDownload(allExceptions, 'exceptions_log.csv')}
            >
              <Download size={16} strokeWidth={1.5} />
              Export exceptions ({totalExceptionsCount.toLocaleString()})
            </button>
          ) : (
            <a
              id="download-verified-exceptions"
              href="/downloads/exceptions_log.csv"
              download="exceptions_log.csv"
              className="btn btn-secondary"
            >
              <Download size={16} strokeWidth={1.5} />
              Download exceptions ({totalExceptionsCount.toLocaleString()})
            </a>
          )}
        </div>

        {breakdownEntries.length === 0 ? (
          <div className="empty-state">No data-quality exceptions detected in this run</div>
        ) : (
          breakdownEntries.map(([code, count], idx) => {
            const meta = EXCEPTION_META[code] ?? {
              label: code,
              risk: 'Quarantined by deterministic data contract',
            };
            const pct = (count / maxCount) * 100;
            const share =
              totalExceptionsCount > 0 ? ((count / totalExceptionsCount) * 100).toFixed(1) : '0.0';
            const isActive = selectedCode === code;
            return (
              <div
                key={code}
                className="chart-row"
                style={{ cursor: 'pointer' }}
                onClick={() => setSelectedCode((prev) => (prev === code ? 'ALL' : code))}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="chart-row-label">{meta.label}</span>
                    <span className="exc-tag">{code}</span>
                  </div>
                  <div className="cell-meta">{meta.risk.replace(/\.$/, '')}</div>
                </div>
                <div className="chart-row-val">
                  {count.toLocaleString()}{' '}
                  <span style={{ color: 'var(--ink-muted)' }}>({share}%)</span>
                </div>
                <div className="chart-track">
                  <div
                    className="chart-fill"
                    style={{
                      width: `${Math.max(pct, 1.5)}%`,
                      background: isActive
                        ? 'var(--ink-primary)'
                        : idx === 0
                          ? 'var(--sla-critical)'
                          : 'var(--bar-muted)',
                    }}
                  />
                </div>
              </div>
            );
          })
        )}
      </section>

      <section className="panel" aria-label="Exceptions audit ledger">
        <div className="toolbar">
          <div className="toolbar-group">
            <select
              id="exception-code-filter"
              aria-label="Filter by exception code"
              className="select"
              value={selectedCode}
              onChange={(e) => setSelectedCode(e.target.value)}
            >
              <option value="ALL">
                All exception codes ({totalExceptionsCount.toLocaleString()})
              </option>
              {breakdownEntries.map(([code, cnt]) => (
                <option key={code} value={code}>
                  {code} ({cnt.toLocaleString()})
                </option>
              ))}
            </select>
          </div>
          <span className="cell-meta" style={{ marginTop: 0 }}>
            Use sidebar Search to filter by ref ID, agency, or reason
          </span>
        </div>

        {filteredPreview.length === 0 ? (
          <div className="empty-state">No preview exception rows match the active filter</div>
        ) : (
          <div className="table-scroll">
            <table className="docket-table">
              <thead>
                <tr>
                  <th>Exception code</th>
                  <th>Source row</th>
                  <th>Ref ID</th>
                  <th>Procuring entity &amp; title</th>
                  <th>Raw budget &amp; closing</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {filteredPreview.slice(0, 120).map((exc) => (
                  <tr key={`${exc.source_file}-${exc.row_number}-${exc.exception_code}`}>
                    <td>
                      <span className="exc-tag">{exc.exception_code}</span>
                    </td>
                    <td>
                      <div className="cell-main">{exc.source_system}</div>
                      <div className="cell-meta mono">Row {exc.row_number.toLocaleString()}</div>
                    </td>
                    <td>
                      <span className="ref-code">{exc.bid_reference_no || '(blank)'}</span>
                    </td>
                    <td style={{ maxWidth: 280 }}>
                      <div className="cell-main">{exc.procuring_entity || '(missing)'}</div>
                      <div className="cell-meta title-clamp">
                        {exc.notice_title || '(missing title)'}
                      </div>
                    </td>
                    <td className="mono" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                      <div>ABC {exc.abc_raw || '—'}</div>
                      <div className="cell-meta">Close {exc.closing_date_raw || '—'}</div>
                    </td>
                    <td style={{ maxWidth: 320, fontSize: 12, color: 'var(--ink-secondary)' }}>
                      {exc.exception_reason.replace(/\.$/, '')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="table-foot">
          <span>
            Previewing <span className="mono">{Math.min(filteredPreview.length, 120)}</span> of{' '}
            <span className="mono">{totalExceptionsCount.toLocaleString()}</span> quarantined rows
          </span>
          <span>Full 100% audit trail available via exceptions_log.csv download</span>
        </div>
      </section>
    </div>
  );
}
