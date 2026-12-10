import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Moon,
  SlidersHorizontal,
  Sun,
  Upload,
} from 'lucide-react';
import type { LiveRulesConfig, PipelineMetrics, QualifiedBid, ThemeMode, TriageBundle } from '../types';
import { VERTICAL_PRESETS } from '../lib/presets';
import { triageCompactOpenTenders } from '../lib/philgepsEngine';
import {
  compareBidsByDeadline,
  formatClosingTimestamp,
  formatCompactPhp,
  formatWholePhp,
  getUrgencyTone,
  smartCaseProcurementText,
} from '../lib/formatDisplay';

interface WelcomeViewProps {
  bundle: TriageBundle;
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
  initialSlccPhp: number | null;
  onSelectVertical: (rules: LiveRulesConfig) => void;
  onGoToUpload: () => void;
  className?: string;
}

function formatDocketDate(asOfPht: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(asOfPht);
  if (!m) return asOfPht;
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  return `${months[Number(m[2]) - 1] ?? m[2]} ${Number(m[3])}, ${m[1]}`;
}

export function WelcomeView({
  bundle,
  theme,
  onThemeChange,
  initialSlccPhp,
  onSelectVertical,
  onGoToUpload,
  className = '',
}: WelcomeViewProps) {
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [customMinAbc, setCustomMinAbc] = useState<string>('');
  const [customMaxAbc, setCustomMaxAbc] = useState<string>('');
  const [customSlcc, setCustomSlcc] = useState<string>(
    initialSlccPhp ? String(initialSlccPhp) : ''
  );
  const [previewPresetId, setPreviewPresetId] = useState<string>(VERTICAL_PRESETS[0].id);

  // Hover-intent: wait briefly before swapping the preview so fast pointer sweeps don't thrash it.
  const hoverTimer = useRef<number | null>(null);
  const previewOnHover = (id: string) => {
    if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => setPreviewPresetId(id), 90);
  };
  useEffect(
    () => () => {
      if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
    },
    []
  );

  const isDark =
    theme === 'dark' ||
    (theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const presetSummaries = useMemo(() => {
    const map = new Map<
      string,
      {
        metrics: PipelineMetrics;
        previewBids: QualifiedBid[];
        imminentCount: number;
        soonCount: number;
        laterCount: number;
      }
    >();
    if (!bundle.open_tenders?.length) return map;
    for (const preset of VERTICAL_PRESETS) {
      const minAbc =
        customMinAbc.trim() !== '' ? Math.max(0, Number(customMinAbc) || 0) : preset.minAbcPhp;
      const maxAbc =
        customMaxAbc.trim() !== ''
          ? Math.max(minAbc, Number(customMaxAbc) || preset.maxAbcPhp)
          : preset.maxAbcPhp;
      const slcc = customSlcc.trim() !== '' ? Math.max(0, Number(customSlcc) || 0) : null;
      const res = triageCompactOpenTenders(bundle.open_tenders, bundle.metrics, preset, {
        minAbcPhp: minAbc,
        maxAbcPhp: maxAbc,
        minBusinessDaysBuffer: preset.minBusinessDaysBuffer,
        maxSlccPhp: slcc,
        hideExceedsSlcc: false,
      });

      const sorted = [...res.qualified_bids].sort(compareBidsByDeadline);
      let imminentCount = 0;
      let soonCount = 0;
      let laterCount = 0;
      for (const b of sorted) {
        if (b.business_days_remaining <= 1) imminentCount += 1;
        else if (b.business_days_remaining <= 3) soonCount += 1;
        else laterCount += 1;
      }

      map.set(preset.id, {
        metrics: res.metrics,
        previewBids: sorted.slice(0, 6),
        imminentCount,
        soonCount,
        laterCount,
      });
    }
    return map;
  }, [bundle, customMinAbc, customMaxAbc, customSlcc]);

  const activePreset =
    VERTICAL_PRESETS.find((p) => p.id === previewPresetId) ?? VERTICAL_PRESETS[0];
  const activeSummary = presetSummaries.get(activePreset.id);
  const asOfLabel = formatDocketDate(bundle.metrics.as_of_datetime_pht);

  const handleChoose = (presetId: string) => {
    const preset = VERTICAL_PRESETS.find((p) => p.id === presetId) ?? VERTICAL_PRESETS[0];
    const minAbc =
      customMinAbc.trim() !== '' ? Math.max(0, Number(customMinAbc) || 0) : preset.minAbcPhp;
    const maxAbc =
      customMaxAbc.trim() !== ''
        ? Math.max(minAbc, Number(customMaxAbc) || preset.maxAbcPhp)
        : preset.maxAbcPhp;
    const slcc = customSlcc.trim() !== '' ? Math.max(0, Number(customSlcc) || 0) : null;

    onSelectVertical({
      presetId: preset.id,
      minAbcPhp: minAbc,
      maxAbcPhp: maxAbc,
      minBusinessDaysBuffer: preset.minBusinessDaysBuffer,
      maxSlccPhp: slcc,
      hideExceedsSlcc: false,
    });
  };

  return (
    <div className={`welcome-shell ${className}`.trim()}>
      <header className="welcome-topbar">
        <div className="welcome-brand">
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
          <span className="welcome-pill-badge">
            {bundle.is_custom_upload ? 'Uploaded CSV' : 'Q3 2026 sample'} &middot; As of {asOfLabel}
          </span>
        </div>

        <button
          id="welcome-theme-toggle"
          type="button"
          className="btn btn-quiet btn-sm"
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          onClick={() => onThemeChange(isDark ? 'light' : 'dark')}
        >
          {isDark ? <Sun size={15} strokeWidth={1.5} aria-hidden="true" /> : <Moon size={15} strokeWidth={1.5} aria-hidden="true" />}
          <span>{isDark ? 'Light mode' : 'Dark mode'}</span>
        </button>
      </header>

      <main className="welcome-main">
        <div className="welcome-hero">
          <h1 className="welcome-title">
            <span className="welcome-title-strong">Open PhilGEPS tenders,</span>
            <span className="welcome-title-muted"> ranked by closing deadline</span>
          </h1>
          <p className="welcome-sub">
            Pick a sector to see which PhilGEPS 1.5 and mPhilGEPS contracts close next.
          </p>
          <div className="welcome-hero-actions">
            <button
              type="button"
              className="btn-pill-dark"
              onClick={() => handleChoose(activePreset.id)}
            >
              Open {activePreset.label} ({activeSummary?.metrics.qualified_tenders ?? 0})
            </button>
            <button
              id="welcome-hero-upload-btn"
              type="button"
              className="btn-pill-outline"
              onClick={onGoToUpload}
            >
              <Upload size={15} strokeWidth={1.5} aria-hidden="true" />
              <span>Upload CSV</span>
            </button>
          </div>
        </div>

        <div className="welcome-split">
          <div className="welcome-left">
            <section className="vertical-index" aria-label="Supplier verticals">
              {VERTICAL_PRESETS.map((preset) => {
                const summary = presetSummaries.get(preset.id);
                const m = summary?.metrics;
                const total = Math.max(m?.qualified_tenders ?? 0, 1);
                const immPct = ((summary?.imminentCount ?? 0) / total) * 100;
                const soonPct = ((summary?.soonCount ?? 0) / total) * 100;
                const laterPct = ((summary?.laterCount ?? 0) / total) * 100;
                const isSelected = preset.id === activePreset.id;

                return (
                  <button
                    key={preset.id}
                    id={`choose-vertical-${preset.id}`}
                    type="button"
                    className={`vertical-row ${isSelected ? 'previewing' : ''}`}
                    aria-pressed={isSelected}
                    onMouseEnter={() => previewOnHover(preset.id)}
                    onFocus={() => {
                      if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
                      setPreviewPresetId(preset.id);
                    }}
                    onClick={() => handleChoose(preset.id)}
                  >
                    <div className="vertical-row-head">
                      <span className="vertical-row-title">{preset.label}</span>
                      <span className="vertical-row-metrics">
                        {m ? (
                          <>
                            <span className="mono">{m.qualified_tenders}</span> open &middot;{' '}
                            <span className="mono">{formatCompactPhp(m.qualified_pipeline_abc_php)}</span>
                          </>
                        ) : null}
                      </span>
                    </div>

                    {summary && m ? (
                      <div className="vertical-bar-row">
                        <div className="vertical-mini-bar" aria-hidden="true">
                          {immPct > 0 ? (
                            <span
                              className="vertical-mini-seg seg-imminent"
                              style={{ width: `${immPct}%` }}
                            />
                          ) : null}
                          {soonPct > 0 ? (
                            <span
                              className="vertical-mini-seg seg-soon"
                              style={{ width: `${soonPct}%` }}
                            />
                          ) : null}
                          {laterPct > 0 ? (
                            <span
                              className="vertical-mini-seg seg-later"
                              style={{ width: `${laterPct}%` }}
                            />
                          ) : null}
                        </div>
                        <span className="vertical-urgency-summary">
                          {summary.imminentCount > 0 ? (
                            <span className="urgency-imminent">{summary.imminentCount} due &le;1d</span>
                          ) : summary.soonCount > 0 ? (
                            <span className="urgency-soon">{summary.soonCount} in 2–3d</span>
                          ) : (
                            <span>{summary.laterCount} open &gt;3d</span>
                          )}
                        </span>
                      </div>
                    ) : null}
                  </button>
                );
              })}
            </section>

            <div className="welcome-options">
              <div className="welcome-actions-row">
                <button
                  id="welcome-customize-toggle"
                  type="button"
                  className="btn btn-quiet"
                  aria-expanded={customizeOpen}
                  aria-controls="welcome-customize-panel"
                  onClick={() => setCustomizeOpen((v) => !v)}
                >
                  <SlidersHorizontal size={15} strokeWidth={1.5} aria-hidden="true" />
                  <span>Budget &amp; SLCC bounds</span>
                  {customizeOpen ? (
                    <ChevronUp size={15} strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <ChevronDown size={15} strokeWidth={1.5} aria-hidden="true" />
                  )}
                </button>

                <button
                  id="welcome-upload-btn"
                  type="button"
                  className="btn btn-secondary"
                  onClick={onGoToUpload}
                >
                  <Upload size={15} strokeWidth={1.5} aria-hidden="true" />
                  <span>Upload your own CSV</span>
                </button>
              </div>

              {customizeOpen ? (
                <div id="welcome-customize-panel" className="welcome-customize-panel">
                  <div className="welcome-customize-grid">
                    <div className="field">
                      <label htmlFor="welcome-min-abc">Min budget (PHP)</label>
                      <input
                        id="welcome-min-abc"
                        type="number"
                        inputMode="numeric"
                        autoComplete="off"
                        className="input mono"
                        placeholder="Vertical default"
                        step={50000}
                        min={0}
                        value={customMinAbc}
                        onChange={(e) => setCustomMinAbc(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="welcome-max-abc">Max budget (PHP)</label>
                      <input
                        id="welcome-max-abc"
                        type="number"
                        inputMode="numeric"
                        autoComplete="off"
                        className="input mono"
                        placeholder="Vertical default"
                        step={500000}
                        min={0}
                        value={customMaxAbc}
                        onChange={(e) => setCustomMaxAbc(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="welcome-slcc">Max SLCC (optional)</label>
                      <input
                        id="welcome-slcc"
                        type="number"
                        inputMode="numeric"
                        autoComplete="off"
                        className="input mono"
                        placeholder="No ceiling"
                        step={500000}
                        min={0}
                        value={customSlcc}
                        onChange={(e) => setCustomSlcc(e.target.value)}
                      />
                    </div>
                  </div>
                  <p className="welcome-customize-hint">
                    Matching counts and the preview ledger update immediately. Select any sector to open the workspace.
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          {/* Right column: Elevated report sheet */}
          <aside className="welcome-specimen" aria-label="Sample closing queue preview">
            <div className="specimen-head">
              <div>
                <div className="specimen-breadcrumb">
                  Triage / <span>{activePreset.label}</span>
                </div>
                <div className="specimen-sub">
                  Soonest closing contracts &middot; Cutoff {asOfLabel}
                </div>
              </div>
              {activeSummary ? (
                <button
                  type="button"
                  className="specimen-open-btn"
                  onClick={() => handleChoose(activePreset.id)}
                >
                  Open all {activeSummary.metrics.qualified_tenders} &rarr;
                </button>
              ) : null}
            </div>

            {activeSummary ? (
              <div className="specimen-kpis">
                <div className="specimen-kpi-card">
                  <div className="specimen-kpi-label">Qualified pipeline</div>
                  <div className="specimen-kpi-value mono">
                    {formatCompactPhp(activeSummary.metrics.qualified_pipeline_abc_php)}
                  </div>
                  <div className="specimen-kpi-meta">
                    <span className="mono">{activeSummary.metrics.qualified_tenders}</span> open tenders
                  </div>
                </div>
                <div className="specimen-kpi-card">
                  <div className="specimen-kpi-label">Urgency split</div>
                  <div className="specimen-kpi-value mono">
                    {activeSummary.imminentCount}{' '}
                    <span className="specimen-kpi-unit">due &le;1d</span>
                  </div>
                  <div className="specimen-kpi-meta">
                    <span className="mono">{activeSummary.soonCount}</span> in 2–3d &middot;{' '}
                    <span className="mono">{activeSummary.laterCount}</span> &gt;3d
                  </div>
                </div>
              </div>
            ) : null}

            <div className="specimen-table-wrap">
              <table className="specimen-table">
                <thead>
                  <tr>
                    <th>Closing (PHT)</th>
                    <th>Agency &amp; notice</th>
                    <th className="num">Budget (ABC)</th>
                  </tr>
                </thead>
                <tbody key={activePreset.id} className="specimen-tbody-swap">
                  {(activeSummary?.previewBids ?? []).map((bid) => {
                    const closing = formatClosingTimestamp(bid.closing_datetime_pht);
                    const tone = getUrgencyTone(bid.business_days_remaining);
                    const agency = smartCaseProcurementText(bid.procuring_entity);
                    const notice = smartCaseProcurementText(bid.notice_title);
                    return (
                      <tr key={`${bid.source_system}::${bid.bid_reference_no}`}>
                        <td className="specimen-col-close">
                          <div className="specimen-close-line">
                            <span className={`specimen-days tone-${tone}`}>
                              {bid.business_days_remaining}d left
                            </span>
                          </div>
                          <div className="specimen-time">{closing.short}</div>
                        </td>
                        <td className="specimen-col-notice">
                          <div className="specimen-agency" title={bid.procuring_entity}>
                            {agency}
                          </div>
                          <div className="specimen-notice" title={bid.notice_title}>
                            {notice}
                          </div>
                        </td>
                        <td className="specimen-col-budget num">
                          <div className="specimen-budget-val">{formatWholePhp(bid.abc_php)}</div>
                          <div className="specimen-ref-portal">
                            #{bid.bid_reference_no} &middot; {bid.source_system}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="specimen-foot">
              <span>
                {bundle.metrics.raw_rows_ingested.toLocaleString()} raw rows checked &middot;{' '}
                {bundle.metrics.unique_open_tenders.toLocaleString()} open tenders
              </span>
              <span>* 5:00 PM PHT assumed</span>
            </div>
          </aside>
        </div>

        <div className="welcome-action-bar">
          <div className="action-bar-copy">
            <span className="action-bar-strong">Have your own export?</span>
            <span className="action-bar-muted">Upload a PhilGEPS CSV to triage it here.</span>
          </div>
          <div className="action-bar-right">
            <span className="action-bar-meta">RA 9184 client-side engine</span>
            <button
              type="button"
              className="btn-action-bar"
              onClick={onGoToUpload}
            >
              <Upload size={14} strokeWidth={1.6} aria-hidden="true" />
              <span>Upload CSV</span>
            </button>
          </div>
        </div>
      </main>

      <footer className="welcome-footer">
        <span>
          PhilGEPS 1.5 &amp; mPhilGEPS exports processed client-side with RA 9184 business-day calendar
        </span>
        <span>Select any sector on the left to triage its queue</span>
      </footer>
    </div>
  );
}
