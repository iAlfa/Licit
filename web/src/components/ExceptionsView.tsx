import { useDeferredValue, useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import type { ExceptionRecord, PipelineMetrics } from '../types';
import { EXCEPTION_META } from '../lib/presets';
import { triggerCsvDownload } from '../lib/philgepsEngine';

interface ExceptionsViewProps {
  metrics: PipelineMetrics;
  exceptionsPreview: ExceptionRecord[];
  allExceptions?: ExceptionRecord[];
  totalExceptionsCount: number;
  isCustomUpload?: boolean;
}

export function ExceptionsView({
  metrics,
  exceptionsPreview,
  allExceptions,
  totalExceptionsCount,
  isCustomUpload,
}: ExceptionsViewProps) {
  const [selectedCode, setSelectedCode] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const deferredSearch = useDeferredValue(searchQuery);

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
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Why Records Are Quarantined (Zero Silent Drops)</h2>
            <p className="panel-sub">
              Click any exception class below to filter the audit log. Every rejected row retains
              its original CSV row number and raw values.
            </p>
          </div>
          {isCustomUpload && allExceptions ? (
            <button
              id="download-custom-exceptions"
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => triggerCsvDownload(allExceptions, 'exceptions_log.csv')}
            >
              <Download size={14} />
              Download Full exceptions_log.csv ({totalExceptionsCount.toLocaleString()})
            </button>
          ) : (
            <a
              id="download-verified-exceptions"
              href="/downloads/exceptions_log.csv"
              download="exceptions_log.csv"
              className="btn btn-secondary btn-sm"
            >
              <Download size={14} />
              Download Full exceptions_log.csv ({totalExceptionsCount.toLocaleString()})
            </a>
          )}
        </div>

        {breakdownEntries.length === 0 ? (
          <div className="empty-state">No data-quality exceptions detected in this dataset.</div>
        ) : (
          breakdownEntries.map(([code, count]) => {
            const meta = EXCEPTION_META[code] ?? {
              label: code,
              risk: 'Quarantined by deterministic data contract.',
            };
            const pct = (count / maxCount) * 100;
            const share =
              totalExceptionsCount > 0 ? ((count / totalExceptionsCount) * 100).toFixed(1) : '0.0';
            return (
              <div
                key={code}
                className="bar-row"
                style={{ cursor: 'pointer' }}
                onClick={() => setSelectedCode((prev) => (prev === code ? 'ALL' : code))}
              >
                <div className="bar-meta">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="exc-chip">{code}</span>
                    <span className="bar-label" style={{ maxWidth: 'none' }}>
                      {meta.label}
                    </span>
                  </div>
                  <div className="bar-value">
                    <strong>{count.toLocaleString()}</strong> row{count === 1 ? '' : 's'}{' '}
                    <span className="cell-secondary">({share}%)</span>
                  </div>
                </div>
                <div className="bar-track">
                  <div
                    className="bar-fill"
                    style={{
                      width: `${Math.max(pct, 1.5)}%`,
                      background:
                        selectedCode === code ? 'var(--ink-primary)' : 'var(--exc-bar)',
                    }}
                  />
                </div>
                <div className="cell-secondary">{meta.risk}</div>
              </div>
            );
          })
        )}
      </section>

      <section className="panel" aria-label="Exceptions Audit Log Table">
        <div className="filter-toolbar">
          <div className="filter-group">
            <select
              id="exception-code-filter"
              aria-label="Filter by Exception Code"
              className="select"
              value={selectedCode}
              onChange={(e) => setSelectedCode(e.target.value)}
            >
              <option value="ALL">All Exception Codes ({totalExceptionsCount.toLocaleString()})</option>
              {breakdownEntries.map(([code, cnt]) => (
                <option key={code} value={code}>
                  {code} ({cnt.toLocaleString()})
                </option>
              ))}
            </select>
          </div>
          <div className="search-wrap">
            <Search size={14} />
            <input
              id="exception-search"
              type="search"
              className="input search-input"
              placeholder="Search ref ID, agency, reason..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        {filteredPreview.length === 0 ? (
          <div className="empty-state">No preview exception rows match the current filter.</div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Exception Code</th>
                  <th>Source &amp; Row</th>
                  <th>Ref ID</th>
                  <th>Procuring Entity &amp; Title</th>
                  <th>Raw ABC / Closing</th>
                  <th>Failure Reason</th>
                </tr>
              </thead>
              <tbody>
                {filteredPreview.slice(0, 120).map((exc) => (
                  <tr key={`${exc.source_file}-${exc.row_number}-${exc.exception_code}`}>
                    <td>
                      <span className="exc-chip">{exc.exception_code}</span>
                    </td>
                    <td>
                      <div className="cell-primary">{exc.source_system}</div>
                      <div className="cell-secondary mono">Row #{exc.row_number.toLocaleString()}</div>
                    </td>
                    <td>
                      <span className="code-chip">{exc.bid_reference_no || '(blank)'}</span>
                    </td>
                    <td style={{ maxWidth: 280 }}>
                      <div className="cell-primary">{exc.procuring_entity || '(missing)'}</div>
                      <div className="cell-secondary title-clamp">
                        {exc.notice_title || '(missing title)'}
                      </div>
                    </td>
                    <td className="mono" style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>
                      <div>ABC: {exc.abc_raw || '(blank)'}</div>
                      <div className="cell-secondary">Close: {exc.closing_date_raw || '(blank)'}</div>
                    </td>
                    <td style={{ maxWidth: 320, fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                      {exc.exception_reason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="table-footer">
          <span>
            Showing representative preview ({Math.min(filteredPreview.length, 120)} rows) of{' '}
            <strong>{totalExceptionsCount.toLocaleString()}</strong> total quarantined records
          </span>
          <span>Use the Download button above to inspect the full 100% CSV audit log</span>
        </div>
      </section>
    </div>
  );
}
