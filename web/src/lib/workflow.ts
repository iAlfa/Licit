import Papa from 'papaparse';
import type {
  DealChecklist,
  DealStage,
  DealWorkflowState,
  LiveRulesConfig,
  QualifiedBid,
  VerticalPreset,
  WorkspaceStore,
} from '../types';
import {
  PHILIPPINE_HOLIDAYS_2026,
  PREFERRED_MODES,
  PRIORITY_AGENCIES,
  PRIORITY_REGIONS,
  formatPhp,
} from './presets';
import {
  escapeIcsText,
  parseWorkspaceBackupJson,
  sanitizeIcsSingleLine,
  sanitizeSpreadsheetRow,
} from './security';

export const WORKSPACE_STORAGE_KEY = 'philgeps_triage_workspace_v1';

export const DEAL_STAGES: DealStage[] = ['New', 'Evaluating', 'Pursuing', 'Submitted', 'No-Bid'];

export const NO_BID_REASONS = [
  'Margin too thin',
  'Too short window',
  'Exceeds SLCC / capacity',
  'Out of spec',
  'Incumbent locked',
];

export const CHECKLIST_ITEMS: Array<{ key: keyof DealChecklist; label: string; hint: string }> = [
  { key: 'platinum', label: 'PhilGEPS Platinum Certificate', hint: 'Active Annex A eligibility docs' },
  { key: 'mayorsPermit', label: "Mayor's / Business Permit", hint: 'Current year municipal permit' },
  { key: 'taxClearance', label: 'BIR Tax Clearance (EO 398)', hint: 'Valid & un-expired for bidding' },
  { key: 'slcc', label: 'SLCC ≥ 50% of ABC', hint: 'Similar completed contract proof' },
  { key: 'nfcc', label: 'NFCC ≥ ABC or Credit Line', hint: 'Audited financial statement ready' },
  { key: 'bidSecurity', label: 'Bid Security / Notarized BSD', hint: 'Bid Securing Declaration or bond' },
];

export function defaultChecklist(): DealChecklist {
  return {
    platinum: false,
    mayorsPermit: false,
    taxClearance: false,
    slcc: false,
    nfcc: false,
    bidSecurity: false,
  };
}

export function defaultDealState(): DealWorkflowState {
  return {
    stage: 'New',
    noBidReason: '',
    owner: '',
    notes: '',
    checklist: defaultChecklist(),
    updatedAt: '',
  };
}

export function bidKey(bid: Pick<QualifiedBid, 'source_system' | 'bid_reference_no'>): string {
  return `${bid.source_system}::${bid.bid_reference_no}`;
}

export function checklistProgress(checklist: DealChecklist): { done: number; total: number; pct: number } {
  const vals = Object.values(checklist);
  const done = vals.filter(Boolean).length;
  return { done, total: vals.length, pct: Math.round((done / vals.length) * 100) };
}

export function loadWorkspaceStore(): WorkspaceStore {
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return { version: 1, theme: 'system', sidebarCollapsed: false, deals: {} };
    const parsed = parseWorkspaceBackupJson(raw);
    if (!parsed.ok) {
      return { version: 1, theme: 'system', sidebarCollapsed: false, deals: {} };
    }
    return parsed.store;
  } catch {
    return { version: 1, theme: 'system', sidebarCollapsed: false, deals: {} };
  }
}

