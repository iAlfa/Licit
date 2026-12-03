import Papa from 'papaparse';
import type {
  CompactOpenTender,
  ExceptionRecord,
  LiveRulesConfig,
  PipelineMetrics,
  QualifiedBid,
  SlaTier,
  TriageBundle,
  VerticalPreset,
} from '../types.ts';
import { evaluateSlccStatus } from './eligibility.ts';
import {
  PHILIPPINE_HOLIDAYS,
  PREFERRED_MODES,
  PRIORITY_AGENCIES,
  PRIORITY_REGIONS,
  VERTICAL_PRESETS,
} from './presets.ts';
import { sanitizeSpreadsheetRow } from './security.ts';

export { evaluateSlccStatus };

const NULL_SENTINELS = new Set(['', 'null', 'none', 'n/a', 'na', '-', '--']);
const CANCELLED_OR_FAILED = new Set(['cancelled', 'canceled', 'failed']);
const CLOSED_TERMINAL = new Set(['closed', 'awarded', 'concluded']);
const VALID_REF_RE = /^[A-Za-z0-9][A-Za-z0-9\-_]{1,39}$/;
const CURRENCY_PREFIX_RE = /^(?:php|ph₱|₱|p\s+)/i;

const MONTH_MAP: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

const REGION_CANONICAL_MAP: Record<string, string> = {
  ncr: 'NCR',
  car: 'CAR',
  barmm: 'BARMM',
  armm: 'BARMM',
  caraga: 'Caraga',
  'negros island region': 'Negros Island Region',
  'region i': 'Region I',
  'region ii': 'Region II',
  'region iii': 'Region III',
  'region iv-a': 'Region IV-A',
  'region iv-b': 'Region IV-B',
  'region v': 'Region V',
  'region vi': 'Region VI',
  'region vii': 'Region VII',
  'region viii': 'Region VIII',
  'region ix': 'Region IX',
  'region x': 'Region X',
  'region xi': 'Region XI',
  'region xii': 'Region XII',
  'region xiii': 'Caraga',
};

const SLA_SORT_ORDER: Record<SlaTier, number> = {
  CRITICAL: 0,
  HIGH: 1,
  STANDARD: 2,
};

const SLA_ACTION: Record<SlaTier, string> = {
  CRITICAL: 'Escalate today: immediate Bid/No-Bid decision & request bid docs',
  HIGH: 'Assign account owner within 24h; initiate technical & pricing prep',
  STANDARD: 'Queue for weekly bid review; validate specs & pre-bid schedule',
};

interface ManilaDateTime {
  epochMs: number;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  isoDate: string;
  formattedDateTime: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function makeManilaDateTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number
): ManilaDateTime | null {
  const utcCheck = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
  if (
    utcCheck.getUTCFullYear() !== year ||
    utcCheck.getUTCMonth() !== month - 1 ||
    utcCheck.getUTCDate() !== day
  ) {
    return null;
  }
  const epochMs = Date.UTC(year, month - 1, day, hour - 8, minute, 0);
  const isoDate = `${year}-${pad2(month)}-${pad2(day)}`;
  return {
    epochMs,
    year,
    month,
    day,
    hour,
    minute,
    isoDate,
    formattedDateTime: `${isoDate} ${pad2(hour)}:${pad2(minute)} PHT`,
  };
}

function parseAsOfDateTime(raw: string): ManilaDateTime {
  let m = /^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})/.exec(raw.trim());
  if (m) {
    const dt = makeManilaDateTime(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]));
    if (dt) return dt;
  }
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (m) {
    const dt = makeManilaDateTime(Number(m[1]), Number(m[2]), Number(m[3]), 9, 0);
    if (dt) return dt;
  }
  const nowPhtMs = Date.now() + 8 * 3600 * 1000;
  const d = new Date(nowPhtMs);
  return makeManilaDateTime(
    d.getUTCFullYear(),
    d.getUTCMonth() + 1,
    d.getUTCDate(),
    d.getUTCHours(),
    d.getUTCMinutes()
  )!;
}

function cleanText(raw: string | undefined): string {
  if (!raw) return '';
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  return NULL_SENTINELS.has(cleaned.toLowerCase()) ? '' : cleaned;
}

function normalizeRegion(raw: string | undefined): string {
  const cleaned = cleanText(raw);
  if (!cleaned) return '';
  return REGION_CANONICAL_MAP[cleaned.toLowerCase()] ?? cleaned;
}

function parseAbcPhp(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (NULL_SENTINELS.has(trimmed.toLowerCase())) return null;
  const stripped = trimmed.replace(CURRENCY_PREFIX_RE, '').replace(/[,\s]/g, '');
  if (!stripped) return null;
  const val = Number(stripped);
  if (!Number.isFinite(val)) return null;
  return Math.round(val * 100) / 100;
}

