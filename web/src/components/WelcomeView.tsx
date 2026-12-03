import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Monitor,
  Moon,
  SlidersHorizontal,
  Sun,
  Upload,
} from 'lucide-react';
import type { LiveRulesConfig, ThemeMode, TriageBundle } from '../types';
import { VERTICAL_PRESETS } from '../lib/presets';
import { triageCompactOpenTenders } from '../lib/philgepsEngine';

const WELCOME_SLIDES = [
  '/media/ph-civic.webp',
  '/media/ph-infra.webp',
  '/media/ph-skyline.webp',
] as const;

interface WelcomeViewProps {
  bundle: TriageBundle;
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
  initialSlccPhp: number | null;
  onSelectVertical: (rules: LiveRulesConfig) => void;
  onGoToUpload: () => void;
  className?: string;
  activeSlide?: number;
}

function formatCompactPhp(amount: number): string {
  if (amount >= 1_000_000_000) return `₱${(amount / 1_000_000_000).toFixed(1)}B`;
  if (amount >= 1_000_000) return `₱${Math.round(amount / 1_000_000)}M`;
  if (amount >= 1_000) return `₱${Math.round(amount / 1_000)}K`;
  return `₱${Math.round(amount).toLocaleString('en-PH')}`;
}

export function WelcomeView({
  bundle,
  theme,
  onThemeChange,
  initialSlccPhp,
  onSelectVertical,
  onGoToUpload,
  className = '',
  activeSlide: controlledSlide,
}: WelcomeViewProps) {
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [customMinAbc, setCustomMinAbc] = useState<string>('');
  const [customMaxAbc, setCustomMaxAbc] = useState<string>('');
  const [customSlcc, setCustomSlcc] = useState<string>(
    initialSlccPhp ? String(initialSlccPhp) : ''
  );
  const [internalSlide, setInternalSlide] = useState<number>(0);

  useEffect(() => {
    if (controlledSlide !== undefined) return;
    const id = window.setInterval(() => {
      setInternalSlide((prev) => (prev + 1) % WELCOME_SLIDES.length);
    }, 5500);
    return () => window.clearInterval(id);
  }, [controlledSlide]);

  const activeSlide = (controlledSlide ?? internalSlide) % WELCOME_SLIDES.length;

  // Compute live qualified count & pipeline total for each vertical from open_tenders
  const presetStats = useMemo(() => {
    const map = new Map<string, { bids: number; critical: number; abc: number }>();
    if (!bundle.open_tenders?.length) return map;
    for (const preset of VERTICAL_PRESETS) {
      const minAbc = customMinAbc.trim() !== '' ? Math.max(0, Number(customMinAbc) || 0) : preset.minAbcPhp;
      const maxAbc = customMaxAbc.trim() !== '' ? Math.max(minAbc, Number(customMaxAbc) || preset.maxAbcPhp) : preset.maxAbcPhp;
      const slcc = customSlcc.trim() !== '' ? Math.max(0, Number(customSlcc) || 0) : null;
      const res = triageCompactOpenTenders(bundle.open_tenders, bundle.metrics, preset, {
        minAbcPhp: minAbc,
        maxAbcPhp: maxAbc,
        minBusinessDaysBuffer: preset.minBusinessDaysBuffer,
        maxSlccPhp: slcc,
        hideExceedsSlcc: false,
      });
      map.set(preset.id, {
        bids: res.metrics.qualified_tenders,
        critical: res.metrics.sla_breakdown.CRITICAL,
        abc: res.metrics.qualified_pipeline_abc_php,
      });
    }
    return map;
  }, [bundle, customMinAbc, customMaxAbc, customSlcc]);

  const handleChoose = (presetId: string) => {
    const preset = VERTICAL_PRESETS.find((p) => p.id === presetId) ?? VERTICAL_PRESETS[0];
    const minAbc = customMinAbc.trim() !== '' ? Math.max(0, Number(customMinAbc) || 0) : preset.minAbcPhp;
    const maxAbc = customMaxAbc.trim() !== '' ? Math.max(minAbc, Number(customMaxAbc) || preset.maxAbcPhp) : preset.maxAbcPhp;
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
      <div className="welcome-bg-stage" aria-hidden="true">
        {WELCOME_SLIDES.map((src, idx) => (
          <img
            key={src}
            src={src}
            alt=""
            className={`welcome-bg-slide welcome-bg-slide-${idx + 1} ${idx === activeSlide ? 'active' : ''}`}
            loading="eager"
            decoding="async"
          />
        ))}
        <div className="welcome-bg-veil" />
      </div>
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
        </div>

        <div className="theme-switch welcome-theme-switch" role="group" aria-label="Appearance theme">
          <button
            id="welcome-theme-light"
            type="button"
            className={`theme-btn ${theme === 'light' ? 'active' : ''}`}
            onClick={() => onThemeChange('light')}
          >
            <Sun size={14} strokeWidth={1.5} />
            <span>Light</span>
          </button>
          <button
            id="welcome-theme-dark"
            type="button"
            className={`theme-btn ${theme === 'dark' ? 'active' : ''}`}
            onClick={() => onThemeChange('dark')}
          >
            <Moon size={14} strokeWidth={1.5} />
            <span>Dark</span>
          </button>
          <button
            id="welcome-theme-system"
            type="button"
            className={`theme-btn ${theme === 'system' ? 'active' : ''}`}
            onClick={() => onThemeChange('system')}
          >
            <Monitor size={14} strokeWidth={1.5} />
            <span>Auto</span>
          </button>
        </div>
      </header>

      <main className="welcome-main">
        <div className="welcome-intro">
          <h1 className="welcome-title">
            Choose what your team supplies to Philippine government agencies
          </h1>
          <p className="welcome-sub">
            PhilGEPS exports thousands of noisy line items across two portals. Pick your supplier
            vertical below to isolate eligible tenders, track Asia/Manila business-day deadlines,
            and prepare compliant bids.
          </p>
        </div>

        <section className="vertical-grid" aria-label="B2B supplier verticals">
          {VERTICAL_PRESETS.map((preset) => {
            const stats = presetStats.get(preset.id);
            return (
              <button
                key={preset.id}
                id={`choose-vertical-${preset.id}`}
                type="button"
                className="vertical-card"
                onClick={() => handleChoose(preset.id)}
              >
                <div className="vertical-card-head">
                  <span className="vertical-card-title">{preset.label}</span>
                  <ArrowRight size={16} strokeWidth={1.5} className="vertical-card-arrow" />
                </div>
                <p className="vertical-card-desc">{preset.description}</p>
                <div className="vertical-card-foot">
                  <span>
                    {stats ? (
                      <>
                        <strong>{stats.bids}</strong> matching bids &middot;{' '}
                        <strong>{formatCompactPhp(stats.abc)}</strong>
                      </>
                    ) : (
                      'Q3 2026 Open Data'
                    )}
                  </span>
                  {stats && stats.critical > 0 ? (
                    <span className="vertical-crit-note">
                      <span className="sla-dot dot-critical" />
                      {stats.critical} due &le;3d
                    </span>
                  ) : null}
                </div>
              </button>
            );
          })}
        </section>

        {/* Optional Budget & SLCC customization (collapsed by default for zero friction) */}
        <div className="welcome-options">
          <div className="welcome-actions-row">
            <button
              id="welcome-customize-toggle"
              type="button"
              className="btn btn-quiet"
              onClick={() => setCustomizeOpen((v) => !v)}
            >
              <SlidersHorizontal size={16} strokeWidth={1.5} />
              <span>Set budget range or SLCC ceiling first</span>
              {customizeOpen ? (
                <ChevronUp size={16} strokeWidth={1.5} />
              ) : (
                <ChevronDown size={16} strokeWidth={1.5} />
              )}
            </button>

            <button
              id="welcome-upload-btn"
              type="button"
              className="btn btn-secondary"
              onClick={onGoToUpload}
            >
              <Upload size={16} strokeWidth={1.5} />
              <span>Upload your own PhilGEPS CSV</span>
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
                    className="input"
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
                    className="input"
                    placeholder="Vertical default"
                    step={500000}
                    min={0}
                    value={customMaxAbc}
                    onChange={(e) => setCustomMaxAbc(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="welcome-slcc">Max SLCC contract (optional)</label>
                  <input
                    id="welcome-slcc"
                    type="number"
                    className="input"
                    placeholder="No ceiling"
                    step={500000}
                    min={0}
                    value={customSlcc}
                    onChange={(e) => setCustomSlcc(e.target.value)}
                  />
                </div>
              </div>
              <p className="welcome-customize-hint">
                Counts above update live as you type. Click any vertical card above to enter the
                workspace with these bounds applied.
              </p>
            </div>
          ) : null}
        </div>
      </main>

      <footer className="welcome-footer">
        <span>
          Backed by {bundle.metrics.raw_rows_ingested.toLocaleString()} unmodified PhilGEPS 1.5
          &amp; mPhilGEPS Q3 2026 records
        </span>
        <span>Zero silent drops &middot; Asia/Manila (PHT)</span>
      </footer>
    </div>
  );
}