export function saveWorkspaceStore(store: WorkspaceStore): void {
  try {
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function downloadBlob(content: string, mime: string, filename: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Generate RFC-5545 .ics calendar invite 48 hours before Asia/Manila closing time. */
export function downloadBidCalendarInvite(bid: QualifiedBid): void {
  const m = /^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})/.exec(bid.closing_datetime_pht);
  if (!m) return;

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);

  // Convert Asia/Manila (UTC+8) closing time to UTC, and set reminder 48h prior
  const closeUtcMs = Date.UTC(year, month - 1, day, hour - 8, minute, 0);
  const startMs = closeUtcMs - 48 * 3600 * 1000;
  const endMs = startMs + 30 * 60 * 1000;

  const fmtUtc = (ms: number) => {
    const d = new Date(ms);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
  };

  const safeRef = sanitizeIcsSingleLine(bid.bid_reference_no, 48).replace(/[^A-Za-z0-9\-_]/g, '');
  const safeSys = sanitizeIcsSingleLine(bid.source_system, 32).replace(/[^A-Za-z0-9\-_]/g, '');

  const desc = [
    `PhilGEPS Ref #: ${bid.bid_reference_no} (${bid.source_system})`,
    `Procuring Entity: ${bid.procuring_entity}`,
    `ABC Budget: ${formatPhp(bid.abc_php)}`,
    `Closing Deadline: ${bid.closing_datetime_pht}`,
    `Mode: ${bid.procurement_mode}`,
    `Lead Score: ${bid.lead_score}/100 (${bid.score_breakdown})`,
    `Recommended Action: ${bid.recommended_action}`,
  ].join('\n');

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PhilGEPS B2B Bid Triage//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:philgeps-${safeSys}-${safeRef}@triage`,
    `DTSTAMP:${fmtUtc(Date.now())}`,
    `DTSTART:${fmtUtc(startMs)}`,
    `DTEND:${fmtUtc(endMs)}`,
    `SUMMARY:${escapeIcsText(`[BID PREP 48H] Ref #${bid.bid_reference_no} — ${bid.procuring_entity}`)}`,
    `LOCATION:${escapeIcsText(bid.area_of_delivery || bid.region)}`,
    `DESCRIPTION:${escapeIcsText(desc)}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT24H',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText(`Bid Submission Due Soon — Ref #${bid.bid_reference_no}`)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  downloadBlob(ics, 'text/calendar;charset=utf-8', `philgeps_${safeRef || 'bid'}_reminder.ics`);
}

export function formatSalesBrief(bid: QualifiedBid, deal?: DealWorkflowState): string {
  const progress = deal ? checklistProgress(deal.checklist) : null;
  const lines = [
    `[${bid.sla_tier} · ${bid.business_days_remaining}d left] PhilGEPS Ref #${bid.bid_reference_no} (${bid.source_system})`,
    `Agency: ${bid.procuring_entity} (${bid.region})`,
    `Title: ${bid.notice_title}`,
    `ABC: ${formatPhp(bid.abc_php)} | Mode: ${bid.procurement_mode}`,
    `Closing: ${bid.closing_datetime_pht}`,
    `Score: ${bid.lead_score}/100 (${bid.score_breakdown})`,
  ];
  if (bid.slcc_status === 'NEEDS_JV') {
    lines.push('SLCC Flag: Exceeds 2x SLCC capacity — Joint Venture or partner needed');
  } else if (bid.slcc_status === 'ELIGIBLE') {
    lines.push('SLCC Flag: Eligible under configured SLCC ceiling');
  }
  if (deal) {
    lines.push(
      `Stage: ${deal.stage}${deal.owner ? ` | Owner: ${deal.owner}` : ''} | Readiness: ${progress?.done ?? 0}/${progress?.total ?? 6}`
    );
    if (deal.notes.trim()) lines.push(`Notes: ${deal.notes.trim()}`);
  }
  lines.push(`Next Step: ${bid.recommended_action}`);
  return lines.join('\n');
}

export function formatStandupDigest(
  bids: QualifiedBid[],
  deals: Record<string, DealWorkflowState>
): string {
  const totalAbc = bids.reduce((s, b) => s + b.abc_php, 0);
  const header = `PhilGEPS Bid Desk Standup (${bids.length} bids · ${formatPhp(totalAbc)} total ABC)`;
  const rows = bids.map((b) => {
    const d = deals[bidKey(b)];
    const stage = d?.stage ?? 'New';
    const owner = d?.owner ? ` · @${d.owner}` : '';
    const titleShort = b.notice_title.length > 72 ? `${b.notice_title.slice(0, 69)}...` : b.notice_title;
    return `• [${b.sla_tier} ${b.business_days_remaining}d] #${b.bid_reference_no} (${formatPhp(b.abc_php)}) — ${b.procuring_entity}: ${titleShort} [${stage}${owner}]`;
  });
  return [header, ...rows].join('\n');
}

