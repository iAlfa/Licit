import Papa from 'papaparse';
import type {
  DealChecklist,
  DealStage,
  DealWorkflowState,
  EligibilityProfile,
  LiveRulesConfig,
  QualifiedBid,
  VerticalPreset,
  WorkspaceStore,
} from '../types';
import { emptyEligibilityProfile, evaluateBidEligibility } from './eligibility';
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
  sanitizeSpreadsheetCell,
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

function emptyStore(): WorkspaceStore {
  return {
    version: 1,
    theme: 'system',
    sidebarCollapsed: false,
    eligibility: emptyEligibilityProfile(),
    webhookUrl: '',
    deals: {},
  };
}

export function loadWorkspaceStore(): WorkspaceStore {
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return emptyStore();
    const parsed = parseWorkspaceBackupJson(raw);
    if (!parsed.ok) return emptyStore();
    return parsed.store;
  } catch {
    return emptyStore();
  }
}

export function saveWorkspaceStore(store: WorkspaceStore): boolean {
  try {
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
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

export function exportHubSpotDealsCsv(
  bids: QualifiedBid[],
  deals: Record<string, DealWorkflowState>,
  eligibility: EligibilityProfile | undefined,
  maxSlccPhp: number | null,
  filename = 'philgeps_hubspot_deals.csv'
): void {
  const rows = bids.map((b) => {
    const d = deals[bidKey(b)] ?? defaultDealState();
    const prog = checklistProgress(d.checklist);
    const elig = evaluateBidEligibility(b, eligibility, maxSlccPhp);
    const closeDateIso = /^\d{4}-\d{2}-\d{2}/.exec(b.closing_datetime_pht)?.[0] ?? b.closing_datetime_pht;
    const complianceNote = elig.summaryBadge ?? (elig.isBidReady ? 'Bid-Ready' : 'Review Compliance');
    return {
      'Deal Name': `[PhilGEPS #${b.bid_reference_no}] ${b.notice_title}`,
      Pipeline: 'PhilGEPS GovTech Sales',
      'Deal Stage': d.stage,
      Amount: b.abc_php,
      'Close Date': closeDateIso,
      'Associated Company': b.procuring_entity,
      'Philippine Region': b.region,
      'Procurement Mode': b.procurement_mode,
      'Deal Owner': d.owner || 'Unassigned',
      'SLA Tier': b.sla_tier,
      'Business Days Remaining': b.business_days_remaining,
      'Lead Score': b.lead_score,
      'RA 9184 Readiness %': prog.pct,
      'Compliance Status': complianceNote,
      'PhilGEPS Ref ID': b.bid_reference_no,
      'Source Portal': b.source_system,
      Description: d.notes || b.recommended_action,
    };
  });
  const safeRows = rows.map((row) => sanitizeSpreadsheetRow(row));
  const csv = Papa.unparse(safeRows);
  downloadBlob(csv, 'text/csv;charset=utf-8;', filename);
}

export function formatGoogleSheetsTsv(
  bids: QualifiedBid[],
  deals: Record<string, DealWorkflowState>,
  eligibility: EligibilityProfile | undefined,
  maxSlccPhp: number | null,
  includeHeader = true
): string {
  const headers = [
    'SLA Tier',
    'Biz Days Left',
    'Score',
    'Ref ID',
    'Portal',
    'Procuring Entity',
    'Region',
    'Notice Title',
    'Procurement Mode',
    'ABC (PHP)',
    'Closing PHT',
    'Stage',
    'Owner',
    'Compliance Status',
    'RA 9184 Ready',
  ];

  const tsvCell = (v: unknown) =>
    String(sanitizeSpreadsheetCell(v)).replace(/[\t\r\n]+/g, ' ').trim();

  const lines: string[] = [];
  if (includeHeader) lines.push(headers.join('\t'));

  for (const b of bids) {
    const d = deals[bidKey(b)] ?? defaultDealState();
    const prog = checklistProgress(d.checklist);
    const elig = evaluateBidEligibility(b, eligibility, maxSlccPhp);
    const statusText = elig.summaryBadge ?? (elig.isBidReady ? 'Bid-Ready' : 'Review');
    lines.push(
      [
        b.sla_tier,
        b.business_days_remaining,
        b.lead_score,
        b.bid_reference_no,
        b.source_system,
        b.procuring_entity,
        b.region,
        b.notice_title,
        b.procurement_mode,
        b.abc_php,
        b.closing_datetime_pht,
        d.stage,
        d.owner || 'Unassigned',
        statusText,
        `${prog.done}/${prog.total}`,
      ]
        .map(tsvCell)
        .join('\t')
    );
  }
  return lines.join('\n');
}

export const MAX_WEBHOOK_BATCH_SIZE = 15;

export async function pushBidsToWebhook(
  webhookUrl: string,
  bids: QualifiedBid[],
  deals: Record<string, DealWorkflowState>,
  eligibility: EligibilityProfile | undefined,
  maxSlccPhp: number | null
): Promise<{ ok: true; status: number; deliveredKeys: string[] } | { ok: false; error: string }> {
  const batch = bids.slice(0, MAX_WEBHOOK_BATCH_SIZE);
  const deliveredKeys = batch.map((b) => bidKey(b));
  const totalAbc = batch.reduce((sum, b) => sum + b.abc_php, 0);
  const host = (() => {
    try {
      return new URL(webhookUrl).hostname.toLowerCase();
    } catch {
      return '';
    }
  })();

  const isSlackOrMattermost = host.includes('slack.com') || host.includes('mattermost');

  const lines = batch.map((b) => {
    const d = deals[bidKey(b)] ?? defaultDealState();
    const elig = evaluateBidEligibility(b, eligibility, maxSlccPhp);
    const flag = elig.summaryBadge ? ` · _${elig.summaryBadge}_` : '';
    const titleShort = b.notice_title.length > 84 ? `${b.notice_title.slice(0, 81)}...` : b.notice_title;
    return `• *[${b.sla_tier} ${b.business_days_remaining}d]* #${b.bid_reference_no} (${formatPhp(b.abc_php)}) — *${b.procuring_entity}*: ${titleShort} [${d.stage}${flag}]`;
  });

  const payload = isSlackOrMattermost
    ? {
        text: `*PhilGEPS Bid Triage Dispatch* (${batch.length} qualified bids · ${formatPhp(totalAbc)} total ABC)\n${lines.join('\n')}`,
      }
    : {
        source: 'philgeps-b2b-triage',
        dispatched_at_utc: new Date().toISOString(),
        summary: {
          count: batch.length,
          total_abc_php: totalAbc,
        },
        bids: batch.map((b) => {
          const d = deals[bidKey(b)] ?? defaultDealState();
          const elig = evaluateBidEligibility(b, eligibility, maxSlccPhp);
          return {
            ref_id: b.bid_reference_no,
            portal: b.source_system,
            sla_tier: b.sla_tier,
            business_days_remaining: b.business_days_remaining,
            lead_score: b.lead_score,
            abc_php: b.abc_php,
            procuring_entity: b.procuring_entity,
            region: b.region,
            notice_title: b.notice_title,
            closing_datetime_pht: b.closing_datetime_pht,
            procurement_mode: b.procurement_mode,
            stage: d.stage,
            owner: d.owner || 'Unassigned',
            is_bid_ready: elig.isBidReady,
            compliance_alert: elig.summaryBadge,
          };
        }),
      };

  try {
    const res = await fetch('/api/webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ webhookUrl, payload }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; status?: number; error?: string };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || `Webhook relay returned HTTP ${res.status}` };
    }
    return { ok: true, status: data.status ?? res.status, deliveredKeys };
  } catch {
    return {
      ok: false,
      error: 'Could not reach /api/webhook relay (available on deployed Vercel environment).',
    };
  }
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
