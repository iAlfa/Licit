import type { QualifiedBid } from '../types';

const PRESERVED_ACRONYMS = new Set([
  'ICT',
  'IT',
  'DEO',
  'LGU',
  'DOH',
  'DPWH',
  'DICT',
  'DILG',
  'DOST',
  'DSWD',
  'DA',
  'BIR',
  'OFW',
  'BAC',
  'PHP',
  'ABC',
  'SLCC',
  'NFCC',
  'UPS',
  'CCTV',
  'LED',
  'LAN',
  'WAN',
  'NAS',
  'ERP',
  'HRIS',
  'POS',
  'LMS',
  'PC',
  'AC',
  'HV',
  'LV',
  'PRN',
  'RA',
  'AMP',
  'SVP',
  'BSP',
  'GOCC',
  'SUC',
  'NCR',
  'CAR',
  'BARMM',
  'II',
  'III',
  'IV',
  'IV-A',
  'IV-B',
  'VI',
  'VII',
  'VIII',
  'IX',
  'XI',
  'XII',
  'XIII',
  'ISO',
  'PABX',
  'IP',
  'VOIP',
  'TV',
  'HDMI',
  'SSD',
  'HDD',
  'RAM',
  'CPU',
  'GPU',
]);

const LOWERCASE_WORDS = new Set([
  'of',
  'and',
  'for',
  'in',
  'on',
  'at',
  'to',
  'the',
  'by',
  'with',
  'from',
  'or',
  'as',
  'de',
  'del',
  'ng',
  'sa',
  'ni',
]);

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function isMostlyUppercase(text: string): boolean {
  const letters = text.replace(/[^A-Za-z]/g, '');
  if (letters.length < 4) return false;
  const upper = letters.replace(/[^A-Z]/g, '').length;
  return upper / letters.length >= 0.72;
}

function formatToken(token: string, forceCap: boolean): string {
  // Handle slash or hyphenated compounds like 2026-09 or WATER/SEWER
  const cleanUpper = token.toUpperCase();
  const stripped = cleanUpper.replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, '');
  if (!stripped) return token;

  // Preserve dotted abbreviations like P.R. or U.P.
  if (/^([A-Z]\.){2,}$/.test(cleanUpper)) {
    return cleanUpper;
  }

  // Handle hyphenated acronyms/codes (IV-A, PRN-2026, etc.)
  if (PRESERVED_ACRONYMS.has(stripped)) {
    return token.replace(/[A-Za-z0-9-]+/g, (m) =>
      PRESERVED_ACRONYMS.has(m.toUpperCase()) ? m.toUpperCase() : m
    );
  }

  const lower = token.toLowerCase();
  if (!forceCap && LOWERCASE_WORDS.has(lower.replace(/[^a-z]/g, ''))) {
    return lower;
  }

  // Capitalize first letter after optional opening punctuation or hyphen
  return lower.replace(/(^|[-(/"'[])([a-z])/g, (_, prefix: string, ch: string) => {
    return `${prefix}${ch.toUpperCase()}`;
  });
}

/**
 * Normalizes noisy ALL-CAPS PhilGEPS portal agency & notice strings into
 * scannable title/sentence case without altering underlying raw CSV data.
 */
export function smartCaseProcurementText(raw: string): string {
  const normalizedSpace = raw
    .trim()
    .replace(/,([^\s0-9])/g, ', $1')
    .replace(/\s+-\s+/g, ' — ')
    .replace(/\s{2,}/g, ' ');

  if (!normalizedSpace || !isMostlyUppercase(normalizedSpace)) {
    return normalizedSpace;
  }

  const words = normalizedSpace.split(' ');
  return words
    .map((word, idx) => {
      const prev = idx > 0 ? words[idx - 1] : '';
      const forceCap = idx === 0 || prev === '—' || prev.endsWith(':') || prev.endsWith('.');
      return formatToken(word, forceCap);
    })
    .join(' ');
}

export function formatWholePhp(amount: number): string {
  return `₱${Math.round(amount).toLocaleString('en-PH')}`;
}

export function formatCompactPhp(amount: number): string {
  if (amount >= 1_000_000_000) return `₱${(amount / 1_000_000_000).toFixed(2)}B`;
  if (amount >= 1_000_000) return `₱${(amount / 1_000_000).toFixed(1)}M`;
  if (amount >= 1_000) return `₱${Math.round(amount / 1_000)}K`;
  return formatWholePhp(amount);
}

/**
 * Formats '2026-07-17 09:00 PHT' or '2026-07-17 17:00 PHT (EOD assumed)'
 * cleanly as { short: 'Jul 17 · 9:00 AM', isoDate: '2026-07-17', isEodAssumed }.
 */
export function formatClosingTimestamp(closingDatetimePht: string): {
  short: string;
  isoDate: string;
  isEodAssumed: boolean;
} {
  const isEodAssumed = closingDatetimePht.includes('EOD assumed');
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2}))?/.exec(closingDatetimePht.trim());
  if (!m) {
    return {
      short: closingDatetimePht.replace(/\s*\(EOD assumed\)/i, '').trim(),
      isoDate: closingDatetimePht.slice(0, 10),
      isEodAssumed,
    };
  }
  const monthName = MONTHS_SHORT[Number(m[2]) - 1] ?? m[2];
  const dayNum = Number(m[3]);
  const isoDate = `${m[1]}-${m[2]}-${m[3]}`;
  if (!m[4] || !m[5]) {
    return { short: `${monthName} ${dayNum}`, isoDate, isEodAssumed };
  }
  const hour24 = Number(m[4]);
  const minute = m[5];
  const period = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return {
    short: `${monthName} ${dayNum}, ${hour12}:${minute} ${period}${isEodAssumed ? '*' : ''}`,
    isoDate,
    isEodAssumed,
  };
}

export type UrgencyTone = 'imminent' | 'soon' | 'normal';

/**
 * Only tenders due within <=1 business day (today/tomorrow) are colored red-imminent.
 * 2-3 business days use calm warm amber; 4+ days stay neutral.
 */
export function getUrgencyTone(businessDaysRemaining: number): UrgencyTone {
  if (businessDaysRemaining <= 1) return 'imminent';
  if (businessDaysRemaining <= 3) return 'soon';
  return 'normal';
}

export function compareBidsByDeadline(a: QualifiedBid, b: QualifiedBid): number {
  const closeA = a.closing_datetime_pht.slice(0, 16);
  const closeB = b.closing_datetime_pht.slice(0, 16);
  if (closeA !== closeB) return closeA.localeCompare(closeB);
  if (a.business_days_remaining !== b.business_days_remaining) {
    return a.business_days_remaining - b.business_days_remaining;
  }
  if (b.lead_score !== a.lead_score) return b.lead_score - a.lead_score;
  return b.abc_php - a.abc_php;
}