function parsePhilgepsDate(
  raw: string | undefined,
  isClosing: boolean
): { dt: ManilaDateTime | null; timeAssumed: boolean } {
  if (!raw) return { dt: null, timeAssumed: false };
  const text = raw.trim().replace(/\s+/g, ' ');
  if (NULL_SENTINELS.has(text.toLowerCase())) return { dt: null, timeAssumed: false };

  let m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})\s+(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(text);
  if (m) {
    const mon = MONTH_MAP[m[2].toLowerCase()];
    if (mon !== undefined) {
      let hr = Number(m[4]);
      const ap = m[6].toUpperCase();
      if (ap === 'PM' && hr < 12) hr += 12;
      if (ap === 'AM' && hr === 12) hr = 0;
      return {
        dt: makeManilaDateTime(Number(m[3]), mon + 1, Number(m[1]), hr, Number(m[5])),
        timeAssumed: false,
      };
    }
  }

  m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/i.exec(text);
  if (m) {
    const mon = MONTH_MAP[m[2].toLowerCase()];
    if (mon !== undefined) {
      return {
        dt: makeManilaDateTime(Number(m[3]), mon + 1, Number(m[1]), isClosing ? 17 : 0, 0),
        timeAssumed: isClosing,
      };
    }
  }

  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(text);
  if (m) {
    let hr = Number(m[4]);
    const ap = m[6].toUpperCase();
    if (ap === 'PM' && hr < 12) hr += 12;
    if (ap === 'AM' && hr === 12) hr = 0;
    return {
      dt: makeManilaDateTime(Number(m[3]), Number(m[2]), Number(m[1]), hr, Number(m[5])),
      timeAssumed: false,
    };
  }

  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (m) {
    return {
      dt: makeManilaDateTime(Number(m[3]), Number(m[2]), Number(m[1]), isClosing ? 17 : 0, 0),
      timeAssumed: isClosing,
    };
  }

  m = /^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i.exec(text);
  if (m) {
    let hr = Number(m[4]);
    const ap = m[6].toUpperCase();
    if (ap === 'PM' && hr < 12) hr += 12;
    if (ap === 'AM' && hr === 12) hr = 0;
    return {
      dt: makeManilaDateTime(Number(m[1]), Number(m[2]), Number(m[3]), hr, Number(m[5])),
      timeAssumed: false,
    };
  }

  m = /^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(text);
  if (m) {
    return {
      dt: makeManilaDateTime(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])),
      timeAssumed: false,
    };
  }

  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (m) {
    return {
      dt: makeManilaDateTime(Number(m[1]), Number(m[2]), Number(m[3]), isClosing ? 17 : 0, 0),
      timeAssumed: isClosing,
    };
  }

  return { dt: null, timeAssumed: false };
}

