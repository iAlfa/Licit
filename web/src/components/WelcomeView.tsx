import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Moon,
  SlidersHorizontal,
  Sun,
  Upload,
} from 'lucide-react';
import type { LiveRulesConfig, PipelineMetrics, QualifiedBid, ThemeMode, TriageBundle } from '../types';
import { VERTICAL_PRESETS } from '../lib/presets';
import { triageCompactOpenTenders } from '../lib/philgepsEngine';

interface WelcomeViewProps {
  bundle: TriageBundle;
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
  initialSlccPhp: number | null;
  onSelectVertical: (rules: LiveRulesConfig) => void;
  onGoToUpload: () => void;
  className?: string;
}

function formatCompactPhp(amount: number): string {
  if (amount >= 1_000_000_000) return `₱${(amount / 1_000_000_000).toFixed(1)}B`;
  if (amount >= 1_000_000) return `₱${(amount / 1_000_000).toFixed(1)}M`;
  if (amount >= 1_000) return `₱${Math.round(amount / 1_000)}K`;
  return `₱${Math.round(amount).toLocaleString('en-PH')}`;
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

  const isDark =
    theme === 'dark' ||
    (theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const presetSummaries = useMemo(() => {
    const map = new Map<
      string,
      { metrics: PipelineMetrics; previewBids: QualifiedBid[] }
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
      const urgent = [...res.qualified_bids]
        .sort(
          (a, b) =>
            a.business_days_remaining - b.business_days_remaining ||
            b.lead_score - a.lead_score ||
            b.abc_php - a.abc_php
        )
        .slice(0, 6);
      map.set(preset.id, { metrics: res.metrics, previewBids: urgent });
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
          <span className="welcome-edition-note">
            {bundle.is_custom_upload ? 'Uploaded CSV' : 'Q3 2026 sample'} &middot; As of {asOfLabel}
          </span>
        </div>

        <button
          id="welcome-theme-toggle"
          type="button"
          className="btn btn-quiet btn-sm"
          aria-label={isDark ? 'Switch to light paper theme' : 'Switch to dark charcoal theme'}
          onClick={() => onThemeChange(isDark ? 'light' : 'dark')}
        >
          {isDark ? <Sun size={15} strokeWidth={1.5} /> : <Moon size={15} strokeWidth={1.5} />}
          <span>{isDark ? 'Light paper' : 'Dark charcoal'}</span>
        </button>
      </header>

      <main className="welcome-main">
        <div className="welcome-split">
          <div className="welcome-left">
            <div className="welcome-intro">
              <h1 className="welcome-title">
                Active PhilGEPS tenders, ranked by closing deadline
              </h1>
              <p className="welcome-sub">
                Reads PhilGEPS 1.5 and mPhilGEPS CSV exports in your browser. Filters out closed
                notices and award-only lines, rolls up multi-item contracts, and tracks remaining
                Philippine business days.
              </p>
            </div>

            <section className="vertical-index" aria-label="Supplier verticals">
              {VERTICAL_PRESETS.map((preset) => {
                const summary = presetSummaries.get(preset.id);
                const m = summary?.metrics;
                const isHovered = preset.id === activePreset.id;
                return (
                  <button
                    key={preset.id}
                    id={`choose-vertical-${preset.id}`}
                    type="button"
                    className={`vertical-row ${isHovered ? 'previewing' : ''}`}
                    onMouseEnter={() => setPreviewPresetId(preset.id)}
                    onFocus={() => setPreviewPresetId(preset.id)}
                    onClick={() => handleChoose(preset.id)}
                  >
                    <div className="vertical-row-main">
                      <div className="vertical-row-head">
                        <span className="vertical-row-title">{preset.label}</span>
                        <span className="vertical-row-metrics">
                          {m ? (
                            <>
                              <span className="mono">{m.qualified_tenders}</span> open &middot;{' '}
                              <span className="mono">
                                {formatCompactPhp(m.qualified_pipeline_abc_php)}
                              </span>
                            </>
                          ) : null}
                        </span>
                      </div>
                      <div className="vertical-row-sub">
                        <span className="vertical-row-desc">{preset.description}</span>
                        {m && m.sla_breakdown.CRITICAL > 0 ? (
                          <span className="vertical-urgent-text">
                            {m.sla_breakdown.CRITICAL} due &le;3d
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <ChevronRight
                      size={16}
                      strokeWidth={1.5}
                      className="vertical-row-chevron"
                      aria-hidden="true"
                    />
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
                  onClick={() => setCustomizeOpen((v) => !v)}
                >
                  <SlidersHorizontal size={15} strokeWidth={1.5} />
                  <span>Set budget or SLCC bounds</span>
                  {customizeOpen ? (
                    <ChevronUp size={15} strokeWidth={1.5} />
                  ) : (
                    <ChevronDown size={15} strokeWidth={1.5} />
                  )}
                </button>

                <button
                  id="welcome-upload-btn"
                  type="button"
                  className="btn btn-secondary"
                  onClick={onGoToUpload}
                >
                  <Upload size={15} strokeWidth={1.5} />
                  <span>Upload your own CSV</span>
                </button>
              </div>

              {customizeOpen ? (
                <div className="welcome-customize-panel">
                  <div className="welcome-customize-grid">
                    <div className="field">
                      <label htmlFor="welcome-min-abc">Min budget (PHP)</label>
                      <input
                        id="welcome-min-abc"
                        type="number"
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
                    Matching counts and the preview ledger update immediately. Select a vertical above to open the desk.
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          {/* Right column: real tender docket specimen from loaded dataset */}
          <aside className="welcome-specimen" aria-label="Sample closing queue preview">
            <div className="specimen-head">
              <div>
                <div className="specimen-kicker">{activePreset.label}</div>
                <div className="specimen-sub">
                  Closing soonest as of {asOfLabel}
                </div>
              </div>
              {activeSummary ? (
                <div className="specimen-total">
                  {activeSummary.metrics.qualified_tenders} matching bids
                </div>
              ) : null}
            </div>

            <div className="specimen-list">
              {(activeSummary?.previewBids ?? []).map((bid) => (
                <div
                  key={`${bid.source_system}::${bid.bid_reference_no}`}
                  className="specimen-row"
                >
                  <div className="specimen-row-top">
                    <span className={`specimen-days tier-${bid.sla_tier}`}>
                      {bid.business_days_remaining}d left
                    </span>
                    <span className="specimen-ref">#{bid.bid_reference_no}</span>
                    <span className="specimen-budget">{formatCompactPhp(bid.abc_php)}</span>
                  </div>
                  <div className="specimen-agency" title={bid.procuring_entity}>
                    {bid.procuring_entity}
                  </div>
                  <div className="specimen-notice" title={bid.notice_title}>
                    {bid.notice_title}
                  </div>
                </div>
              ))}
            </div>

            <div className="specimen-foot">
              <span>
                {bundle.metrics.raw_rows_ingested.toLocaleString()} raw rows checked &middot;{' '}
                {bundle.metrics.unique_open_tenders.toLocaleString()} open tenders
              </span>
              <span>Asia/Manila (PHT)</span>
            </div>
          </aside>
        </div>
      </main>

      <footer className="welcome-footer">
        <span>
          PhilGEPS 1.5 &amp; mPhilGEPS exports processed client-side with RA 9184 business-day calendar
        </span>
        <span>Hover any vertical to preview its soonest deadlines</span>
      </footer>
    </div>
  );
}
