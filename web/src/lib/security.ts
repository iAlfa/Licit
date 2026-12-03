import type {
  DealChecklist,
  DealStage,
  DealWorkflowState,
  EligibilityProfile,
  WorkspaceStore,
} from '../types';

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const FORMULA_CHARS = new Set(['=', '+', '-', '@']);

const VALID_STAGES = new Set<DealStage>(['New', 'Evaluating', 'Pursuing', 'Submitted', 'No-Bid']);
const CHECKLIST_KEYS: Array<keyof DealChecklist> = [
  'platinum',
  'mayorsPermit',
  'taxClearance',
  'slcc',
  'nfcc',
  'bidSecurity',
];

export const MAX_BACKUP_JSON_BYTES = 5 * 1024 * 1024;
export const MAX_BACKUP_DEALS = 5000;
export const MAX_CSV_UPLOAD_FILES = 10;
export const MAX_CSV_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_CSV_TOTAL_BYTES = 100 * 1024 * 1024;

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function hasDangerousOwnKey(obj: Record<string, unknown>): boolean {
  return Object.getOwnPropertyNames(obj).some((k) => DANGEROUS_KEYS.has(k));
}

function stripControlChars(str: string, preserveNewlines = true): string {
  let out = '';
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code === 127) continue;
    if (code < 32) {
      if (preserveNewlines && (code === 9 || code === 10 || code === 13)) {
        out += str[i];
      }
      continue;
    }
    out += str[i];
  }
  return out;
}

function startsWithFormulaTrigger(str: string): boolean {
  if (!str) return false;
  if (str.charCodeAt(0) === 9) return true;
  let i = 0;
  while (i < str.length && str.charCodeAt(i) <= 32) {
    i += 1;
  }
  return i < str.length && FORMULA_CHARS.has(str[i]);
}

function clampString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return stripControlChars(val, true).slice(0, maxLen);
}

/**
 * Neutralize OWASP Spreadsheet/CSV Formula Injection in string cells opened by Excel or Sheets.
 * Numeric and boolean cells remain untouched so typed figures preserve formatting.
 */
export function sanitizeSpreadsheetCell(value: unknown): string | number | boolean {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : '';
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (value === null || value === undefined) {
    return '';
  }
  const str = String(value).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (startsWithFormulaTrigger(str)) {
    return `'${str}`;
  }
  return str;
}

export function sanitizeSpreadsheetRow<T extends Record<string, unknown>>(
  row: T
): Record<string, string | number | boolean> {
  const safe: Record<string, string | number | boolean> = {};
  for (const key of Object.keys(row)) {
    if (DANGEROUS_KEYS.has(key)) continue;
    safe[key] = sanitizeSpreadsheetCell(row[key]);
  }
  return safe;
}

/**
 * Escape text safely for RFC-5545 iCalendar properties, blocking CR/LF header injection.
 */
