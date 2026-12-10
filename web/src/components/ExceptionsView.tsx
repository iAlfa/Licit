import { useDeferredValue, useMemo, useState } from 'react';
import { Download, HelpCircle, Search, X } from 'lucide-react';
import type { ExceptionRecord, PipelineMetrics } from '../types';
import { EXCEPTION_META } from '../lib/presets';
import { triggerCsvDownload } from '../lib/philgepsEngine';

type ExceptionColKey = 'code' | 'source' | 'refId' | 'entity' | 'budgetClose' | 'reason';

const EXCEPTIONS_COL_HELP: Array<{ key: ExceptionColKey; label: string; help: string }> = [
  {
    key: 'code',
    label: 'Exception code',
    help: 'Deterministic quarantine rule triggered during intake (e.g., PAST_CLOSING_DATE, INVALID_REFERENCE_ID, CANCELLED_OR_FAILED_NOTICE).',
  },
  {
    key: 'source',
    label: 'Source row',
    help: 'Origin portal schema (PhilGEPS 1.5 or mPhilGEPS) and exact CSV line number for audit tracing.',
  },
  {
    key: 'refId',
    label: 'Ref ID',
    help: "Raw Bid Reference No. as exported in the CSV (PhilGEPS 1.5 often writes '0' on AMP award-only lines).",
  },
  {
    key: 'entity',
    label: 'Procuring entity & title',
    help: 'Government buyer and raw tender notice text preserved unmodified for exception review.',
  },
  {
    key: 'budgetClose',
    label: 'Raw budget & closing',
    help: 'Unmodified ABC string and Closing Date string straight from the CSV before validation.',
  },
  {
    key: 'reason',
    label: 'Reason',
    help: 'Human-readable audit note explaining why this row was isolated instead of entering the active bid queue.',
  },
];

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
  const [activeColHelp, setActiveColHelp] = useState<ExceptionColKey | null>(null);
  const deferredSearch = useDeferredValue(searchQuery);

  const breakdownEntries = useMemo(
    () => Object.entries(metrics.exception_breakdown).sort((a, b) => b[1] - a[1]),
    [metrics.exception_breakdown]
  );
  const maxCount = Math.max(...breakdownEntries.map(([, c]) => c), 1);

  const filteredPreview = useMemo(() => {
    const tokens = deferredSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return exceptionsPreview.filter((e) => {
      if (selectedCode !== 'ALL' && e.exception_code !== selectedCode) return false;
      if (tokens.length > 0) {
        const hay =
          `${e.bid_reference_no} ${e.exception_code} ${e.exception_reason} ${e.procuring_entity} ${e.notice_title} ${e.source_system}`.toLowerCase();
        if (!tokens.every((tok) => hay.includes(tok))) return false;
      }
      return true;
    });
  }, [exceptionsPreview, selectedCode, deferredSearch]);

  return (
    <div>
      <section className="panel panel-pad" style={{ marginBottom: 16 }}>
        <div className="panel-head">
          <div>
            <h2 className="panel-title">Filter breakdown</h2>
            <p className="panel-sub">
              Closed, award-only, and invalid CSV lines kept out of your active queue, logged by source row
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
              Export filtered log ({totalExceptionsCount.toLocaleString('en-PH')})
            </button>
          ) : (
            <a
              id="download-verified-exceptions"
              href="/downloads/exceptions_log.csv"
              download="exceptions_log.csv"
              className="btn btn-secondary"
            >
              <Download size={16} strokeWidth={1.5} />
              Download filtered log ({totalExceptionsCount.toLocaleString('en-PH')})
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
                  {count.toLocaleString('en-PH')}{' '}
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
                All exception codes ({totalExceptionsCount.toLocaleString('en-PH')})
              </option>
              {breakdownEntries.map(([code, cnt]) => (
                <option key={code} value={code}>
                  {code} ({cnt.toLocaleString('en-PH')})
                </option>
              ))}
            </select>
            <div className="table-search-box">
              <Search size={14} strokeWidth={1.6} className="table-search-icon" />
              <input
                id="exceptions-search-input"
                type="text"
                className="table-search-input"
                placeholder="Search ref ID, agency, reason…"
                aria-label="Search exception rows"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery ? (
                <button
                  id="exceptions-search-clear"
                  type="button"
                  className="table-search-clear"
                  aria-label="Clear exceptions search"
                  onClick={() => setSearchQuery('')}
                >
                  <X size={13} strokeWidth={1.6} />
                </button>
              ) : (
                <kbd className="table-search-keycap" aria-hidden="true">
                  /
                </kbd>
              )}
            </div>
          </div>
          <span className="cell-meta" style={{ marginTop: 0 }}>
            Showing {filteredPreview.length} preview rows
          </span>
        </div>

        {activeColHelp ? (
          <div id="exceptions-column-guide" className="column-guide-bar" role="note">
            <span>
              <strong>
                {EXCEPTIONS_COL_HELP.find((c) => c.key === activeColHelp)?.label}:
              </strong>{' '}
              {EXCEPTIONS_COL_HELP.find((c) => c.key === activeColHelp)?.help}
            </span>
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              aria-label="Close exception column explanation"
              onClick={() => setActiveColHelp(null)}
            >
              <X size={14} strokeWidth={1.5} />
            </button>
          </div>
        ) : null}

        {filteredPreview.length === 0 ? (
          <div className="empty-state">No preview exception rows match the active filter</div>
        ) : (
          <div className="table-scroll">
            <table className="docket-table">
              <thead>
                <tr>
                  {EXCEPTIONS_COL_HELP.map((col) => {
                    const isActive = activeColHelp === col.key;
                    return (
                      <th key={col.key}>
                        <button
                          id={`exc-col-help-${col.key}`}
                          type="button"
                          className={`th-help-btn ${isActive ? 'active' : ''}`}
                          title={col.help}
                          aria-expanded={isActive}
                          aria-label={`${col.label}: ${col.help}`}
                          onClick={() =>
                            setActiveColHelp((prev) => (prev === col.key ? null : col.key))
                          }
                        >
                          <span>{col.label}</span>
                          <HelpCircle size={12} strokeWidth={1.7} />
                        </button>
                      </th>
                    );
                  })}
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
                      <div className="cell-meta mono">Row {exc.row_number.toLocaleString('en-PH')}</div>
                    </td>
                    <td>
                      <span className="ref-code" translate="no">{exc.bid_reference_no || '(blank)'}</span>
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
            <span className="mono">{totalExceptionsCount.toLocaleString('en-PH')}</span> filtered rows
          </span>
          <span>Full CSV audit trail available via exceptions_log.csv download</span>
        </div>
      </section>
    </div>
  );
}