export function exportCrmReadyCsv(
  bids: QualifiedBid[],
  deals: Record<string, DealWorkflowState>,
  filename = 'philgeps_crm_pipeline.csv'
): void {
  const rows = bids.map((b) => {
    const d = deals[bidKey(b)] ?? defaultDealState();
    const prog = checklistProgress(d.checklist);
    return {
      deal_name: `[PhilGEPS #${b.bid_reference_no}] ${b.notice_title}`,
      account_name: b.procuring_entity,
      region: b.region,
      area_of_delivery: b.area_of_delivery,
      amount_php: b.abc_php,
      close_date_pht: b.closing_datetime_pht,
      published_date_pht: b.published_date_pht,
      sla_tier: b.sla_tier,
      business_days_remaining: b.business_days_remaining,
      lead_score: b.lead_score,
      slcc_eligibility: b.slcc_status ?? 'UNCONFIGURED',
      crm_stage: d.stage,
      no_bid_reason: d.noBidReason,
      deal_owner: d.owner || 'Unassigned',
      compliance_readiness_pct: prog.pct,
      deal_notes: d.notes,
      source_portal: b.source_system,
      procurement_mode: b.procurement_mode,
      procurement_category: b.procurement_category,
      matched_keywords: b.matched_keywords,
    };
  });
  const safeRows = rows.map((row) => sanitizeSpreadsheetRow(row));
  const csv = Papa.unparse(safeRows);
  downloadBlob(csv, 'text/csv;charset=utf-8;', filename);
}

export function downloadWorkspaceBackup(store: WorkspaceStore): void {
  downloadBlob(
    JSON.stringify(store, null, 2),
    'application/json;charset=utf-8',
    'philgeps_workspace_backup.json'
  );
}

export function downloadSupplierProfileYaml(preset: VerticalPreset, rules: LiveRulesConfig): void {
  const yamlQuote = (items: string[], indent = '    ') =>
    items.map((item) => `${indent}- "${item.replace(/"/g, '\\"')}"`).join('\n');

  const content = `# Exported from PhilGEPS B2B Bid Triage Desk
supplier:
  company_name: "${preset.label} Profile"
  vertical: "${preset.vertical}"
  currency: "PHP"
  timezone: "Asia/Manila"

qualification:
  allowed_classifications:
${yamlQuote(preset.allowedClassifications)}
  min_abc_php: ${rules.minAbcPhp.toFixed(2)}
  max_abc_php: ${rules.maxAbcPhp.toFixed(2)}
  sweet_spot_min_abc_php: ${Math.max(rules.minAbcPhp, Math.min(preset.sweetSpotMinAbcPhp, rules.maxAbcPhp)).toFixed(2)}
  sweet_spot_max_abc_php: ${Math.max(rules.minAbcPhp, Math.min(preset.sweetSpotMaxAbcPhp, rules.maxAbcPhp)).toFixed(2)}
  min_business_days_buffer: ${rules.minBusinessDaysBuffer}
  target_categories:
${yamlQuote(preset.targetCategories)}
  include_keywords:
${yamlQuote(preset.includeKeywords)}
  exclude_keywords:
${yamlQuote(preset.excludeKeywords)}
  target_regions: []
  priority_regions:
${yamlQuote(Array.from(PRIORITY_REGIONS).map((r) => r.toUpperCase()))}
  priority_agencies:
${yamlQuote(PRIORITY_AGENCIES.map((a) => a.toUpperCase()))}
  preferred_procurement_modes:
${yamlQuote(Array.from(PREFERRED_MODES))}

sla:
  critical_max_business_days: 3
  high_max_business_days: 7
  philippine_holidays:
${yamlQuote(Array.from(PHILIPPINE_HOLIDAYS_2026).sort())}
`;
  downloadBlob(content, 'text/yaml;charset=utf-8', 'supplier_profile.yaml');
}
