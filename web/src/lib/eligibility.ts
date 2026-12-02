import type { EligibilityProfile, QualifiedBid, SlccStatus } from '../types';

export interface DocExpiryIssue {
  docKey: keyof EligibilityProfile;
  label: string;
  expiryDate: string;
  closingDate: string;
  daysUntilExpiryFromClose: number;
}

export interface BidEligibilityAssessment {
  isCompetitiveBidding: boolean;
  slccStatus: SlccStatus;
  docBlockers: DocExpiryIssue[];
  docWarningsSoon: DocExpiryIssue[];
  isBidReady: boolean;
  summaryBadge: string | null;
}

const DOC_LABELS: Array<{ key: keyof EligibilityProfile; label: string }> = [
  { key: 'platinumExpiry', label: 'PhilGEPS Platinum' },
  { key: 'mayorsPermitExpiry', label: "Mayor's Permit" },
  { key: 'taxClearanceExpiry', label: 'BIR Tax Clearance' },
  { key: 'nfccExpiry', label: 'Audited FS / NFCC' },
];

export function emptyEligibilityProfile(): EligibilityProfile {
  return {
    platinumExpiry: '',
    mayorsPermitExpiry: '',
    taxClearanceExpiry: '',
    nfccExpiry: '',
  };
}

export function isCompetitivePublicBidding(procurementMode: string): boolean {
  const m = procurementMode.trim().toLowerCase();
  if (!m) return false;
  if (
    m.includes('small value') ||
    m.includes('shopping') ||
    m.includes('direct contracting') ||
    m.includes('repeat order') ||
    m.includes('agency-to-agency')
  ) {
    return false;
  }
  return m.includes('public bidding') || m.includes('competitive');
}

function diffIsoDays(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  const ms1 = Date.UTC(y1, (m1 || 1) - 1, d1 || 1);
  const ms2 = Date.UTC(y2, (m2 || 1) - 1, d2 || 1);
  return Math.round((ms2 - ms1) / 86_400_000);
}

export function evaluateBidEligibility(
  bid: Pick<QualifiedBid, 'procurement_mode' | 'abc_php' | 'closing_datetime_pht' | 'slcc_status'>,
  eligibility: EligibilityProfile | undefined,
  maxSlccPhp: number | null
): BidEligibilityAssessment {
  const competitive = isCompetitivePublicBidding(bid.procurement_mode);
  let slccStatus: SlccStatus = bid.slcc_status ?? 'UNCONFIGURED';
  if (!competitive) {
    slccStatus = 'EXEMPT_AMP';
  } else if (maxSlccPhp !== null && maxSlccPhp > 0) {
    slccStatus = bid.abc_php <= maxSlccPhp * 2 ? 'ELIGIBLE' : 'NEEDS_JV';
  } else {
    slccStatus = 'UNCONFIGURED';
  }

  const closeMatch = /^(\d{4}-\d{2}-\d{2})/.exec(bid.closing_datetime_pht);
  const closingDate = closeMatch ? closeMatch[1] : '';
  const prof = eligibility ?? emptyEligibilityProfile();

  const docBlockers: DocExpiryIssue[] = [];
  const docWarningsSoon: DocExpiryIssue[] = [];

  if (closingDate) {
    for (const { key, label } of DOC_LABELS) {
      const expiryDate = prof[key];
      if (!expiryDate || !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) continue;
      const daysAfterClose = diffIsoDays(closingDate, expiryDate);
      if (daysAfterClose < 0) {
        docBlockers.push({
          docKey: key,
          label,
          expiryDate,
          closingDate,
          daysUntilExpiryFromClose: daysAfterClose,
        });
      } else if (daysAfterClose <= 14) {
        docWarningsSoon.push({
          docKey: key,
          label,
          expiryDate,
          closingDate,
          daysUntilExpiryFromClose: daysAfterClose,
        });
      }
    }
  }

  const isBidReady = docBlockers.length === 0 && slccStatus !== 'NEEDS_JV';

  let summaryBadge: string | null = null;
  if (docBlockers.length === 1) {
    summaryBadge = `${docBlockers[0].label} expires before close`;
  } else if (docBlockers.length > 1) {
    summaryBadge = `${docBlockers.length} docs expire before close`;
  } else if (slccStatus === 'NEEDS_JV') {
    summaryBadge = 'Needs JV (>2× SLCC)';
  } else if (docWarningsSoon.length > 0) {
    summaryBadge = `${docWarningsSoon[0].label} expires soon`;
  }

  return {
    isCompetitiveBidding: competitive,
    slccStatus,
    docBlockers,
    docWarningsSoon,
    isBidReady,
    summaryBadge,
  };
}

export function hasAnyEligibilityConfig(
  eligibility: EligibilityProfile | undefined,
  maxSlccPhp: number | null
): boolean {
  if (maxSlccPhp !== null && maxSlccPhp > 0) return true;
  if (!eligibility) return false;
  return Boolean(
    eligibility.platinumExpiry ||
      eligibility.mayorsPermitExpiry ||
      eligibility.taxClearanceExpiry ||
      eligibility.nfccExpiry
  );
}
