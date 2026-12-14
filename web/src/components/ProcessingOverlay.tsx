import type { BrowserTriageProgress } from '../lib/philgepsEngine';

interface ProcessingOverlayProps {
  visible: boolean;
  mode: 'csv' | 'sheet' | 'sector';
  progress?: BrowserTriageProgress | null;
  label?: string;
}

const STEPS = [
  { key: 'reading', label: 'Parsing schema' },
  { key: 'processing', label: 'Filtering expired / invalid' },
  { key: 'scoring', label: 'Scoring SLCC & SLA' },
] as const;

export function ProcessingOverlay({
  visible,
  mode,
  progress,
  label,
}: ProcessingOverlayProps) {
  if (!visible) return null;

  const activePhase = progress?.phase ?? (mode === 'sheet' ? 'reading' : 'scoring');
  const activeIdx = STEPS.findIndex((s) => s.key === activePhase);

  const headline =
    label ??
    (mode === 'sheet'
      ? 'Fetching published CSV feed'
      : mode === 'sector'
        ? 'Re-scoring open tenders'
        : 'Running client-side triage');

  return (
    <div
      className="processing-overlay"
      role="status"
      aria-live="polite"
      aria-label={headline}
    >
      <div className="processing-card">
        <div className="processing-brand" aria-hidden="true">
          <svg width="26" height="26" viewBox="0 0 64 64" fill="none">
            <rect width="64" height="64" rx="14" fill="#1E1B18" />
            <g transform="translate(8 8) scale(0.75)">
              <path d="M4 12L14 22V50H42L52 60H4V12Z" fill="#584D3D" />
              <path d="M18 4L28 14V36H50L60 46H18V4Z" fill="#EB5E28" />
            </g>
          </svg>
        </div>

        <div className="processing-title">{headline}</div>

        {progress ? (
          <div className="processing-meta mono">
            File {progress.fileIndex}/{progress.totalFiles} &middot;{' '}
            {progress.rowsProcessed.toLocaleString('en-PH')} rows
          </div>
        ) : null}

        <div className="processing-steps">
          {STEPS.map((step, idx) => {
            const state =
              idx < activeIdx ? 'done' : idx === activeIdx ? 'active' : 'pending';
            return (
              <div key={step.key} className={`processing-step ${state}`}>
                <span className="processing-step-dot" aria-hidden="true" />
                <span>{step.label}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