export function escapeIcsText(value: unknown): string {
  const normalized = stripControlChars(
    String(value ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n'),
    true
  );
  return normalized
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

export function sanitizeIcsSingleLine(value: unknown, maxLen = 160): string {
  return stripControlChars(String(value ?? '').replace(/[\r\n]+/g, ' '), false)
    .trim()
    .slice(0, maxLen);
}

export function parseWorkspaceBackupJson(
  rawText: string
): { ok: true; store: WorkspaceStore } | { ok: false; error: string } {
  if (!rawText || rawText.length > MAX_BACKUP_JSON_BYTES) {
    return { ok: false, error: 'Backup file is empty or exceeds the 5 MB safety limit.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'Backup file is not valid JSON.' };
  }

  if (!isPlainRecord(parsed) || hasDangerousOwnKey(parsed)) {
    return { ok: false, error: 'Backup JSON has an invalid root structure.' };
  }

  if (!isPlainRecord(parsed.deals) || hasDangerousOwnKey(parsed.deals)) {
    return { ok: false, error: 'Backup JSON must contain a valid "deals" object.' };
  }

  const dealKeys = Object.keys(parsed.deals);
  if (dealKeys.length > MAX_BACKUP_DEALS) {
    return { ok: false, error: `Backup exceeds the ${MAX_BACKUP_DEALS} deal limit.` };
  }

  const safeDeals: Record<string, DealWorkflowState> = {};
  for (const key of dealKeys) {
    if (DANGEROUS_KEYS.has(key) || !key || key.length > 160) {
      return { ok: false, error: 'Backup contains an invalid deal identifier.' };
    }
    const entry = parsed.deals[key];
    if (!isPlainRecord(entry) || hasDangerousOwnKey(entry)) {
      return { ok: false, error: 'Backup contains a malformed deal entry.' };
    }

    const stage: DealStage = VALID_STAGES.has(entry.stage as DealStage)
      ? (entry.stage as DealStage)
      : 'New';

    const rawChecklist = isPlainRecord(entry.checklist) && !hasDangerousOwnKey(entry.checklist)
      ? entry.checklist
      : {};
    const checklist: DealChecklist = {
      platinum: false,
      mayorsPermit: false,
      taxClearance: false,
      slcc: false,
      nfcc: false,
      bidSecurity: false,
    };
    for (const cKey of CHECKLIST_KEYS) {
      checklist[cKey] = Boolean(rawChecklist[cKey]);
    }

    const pushedAt = clampString(entry.lastWebhookPushedAt, 40);
    safeDeals[key] = {
      stage,
      noBidReason: stage === 'No-Bid' ? clampString(entry.noBidReason, 120) : '',
      owner: clampString(entry.owner, 80),
      notes: clampString(entry.notes, 4000),
      checklist,
      updatedAt: clampString(entry.updatedAt, 40),
      ...(pushedAt ? { lastWebhookPushedAt: pushedAt } : {}),
    };
  }

  const theme =
    parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'system'
      ? parsed.theme
      : 'system';

  const isoDateOrEmpty = (v: unknown): string =>
    typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';

  const rawElig =
    isPlainRecord(parsed.eligibility) && !hasDangerousOwnKey(parsed.eligibility)
      ? parsed.eligibility
      : {};
  const eligibility: EligibilityProfile = {
    platinumExpiry: isoDateOrEmpty(rawElig.platinumExpiry),
    mayorsPermitExpiry: isoDateOrEmpty(rawElig.mayorsPermitExpiry),
    taxClearanceExpiry: isoDateOrEmpty(rawElig.taxClearanceExpiry),
    nfccExpiry: isoDateOrEmpty(rawElig.nfccExpiry),
    pcabLicenseExpiry: isoDateOrEmpty(rawElig.pcabLicenseExpiry),
  };

  let webhookUrl = '';
  if (typeof parsed.webhookUrl === 'string' && parsed.webhookUrl.trim()) {
    const trimmed = parsed.webhookUrl.trim().slice(0, 320);
    try {
      const u = new URL(trimmed);
      if (u.protocol === 'https:' && !u.username && !u.password) {
        webhookUrl = u.toString();
      }
    } catch {
      webhookUrl = '';
    }
  }

  return {
    ok: true,
    store: {
      version: 1,
      theme,
      sidebarCollapsed: typeof parsed.sidebarCollapsed === 'boolean' ? parsed.sidebarCollapsed : false,
      eligibility,
      webhookUrl,
      deals: safeDeals,
    },
  };
}

export function normalizeRemoteCsvUrl(
  rawUrl: string
): { ok: true; fetchUrl: string; suggestedName: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1024) {
    return { ok: false, error: 'Enter a valid HTTPS CSV or Google Sheet link.' };
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, error: 'URL format is invalid.' };
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    return { ok: false, error: 'Only HTTPS links without embedded credentials are allowed.' };
  }
  const host = url.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/.test(host) ||
    host === '[::1]'
  ) {
    return { ok: false, error: 'Private or local network URLs cannot be fetched.' };
  }

  // Convert standard Google Sheets links cleanly to direct CSV export URL
  if (host === 'docs.google.com') {
    const sheetMatch = /^\/spreadsheets\/d\/([A-Za-z0-9_-]+)/.exec(url.pathname);
    if (sheetMatch) {
      if (url.pathname.includes('/pub')) {
        url.searchParams.set('output', 'csv');
        return { ok: true, fetchUrl: url.toString(), suggestedName: 'google_sheet_philgeps.csv' };
      }
      const gidMatch = /gid=(\d+)/.exec(url.search || url.hash);
      const gidParam = gidMatch ? `&gid=${gidMatch[1]}` : '';
      return {
        ok: true,
        fetchUrl: `https://docs.google.com/spreadsheets/d/${sheetMatch[1]}/export?format=csv${gidParam}`,
        suggestedName: 'google_sheet_philgeps.csv',
      };
    }
  }

  return { ok: true, fetchUrl: url.toString(), suggestedName: 'remote_philgeps_feed.csv' };
}

export function validateCsvUploadFiles(
  files: File[]
): { ok: true; csvFiles: File[] } | { ok: false; error: string } {
  const csvFiles = files.filter((f) => f.name.toLowerCase().endsWith('.csv'));
  if (!csvFiles.length) {
    return { ok: false, error: 'Select .csv exports from PhilGEPS 1.5 or mPhilGEPS' };
  }
  if (csvFiles.length > MAX_CSV_UPLOAD_FILES) {
    return {
      ok: false,
      error: `Select at most ${MAX_CSV_UPLOAD_FILES} CSV files at once.`,
    };
  }
  let totalBytes = 0;
  for (const file of csvFiles) {
    if (file.size > MAX_CSV_FILE_BYTES) {
      return {
        ok: false,
        error: `"${file.name}" exceeds the 50 MB per-file browser limit.`,
      };
    }
    totalBytes += file.size;
  }
  if (totalBytes > MAX_CSV_TOTAL_BYTES) {
    return {
      ok: false,
      error: 'Combined CSV upload exceeds the 100 MB browser memory limit.',
    };
  }
  return { ok: true, csvFiles };
}