function countBusinessDaysRemaining(asOf: ManilaDateTime, closing: ManilaDateTime): number {
  if (closing.epochMs < asOf.epochMs) {
    if (closing.isoDate === asOf.isoDate) return -1;
    let days = 0;
    const cursor = new Date(Date.UTC(closing.year, closing.month - 1, closing.day + 1));
    const endMs = Date.UTC(asOf.year, asOf.month - 1, asOf.day);
    while (cursor.getTime() <= endMs) {
      const dow = cursor.getUTCDay();
      const iso = `${cursor.getUTCFullYear()}-${pad2(cursor.getUTCMonth() + 1)}-${pad2(cursor.getUTCDate())}`;
      if (dow >= 1 && dow <= 5 && !PHILIPPINE_HOLIDAYS.has(iso)) days += 1;
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return -Math.max(days, 1);
  }

  if (closing.isoDate === asOf.isoDate) return 0;
  let days = 0;
  const cursor = new Date(Date.UTC(asOf.year, asOf.month - 1, asOf.day + 1));
  const endMs = Date.UTC(closing.year, closing.month - 1, closing.day);
  while (cursor.getTime() <= endMs) {
    const dow = cursor.getUTCDay();
    const iso = `${cursor.getUTCFullYear()}-${pad2(cursor.getUTCMonth() + 1)}-${pad2(cursor.getUTCDate())}`;
    if (dow >= 1 && dow <= 5 && !PHILIPPINE_HOLIDAYS.has(iso)) days += 1;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compileKeywordMatchers(keywords: string[]): Array<{ kw: string; re: RegExp }> {
  return keywords
    .map((k) => k.trim())
    .filter(Boolean)
    .map((kw) => ({
      kw,
      re: new RegExp(`(?<![a-z0-9])${escapeRegExp(kw.toLowerCase())}(?![a-z0-9])`),
    }));
}

export interface BrowserTriageProgress {
  fileIndex: number;
  totalFiles: number;
  fileName: string;
  rowsProcessed: number;
  phase: 'reading' | 'processing' | 'scoring';
}

export interface CsvSchemaInspection {
  fileName: string;
  sizeBytes: number;
  detectedPortal: 'PhilGEPS 1.5' | 'mPhilGEPS' | 'Unrecognized';
  headerCount: number;
  missingRequiredColumns: string[];
  ok: boolean;
}

export interface BrowserTriageOptions {
  preset: VerticalPreset;
  minAbcPhp: number;
  maxAbcPhp: number;
  minBusinessDaysBuffer: number;
  asOfDate: string;
  historicalReplayMode: boolean;
  maxSlccPhp?: number | null;
  hideExceedsSlcc?: boolean;
}

/** Deterministic triage over validated open tenders (powers both live CSV drop-in and live rule tuning). */
export function triageCompactOpenTenders(
  openTenders: CompactOpenTender[],
  baseMetrics: Pick<
    PipelineMetrics,
    | 'as_of_datetime_pht'
    | 'historical_replay_mode'
    | 'input_files'
    | 'raw_rows_ingested'
    | 'future_published_excluded_rows'
    | 'quarantined_rows'
    | 'valid_line_item_rows'
    | 'rolled_up_line_items'
    | 'exception_breakdown'
  >,
  preset: VerticalPreset,
  rules: Pick<
    LiveRulesConfig,
    'minAbcPhp' | 'maxAbcPhp' | 'minBusinessDaysBuffer' | 'maxSlccPhp' | 'hideExceedsSlcc'
  >
): { metrics: PipelineMetrics; qualified_bids: QualifiedBid[] } {
  const asOf = parseAsOfDateTime(baseMetrics.as_of_datetime_pht);
  const allowedClassSet = new Set(preset.allowedClassifications.map((c) => c.toLowerCase()));
  const targetCatSet = new Set(preset.targetCategories.map((c) => c.toLowerCase()));
  const includeMatchers = compileKeywordMatchers(preset.includeKeywords);
  const excludeMatchers = compileKeywordMatchers(preset.excludeKeywords);

  const disqualCounts: Record<string, number> = {};
  const incDisqual = (k: string) => {
    disqualCounts[k] = (disqualCounts[k] ?? 0) + 1;
  };
  let insufficientLeadTime = 0;

  const staged: Array<{ bid: QualifiedBid; sortTier: number }> = [];
  let totalOpenAbc = 0;

  const sweetMin = Math.max(rules.minAbcPhp, Math.min(preset.sweetSpotMinAbcPhp, rules.maxAbcPhp));
  const sweetMax = Math.max(sweetMin, Math.min(preset.sweetSpotMaxAbcPhp, rules.maxAbcPhp));

  for (const t of openTenders) {
    totalOpenAbc += t.abc;
    const { dt: closeDt } = parsePhilgepsDate(t.close, true);
    if (!closeDt) {
      incDisqual('EXPIRED_PAST_CLOSING');
      continue;
    }

    const bizDays = countBusinessDaysRemaining(asOf, closeDt);
    if (bizDays < 0) {
      incDisqual('EXPIRED_PAST_CLOSING');
      continue;
    }

    const slaTier: SlaTier = bizDays <= 3 ? 'CRITICAL' : bizDays <= 7 ? 'HIGH' : 'STANDARD';

    if (allowedClassSet.size && !allowedClassSet.has(t.cls.toLowerCase())) {
      incDisqual('OUT_OF_SCOPE_CLASSIFICATION');
      continue;
    }
    if (t.abc < rules.minAbcPhp) {
      incDisqual('BELOW_MIN_ABC');
      continue;
    }
    if (t.abc > rules.maxAbcPhp) {
      incDisqual('ABOVE_MAX_ABC');
      continue;
    }

    const searchable = `${t.title} ${t.items}`.toLowerCase();
    if (excludeMatchers.some(({ re }) => re.test(searchable))) {
      incDisqual('EXCLUDED_KEYWORD_MATCH');
      continue;
    }

    const categoryMatch = targetCatSet.has(t.cat.toLowerCase());
    const matchedKws: string[] = [];
    for (const { kw, re } of includeMatchers) {
      if (re.test(searchable)) matchedKws.push(kw);
    }
    if (!categoryMatch && matchedKws.length < 2) {
      incDisqual('NON_TARGET_VERTICAL');
      continue;
    }

    if (bizDays < rules.minBusinessDaysBuffer) {
      incDisqual('INSUFFICIENT_LEAD_TIME');
      insufficientLeadTime += 1;
      continue;
    }

    const slccStatus = evaluateSlccStatus(t.mode, t.abc, rules.maxSlccPhp);
    if (rules.hideExceedsSlcc && slccStatus === 'NEEDS_JV') {
      incDisqual('EXCEEDS_2X_SLCC');
      continue;
    }

    const priorityRegionMatch = PRIORITY_REGIONS.has(t.reg.toLowerCase());
    const peLower = t.pe.toLowerCase();
    const priorityAgencyMatch = PRIORITY_AGENCIES.some((ag) => peLower.includes(ag));

    const budgetPts = t.abc >= sweetMin && t.abc <= sweetMax ? 35 : 20;
    const fitPts = categoryMatch
      ? 20 + (matchedKws.length >= 2 ? 15 : matchedKws.length === 1 ? 10 : 0)
      : 15;
    const slaPts = slaTier === 'CRITICAL' ? 20 : slaTier === 'HIGH' ? 15 : 10;
    const geoModePts =
      (priorityRegionMatch ? 6 : 2) + (PREFERRED_MODES.has(t.mode.toLowerCase()) ? 4 : 0);
    const totalScore = Math.min(100, budgetPts + fitPts + slaPts + geoModePts);

    const calDays = Math.round(
      (Date.UTC(closeDt.year, closeDt.month - 1, closeDt.day) -
        Date.UTC(asOf.year, asOf.month - 1, asOf.day)) /
        86_400_000
    );

    staged.push({
      sortTier: SLA_SORT_ORDER[slaTier],
      bid: {
        rank: 0,
        sla_tier: slaTier,
        lead_score: totalScore,
        score_breakdown: `Budget:${budgetPts} | Fit:${fitPts} | SLA:${slaPts} | Geo/Mode:${geoModePts}`,
        business_days_remaining: bizDays,
        calendar_days_remaining: calDays,
        source_system: t.s,
        bid_reference_no: t.r,
        solicitation_no: t.sol,
        procuring_entity: t.pe,
        region: t.reg || 'Unspecified',
        area_of_delivery: t.area || t.prov || t.reg || 'Unspecified',
        notice_title: t.title,
        classification: t.cls,
        procurement_mode: t.mode,
        procurement_category: t.cat,
        abc_php: t.abc,
        published_date_pht: t.pub,
        closing_datetime_pht: `${closeDt.formattedDateTime}${t.eod ? ' (EOD assumed)' : ''}`,
        delivery_period: t.del,
        line_item_count: t.cnt,
        matched_category: categoryMatch,
        matched_keywords: matchedKws.slice(0, 6).join(', '),
        priority_region_match: priorityRegionMatch,
        priority_agency_match: priorityAgencyMatch,
        notice_status_at_export: t.st,
        recommended_action: SLA_ACTION[slaTier],
        slcc_status: slccStatus,
      },
    });
  }

  staged.sort((a, b) => {
    if (a.sortTier !== b.sortTier) return a.sortTier - b.sortTier;
    if (a.bid.lead_score !== b.bid.lead_score) return b.bid.lead_score - a.bid.lead_score;
    if (a.bid.business_days_remaining !== b.bid.business_days_remaining) {
      return a.bid.business_days_remaining - b.bid.business_days_remaining;
    }
    if (a.bid.abc_php !== b.bid.abc_php) return b.bid.abc_php - a.bid.abc_php;
    return a.bid.bid_reference_no.localeCompare(b.bid.bid_reference_no);
  });

  const qualifiedBids: QualifiedBid[] = staged.map((item, idx) => ({
    ...item.bid,
    rank: idx + 1,
  }));

  const slaBreakdown = {
    CRITICAL: 0,
    HIGH: 0,
    STANDARD: 0,
    EXPIRED: baseMetrics.exception_breakdown.EXPIRED_PAST_CLOSING ?? 0,
  };
  const slaAbc = { CRITICAL: 0, HIGH: 0, STANDARD: 0 };
  const sourceSystemBreakdown: Record<string, number> = {};
  const agencyMap = new Map<string, { bids: number; crit: number; abc: number }>();
  const regionMap = new Map<string, { bids: number; abc: number }>();
  const catMap = new Map<string, { bids: number; abc: number }>();

  let qualAbc = 0;
  for (const b of qualifiedBids) {
    qualAbc += b.abc_php;
    slaBreakdown[b.sla_tier] += 1;
    slaAbc[b.sla_tier] += b.abc_php;
    sourceSystemBreakdown[b.source_system] = (sourceSystemBreakdown[b.source_system] ?? 0) + 1;

    const ag = agencyMap.get(b.procuring_entity) ?? { bids: 0, crit: 0, abc: 0 };
    ag.bids += 1;
    if (b.sla_tier === 'CRITICAL') ag.crit += 1;
    ag.abc += b.abc_php;
    agencyMap.set(b.procuring_entity, ag);

    const rg = regionMap.get(b.region) ?? { bids: 0, abc: 0 };
    rg.bids += 1;
    rg.abc += b.abc_php;
    regionMap.set(b.region, rg);

    const ct = catMap.get(b.procurement_category) ?? { bids: 0, abc: 0 };
    ct.bids += 1;
    ct.abc += b.abc_php;
    catMap.set(b.procurement_category, ct);
  }

  const uniqueOpen = openTenders.length;
  const disqualTotal = Object.values(disqualCounts).reduce((s, v) => s + v, 0);
  const nowPht = parseAsOfDateTime('');

  const metrics: PipelineMetrics = {
    run_timestamp_pht: nowPht.formattedDateTime,
    as_of_datetime_pht: asOf.formattedDateTime,
    historical_replay_mode: baseMetrics.historical_replay_mode,
    supplier_vertical: preset.vertical,
    input_files: baseMetrics.input_files,
    raw_rows_ingested: baseMetrics.raw_rows_ingested,
    future_published_excluded_rows: baseMetrics.future_published_excluded_rows,
    quarantined_rows: baseMetrics.quarantined_rows,
    valid_line_item_rows: baseMetrics.valid_line_item_rows,
    unique_open_tenders: uniqueOpen,
    rolled_up_line_items: baseMetrics.rolled_up_line_items,
    qualified_tenders: qualifiedBids.length,
    disqualified_tenders: disqualTotal,
    insufficient_lead_time_tenders: insufficientLeadTime,
    qualification_rate_pct: uniqueOpen ? Math.round((qualifiedBids.length / uniqueOpen) * 10000) / 100 : 0,
    total_open_abc_php: Math.round(totalOpenAbc * 100) / 100,
    qualified_pipeline_abc_php: Math.round(qualAbc * 100) / 100,
    sla_breakdown: slaBreakdown,
    sla_abc_breakdown: {
      CRITICAL: Math.round(slaAbc.CRITICAL * 100) / 100,
      HIGH: Math.round(slaAbc.HIGH * 100) / 100,
      STANDARD: Math.round(slaAbc.STANDARD * 100) / 100,
    },
    exception_breakdown: baseMetrics.exception_breakdown,
    disqualification_breakdown: Object.fromEntries(
      Object.entries(disqualCounts).sort((a, b) => b[1] - a[1])
    ),
    source_system_breakdown: sourceSystemBreakdown,
    top_agencies: [...agencyMap.entries()]
      .map(([agency, v]) => ({
        agency,
        qualified_bids: v.bids,
        critical_bids: v.crit,
        total_abc_php: Math.round(v.abc * 100) / 100,
      }))
      .sort((a, b) => b.total_abc_php - a.total_abc_php || b.qualified_bids - a.qualified_bids)
      .slice(0, 8),
    region_breakdown: [...regionMap.entries()]
      .map(([region, v]) => ({
        region,
        qualified_bids: v.bids,
        total_abc_php: Math.round(v.abc * 100) / 100,
      }))
      .sort((a, b) => b.qualified_bids - a.qualified_bids || b.total_abc_php - a.total_abc_php),
    category_breakdown: [...catMap.entries()]
      .map(([category, v]) => ({
        category,
        qualified_bids: v.bids,
        total_abc_php: Math.round(v.abc * 100) / 100,
      }))
      .sort((a, b) => b.qualified_bids - a.qualified_bids || b.total_abc_php - a.total_abc_php)
      .slice(0, 8),
  };

  return { metrics, qualified_bids: qualifiedBids };
}

export function reTriageBundle(bundle: TriageBundle, rules: LiveRulesConfig): TriageBundle {
  if (!bundle.open_tenders || bundle.open_tenders.length === 0) return bundle;
  const preset = VERTICAL_PRESETS.find((p) => p.id === rules.presetId) ?? VERTICAL_PRESETS[0];
  const { metrics, qualified_bids } = triageCompactOpenTenders(
    bundle.open_tenders,
    bundle.metrics,
    preset,
    rules
  );
  return {
    ...bundle,
    metrics,
    qualified_bids,
  };
}

const REQUIRED_BASE_COLUMNS = [
  'Bid Reference No.',
  'Procuring Entity (PE)',
  'Notice Title',
  'Published Date',
  'Closing Date',
  'Bid Notice Status',
] as const;

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function analyzeHeaders(
  fileName: string,
  sizeBytes: number,
  rawHeaders: string[]
): CsvSchemaInspection {
  const headers = rawHeaders.map((h) => h.replace(/^\uFEFF/, '').trim()).filter(Boolean);
  const headerSet = new Set(headers);
  const hasMphil = headerSet.has('Approved Budget for the Contract (ABC)');
  const hasLegacy = headerSet.has('Approved Budget of the Contract');

  const detectedPortal: CsvSchemaInspection['detectedPortal'] = hasMphil
    ? 'mPhilGEPS'
    : hasLegacy
      ? 'PhilGEPS 1.5'
      : 'Unrecognized';

  const missingRequiredColumns: string[] = [];
  for (const col of REQUIRED_BASE_COLUMNS) {
    if (!headerSet.has(col)) missingRequiredColumns.push(col);
  }
  if (!hasMphil && !hasLegacy) {
    missingRequiredColumns.push(
      'Approved Budget of the Contract (PhilGEPS 1.5) or Approved Budget for the Contract (ABC) (mPhilGEPS)'
    );
  }

  return {
    fileName,
    sizeBytes,
    detectedPortal,
    headerCount: headers.length,
    missingRequiredColumns,
    ok: detectedPortal !== 'Unrecognized' && missingRequiredColumns.length === 0,
  };
}

export async function inspectCsvFiles(files: File[]): Promise<CsvSchemaInspection[]> {
  const results: CsvSchemaInspection[] = [];
  for (const file of files) {
    const headChunk = await file.slice(0, 65_536).text();
    const parsed = Papa.parse<string[]>(headChunk, {
      header: false,
      skipEmptyLines: true,
      preview: 2,
    });
    const firstRow = parsed.data[0] ?? [];
    results.push(analyzeHeaders(file.name, file.size, firstRow));
  }
  return results;
}

async function parseCsvFile(file: File): Promise<string[][]> {
  const text = await file.text();
  const parsed = Papa.parse<string[]>(text, {
    header: false,
    skipEmptyLines: true,
  });
  return parsed.data;
}

export async function runBrowserTriage(
  files: File[],
  options: BrowserTriageOptions,
  onProgress?: (progress: BrowserTriageProgress) => void
): Promise<TriageBundle> {
  if (!files.length) {
    throw new Error('Select at least one official PhilGEPS 1.5 or mPhilGEPS CSV file.');
  }

  const asOf = parseAsOfDateTime(options.asOfDate);
  const exceptions: ExceptionRecord[] = [];
  const tendersByKey = new Map<string, CompactOpenTender & { closeEpochMs: number; itemNames: string[] }>();
  const seenLineKeys = new Set<string>();

  let rawRowsIngested = 0;
  let validLineItemRows = 0;
  let futurePublishedExcluded = 0;
  let rolledUpLineItems = 0;
  const inputFileNames: string[] = [];

  for (let fileIdx = 0; fileIdx < files.length; fileIdx += 1) {
    const file = files[fileIdx];
    onProgress?.({
      fileIndex: fileIdx + 1,
      totalFiles: files.length,
      fileName: file.name,
      rowsProcessed: rawRowsIngested,
      phase: 'reading',
    });
    await yieldToMainThread();

    const matrix = await parseCsvFile(file);
    if (matrix.length < 2) {
      throw new Error(`CSV file '${file.name}' has no data rows.`);
    }

    const headers = matrix[0].map((h) => h.replace(/^\uFEFF/, '').trim());
    const inspection = analyzeHeaders(file.name, file.size, headers);
    if (!inspection.ok) {
      throw new Error(
        `Schema mismatch in '${file.name}': missing required column(s): ${inspection.missingRequiredColumns.join(', ')}.`
      );
    }

    const colMap = new Map<string, number>();
    headers.forEach((h, idx) => {
      if (!colMap.has(h)) colMap.set(h, idx);
    });

    const sourceSystem: 'PhilGEPS 1.5' | 'mPhilGEPS' =
      inspection.detectedPortal === 'mPhilGEPS' ? 'mPhilGEPS' : 'PhilGEPS 1.5';

    inputFileNames.push(file.name);

    const cell = (row: string[], ...names: string[]): string => {
      for (const n of names) {
        const i = colMap.get(n);
        if (i !== undefined && i < row.length) return (row[i] ?? '').trim();
      }
      return '';
    };

    for (let rIdx = 1; rIdx < matrix.length; rIdx += 1) {
      if (rIdx % 2000 === 0) {
        onProgress?.({
          fileIndex: fileIdx + 1,
          totalFiles: files.length,
          fileName: file.name,
          rowsProcessed: rawRowsIngested,
          phase: 'processing',
        });
        await yieldToMainThread();
      }
      const row = matrix[rIdx];
      if (!row.some((c) => c && c.trim().length > 0)) continue;
      rawRowsIngested += 1;

      const refRaw = cell(row, 'Bid Reference No.');
      const peRaw = cell(row, 'Procuring Entity (PE)');
      const titleRaw = cell(row, 'Notice Title');
      const abcRaw = cell(
        row,
        'Approved Budget of the Contract',
        'Approved Budget for the Contract (ABC)'
      );
      const pubRaw = cell(row, 'Published Date');
      const closeRaw = cell(row, 'Closing Date');
      const statusRaw = cell(row, 'Bid Notice Status');

      const pushException = (code: string, reason: string) => {
        exceptions.push({
          source_file: file.name,
          source_system: sourceSystem,
          row_number: rIdx,
          bid_reference_no: refRaw,
          procuring_entity: peRaw,
          notice_title: titleRaw,
          abc_raw: abcRaw,
          published_date_raw: pubRaw,
          closing_date_raw: closeRaw,
          bid_notice_status: statusRaw,
          exception_code: code,
          exception_reason: reason,
        });
      };

      const refNo = cleanText(refRaw);
      const isZeroRef = /^\d+$/.test(refNo) && Number(refNo) === 0;
      if (!refNo || isZeroRef || !VALID_REF_RE.test(refNo)) {
        pushException(
          'INVALID_REFERENCE_ID',
          `Missing or invalid Bid Reference No. ('${refRaw}'); e.g., PhilGEPS 1.5 assigns '0' to AMP award-only rows.`
        );
        continue;
      }

      const pe = cleanText(peRaw);
      const title = cleanText(titleRaw);
      if (!pe || !title) {
        pushException('MISSING_REQUIRED_FIELD', 'Missing Procuring Entity or Notice Title.');
        continue;
      }

      const { dt: pubDt } = parsePhilgepsDate(pubRaw, false);
      if (!pubDt) {
        pushException(
          'MISSING_OR_INVALID_PUBLISHED_DATE',
          `Missing or unparseable Published Date ('${pubRaw}').`
        );
        continue;
      }

      const { dt: closeDt, timeAssumed } = parsePhilgepsDate(closeRaw, true);
      if (!closeDt) {
        pushException(
          'MISSING_OR_INVALID_CLOSING_DATE',
          `Missing or unparseable Closing Date ('${closeRaw}').`
        );
        continue;
      }

      if (closeDt.epochMs < pubDt.epochMs) {
        pushException(
          'CLOSING_BEFORE_PUBLISHED',
          `Closing Date (${closeDt.formattedDateTime}) precedes Published Date (${pubDt.isoDate}).`
        );
        continue;
      }

      const abcPhp = parseAbcPhp(abcRaw);
      if (abcPhp === null || abcPhp <= 0) {
        pushException(
          'INVALID_ABC_AMOUNT',
          `Malformed, missing, or non-positive ABC amount ('${abcRaw}').`
        );
        continue;
      }

      if (pubDt.epochMs > asOf.epochMs) {
        futurePublishedExcluded += 1;
        continue;
      }

      const statusClean = cleanText(statusRaw);
      const statusLower = statusClean.toLowerCase();
      if (CANCELLED_OR_FAILED.has(statusLower)) {
        pushException(
          'CANCELLED_OR_FAILED_NOTICE',
          `Bid notice status is '${statusClean}' (non-actionable).`
        );
        continue;
      }
      if (!options.historicalReplayMode && CLOSED_TERMINAL.has(statusLower)) {
        pushException(
          'ALREADY_CLOSED_STATUS',
          `Bid notice status is already '${statusClean}' in live export mode.`
        );
        continue;
      }

      if (closeDt.epochMs < asOf.epochMs) {
        pushException(
          'EXPIRED_PAST_CLOSING',
          `Closing deadline (${closeDt.formattedDateTime}) already passed relative to ${asOf.formattedDateTime}.`
        );
        continue;
      }

      const lineNo = cleanText(cell(row, 'Line Item No')).toLowerCase();
      const itemCode = cleanText(cell(row, 'Item Code')).toLowerCase();
      const itemNameClean = cleanText(cell(row, 'Item Name', 'Item/Lot Name'));
      const itemDesc = cleanText(cell(row, 'Item Description', 'Item/Lot Description')).toLowerCase();
      const qty = cleanText(cell(row, 'Quantity')).toLowerCase();
      const itemBudget = cleanText(cell(row, 'Item Budget')).toLowerCase();

      let lineKey: string;
      if (!lineNo && !itemCode && !itemNameClean && !itemDesc) {
        lineKey = `${sourceSystem}||${refNo}||__TENDER_ONLY__`;
      } else if (sourceSystem === 'PhilGEPS 1.5' && lineNo) {
        lineKey = `${sourceSystem}||${refNo}||line_no||${lineNo}`;
      } else {
        lineKey = `${sourceSystem}||${refNo}||${itemCode}||${itemNameClean.toLowerCase()}||${itemDesc}||${qty}||${itemBudget}`;
      }

      if (seenLineKeys.has(lineKey)) {
        pushException(
          'DUPLICATE_RECORD',
          `Duplicate line-item/tender record detected for ${sourceSystem} Bid Reference No. ${refNo}.`
        );
        continue;
      }

      const tenderKey = `${sourceSystem}||${refNo}`;
      const existing = tendersByKey.get(tenderKey);
      if (existing) {
        const abcConflict = Math.abs(existing.abc - abcPhp) > 0.01;
        const closeConflict = existing.closeEpochMs !== closeDt.epochMs;
        if (abcConflict || closeConflict) {
          pushException(
            'CONFLICTING_TENDER_METADATA',
            `Conflicting ABC or Closing Date on repeated Bid Reference No. ${refNo}.`
          );
          continue;
        }
        seenLineKeys.add(lineKey);
        existing.cnt += 1;
        if (itemNameClean && !existing.itemNames.includes(itemNameClean)) {
          existing.itemNames.push(itemNameClean);
        }
        rolledUpLineItems += 1;
        validLineItemRows += 1;
        continue;
      }

      seenLineKeys.add(lineKey);
      tendersByKey.set(tenderKey, {
        s: sourceSystem,
        r: refNo,
        sol: cleanText(cell(row, 'Solicitation No.')),
        pe,
        reg: normalizeRegion(cell(row, 'Region')),
        prov: cleanText(cell(row, 'Province')),
        area: cleanText(cell(row, 'Area of Delivery/Project Location')),
        title,
        cls: cleanText(cell(row, 'Classification')),
        mode: cleanText(cell(row, 'Procurement Mode')),
        cat: cleanText(cell(row, 'Procurement Category')),
        abc: abcPhp,
        pub: pubDt.isoDate,
        close: `${closeDt.isoDate} ${pad2(closeDt.hour)}:${pad2(closeDt.minute)}`,
        eod: timeAssumed,
        del: cleanText(cell(row, 'Delivery Period', 'Delivery Period/Contract Duration')),
        st: statusClean,
        cnt: 1,
        items: '',
        closeEpochMs: closeDt.epochMs,
        itemNames: itemNameClean ? [itemNameClean] : [],
      });
      validLineItemRows += 1;
    }
  }

  const openTenders: CompactOpenTender[] = Array.from(tendersByKey.values()).map((t) => ({
    s: t.s,
    r: t.r,
    sol: t.sol,
    pe: t.pe,
    reg: t.reg,
    prov: t.prov,
    area: t.area,
    title: t.title,
    cls: t.cls,
    mode: t.mode,
    cat: t.cat,
    abc: t.abc,
    pub: t.pub,
    close: t.close,
    eod: t.eod,
    del: t.del,
    st: t.st,
    cnt: t.cnt,
    items:
      t.itemNames.length > 6
        ? `${t.itemNames.slice(0, 6).join('; ')} (+${t.itemNames.length - 6} more)`
        : t.itemNames.join('; '),
  }));

  const exceptionBreakdown: Record<string, number> = {};
  for (const e of exceptions) {
    exceptionBreakdown[e.exception_code] = (exceptionBreakdown[e.exception_code] ?? 0) + 1;
  }

  const { metrics, qualified_bids } = triageCompactOpenTenders(
    openTenders,
    {
      as_of_datetime_pht: asOf.formattedDateTime,
      historical_replay_mode: options.historicalReplayMode,
      input_files: inputFileNames,
      raw_rows_ingested: rawRowsIngested,
      future_published_excluded_rows: futurePublishedExcluded,
      quarantined_rows: exceptions.length,
      valid_line_item_rows: validLineItemRows,
      rolled_up_line_items: rolledUpLineItems,
      exception_breakdown: Object.fromEntries(
        Object.entries(exceptionBreakdown).sort((a, b) => b[1] - a[1])
      ),
    },
    options.preset,
    {
      minAbcPhp: options.minAbcPhp,
      maxAbcPhp: options.maxAbcPhp,
      minBusinessDaysBuffer: options.minBusinessDaysBuffer,
      maxSlccPhp: options.maxSlccPhp ?? null,
      hideExceedsSlcc: options.hideExceedsSlcc ?? false,
    }
  );

  return {
    bundle_source: `Browser-Triage Run (${inputFileNames.join(', ')})`,
    is_custom_upload: true,
    metrics,
    qualified_bids,
    open_tenders: openTenders,
    exceptions_preview: exceptions.slice(0, 300),
    exceptions_total_count: exceptions.length,
    all_exceptions: exceptions,
  };
}

export function triggerCsvDownload<T extends object>(rows: T[], filename: string): void {
  if (!rows.length) return;
  const safeRows = rows.map((row) => sanitizeSpreadsheetRow(row as Record<string, unknown>));
  const csv = Papa.unparse(safeRows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
