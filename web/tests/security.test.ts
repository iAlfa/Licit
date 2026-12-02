import assert from 'node:assert/strict';
import test from 'node:test';
import {
  escapeIcsText,
  normalizeRemoteCsvUrl,
  parseWorkspaceBackupJson,
  sanitizeSpreadsheetCell,
  sanitizeSpreadsheetRow,
} from '../src/lib/security.ts';
import {
  emptyEligibilityProfile,
  evaluateBidEligibility,
} from '../src/lib/eligibility.ts';
import {
  isPrivateOrReservedIp,
  validatePublicHttpsWebhookUrl,
} from '../api/ssrfGuard.ts';

test('sanitizeSpreadsheetCell neutralizes OWASP CSV formula prefixes while preserving numbers', () => {
  assert.equal(sanitizeSpreadsheetCell('=cmd|"/C calc"!A0'), '\'=cmd|"/C calc"!A0');
  assert.equal(sanitizeSpreadsheetCell('+SUM(A1:A2)'), '\'+SUM(A1:A2)');
  assert.equal(sanitizeSpreadsheetCell('-2+3'), '\'-2+3');
  assert.equal(sanitizeSpreadsheetCell('@SUM(1,2)'), '\'@SUM(1,2)');
  assert.equal(sanitizeSpreadsheetCell('\t=1+1'), '\'\t=1+1');
  assert.equal(sanitizeSpreadsheetCell('  =1+1'), '\'  =1+1');
  assert.equal(sanitizeSpreadsheetCell(1700000), 1700000);
  assert.equal(sanitizeSpreadsheetCell(-500), -500);
  assert.equal(sanitizeSpreadsheetCell('Department of Finance'), 'Department of Finance');
});

test('sanitizeSpreadsheetRow strips prototype keys and sanitizes values', () => {
  const dirty = JSON.parse('{"title":"=1+1","__proto__":{"polluted":true}}') as Record<string, unknown>;
  const safe = sanitizeSpreadsheetRow(dirty);
  assert.equal(safe.title, '\'=1+1');
  assert.equal(Object.prototype.hasOwnProperty.call(safe, '__proto__'), false);
});

test('escapeIcsText strips CR/CRLF header injection vectors', () => {
  const injected = 'Department\r\nATTENDEE:mailto:evil@example.com\nLine2;semi,comma';
  const escaped = escapeIcsText(injected);
  assert.equal(escaped.includes('\r'), false);
  assert.equal(escaped.includes('\n'), false);
  assert.ok(escaped.includes('\\nATTENDEE'));
  assert.ok(escaped.includes('\\;semi\\,comma'));
});

test('parseWorkspaceBackupJson rejects prototype pollution and invalid structures', () => {
  const protoPayload = '{"version":1,"theme":"dark","deals":{"__proto__":{"stage":"New"}}}';
  const protoRes = parseWorkspaceBackupJson(protoPayload);
  assert.equal(protoRes.ok, false);

  const nestedProto = '{"version":1,"theme":"dark","deals":{"mPhilGEPS::1":{"__proto__":{},"stage":"Pursuing"}}}';
  const nestedRes = parseWorkspaceBackupJson(nestedProto);
  assert.equal(nestedRes.ok, false);

  const arrayPayload = '{"version":1,"deals":[]}';
  assert.equal(parseWorkspaceBackupJson(arrayPayload).ok, false);

  const badJson = '{broken';
  assert.equal(parseWorkspaceBackupJson(badJson).ok, false);
});

test('parseWorkspaceBackupJson normalizes valid backups including eligibility and HTTPS webhookUrl', () => {
  const valid = JSON.stringify({
    version: 1,
    theme: 'dark',
    sidebarCollapsed: true,
    webhookUrl: 'https://hooks.slack.com/services/T000/B000/XXXX',
    eligibility: {
      platinumExpiry: '2027-03-31',
      mayorsPermitExpiry: 'bad-date',
      taxClearanceExpiry: '2026-12-31',
      nfccExpiry: '2027-06-30',
    },
    deals: {
      'mPhilGEPS::42920': {
        stage: 'Pursuing',
        noBidReason: 'Ignored since not No-Bid',
        owner: 'Ana',
        notes: 'Check Annex A\x00note',
        checklist: { platinum: true, mayorsPermit: 'yes', taxClearance: false },
        updatedAt: '2026-07-15T09:00:00Z',
      },
    },
  });
  const res = parseWorkspaceBackupJson(valid);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.store.theme, 'dark');
    assert.equal(res.store.sidebarCollapsed, true);
    assert.equal(res.store.webhookUrl, 'https://hooks.slack.com/services/T000/B000/XXXX');
    assert.equal(res.store.eligibility?.platinumExpiry, '2027-03-31');
    assert.equal(res.store.eligibility?.mayorsPermitExpiry, '');
    assert.equal(res.store.eligibility?.taxClearanceExpiry, '2026-12-31');
    const deal = res.store.deals['mPhilGEPS::42920'];
    assert.equal(deal.stage, 'Pursuing');
    assert.equal(deal.noBidReason, '');
    assert.equal(deal.notes, 'Check Annex Anote');
    assert.equal(deal.checklist.platinum, true);
    assert.equal(deal.checklist.mayorsPermit, true);
    assert.equal(deal.checklist.bidSecurity, false);
  }

  const insecureWebhook = JSON.stringify({
    version: 1,
    webhookUrl: 'http://127.0.0.1:8080/hook',
    deals: {},
  });
  const insecureRes = parseWorkspaceBackupJson(insecureWebhook);
  assert.equal(insecureRes.ok, true);
  if (insecureRes.ok) {
    assert.equal(insecureRes.store.webhookUrl, '');
  }
});

test('normalizeRemoteCsvUrl enforces HTTPS, blocks internal hosts, and rewrites Google Sheets URLs', () => {
  assert.equal(normalizeRemoteCsvUrl('http://example.com/feed.csv').ok, false);
  assert.equal(normalizeRemoteCsvUrl('https://user:pass@example.com/feed.csv').ok, false);
  assert.equal(normalizeRemoteCsvUrl('https://localhost/feed.csv').ok, false);
  assert.equal(normalizeRemoteCsvUrl('https://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(normalizeRemoteCsvUrl('https://10.0.0.5/feed.csv').ok, false);
  assert.equal(normalizeRemoteCsvUrl('https://192.168.1.20/feed.csv').ok, false);
  assert.equal(normalizeRemoteCsvUrl('https://[::1]/feed.csv').ok, false);

  const gsheet = normalizeRemoteCsvUrl(
    'https://docs.google.com/spreadsheets/d/1AbCDefGhIjkLMN_09/edit#gid=4567'
  );
  assert.equal(gsheet.ok, true);
  if (gsheet.ok) {
    assert.equal(
      gsheet.fetchUrl,
      'https://docs.google.com/spreadsheets/d/1AbCDefGhIjkLMN_09/export?format=csv&gid=4567'
    );
    assert.equal(gsheet.suggestedName, 'google_sheet_philgeps.csv');
  }

  const pubSheet = normalizeRemoteCsvUrl(
    'https://docs.google.com/spreadsheets/d/e/2PACX-1vExample/pub?gid=0&single=true&output=html'
  );
  assert.equal(pubSheet.ok, true);
  if (pubSheet.ok) {
    assert.ok(pubSheet.fetchUrl.includes('output=csv'));
  }
});

test('evaluateBidEligibility applies mode-aware SLCC rules and catches document expiry blockers', () => {
  const elig = {
    ...emptyEligibilityProfile(),
    platinumExpiry: '2026-07-10',
    taxClearanceExpiry: '2026-07-25',
  };

  // SVP > 2x SLCC is exempt from 50% SLCC requirement, but blocked by expired Platinum doc
  const svpBlocked = evaluateBidEligibility(
    {
      procurement_mode: 'Negotiated Procurement - Small Value Procurement (Sec. 53.9)',
      abc_php: 900_000,
      closing_datetime_pht: '2026-07-20 10:00 PHT',
      slcc_status: 'UNCONFIGURED',
    },
    elig,
    300_000
  );
  assert.equal(svpBlocked.isCompetitiveBidding, false);
  assert.equal(svpBlocked.slccStatus, 'EXEMPT_AMP');
  assert.equal(svpBlocked.docBlockers.length, 1);
  assert.equal(svpBlocked.docBlockers[0].label, 'PhilGEPS Platinum');
  assert.equal(svpBlocked.docWarningsSoon.length, 1);
  assert.equal(svpBlocked.docWarningsSoon[0].label, 'BIR Tax Clearance');
  assert.equal(svpBlocked.isBidReady, false);

  // Public Bidding > 2x SLCC fails SLCC eligibility
  const compOver = evaluateBidEligibility(
    {
      procurement_mode: 'Public Bidding',
      abc_php: 5_000_000,
      closing_datetime_pht: '2026-07-05 10:00 PHT',
      slcc_status: 'UNCONFIGURED',
    },
    elig,
    2_000_000
  );
  assert.equal(compOver.isCompetitiveBidding, true);
  assert.equal(compOver.slccStatus, 'NEEDS_JV');
  assert.equal(compOver.docBlockers.length, 0);
  assert.equal(compOver.isBidReady, false);

  // Public Bidding <= 2x SLCC with valid docs is bid-ready
  const compReady = evaluateBidEligibility(
    {
      procurement_mode: 'Competitive Bidding',
      abc_php: 4_000_000,
      closing_datetime_pht: '2026-07-05 10:00 PHT',
      slcc_status: 'UNCONFIGURED',
    },
    elig,
    2_000_000
  );
  assert.equal(compReady.slccStatus, 'ELIGIBLE');
  assert.equal(compReady.isBidReady, true);
});

test('ssrfGuard blocks private IPs, DNS rebinding, custom ports, and non-HTTPS webhooks', async () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('10.24.1.5'), true);
  assert.equal(isPrivateOrReservedIp('172.16.0.1'), true);
  assert.equal(isPrivateOrReservedIp('192.168.0.1'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('100.64.0.1'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('fe80::1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('54.230.10.20'), false);

  const publicDns = async () => [{ address: '54.230.10.20', family: 4 }];
  const rebindDns = async () => [{ address: '169.254.169.254', family: 4 }];

  assert.equal((await validatePublicHttpsWebhookUrl('http://hooks.slack.com/a', publicDns)).ok, false);
  assert.equal((await validatePublicHttpsWebhookUrl('https://hooks.slack.com:8443/a', publicDns)).ok, false);
  assert.equal((await validatePublicHttpsWebhookUrl('https://user:pass@hooks.slack.com/a', publicDns)).ok, false);
  assert.equal((await validatePublicHttpsWebhookUrl('https://localhost/hook', publicDns)).ok, false);
  assert.equal((await validatePublicHttpsWebhookUrl('https://evil.nip.io/hook', rebindDns)).ok, false);

  const okRes = await validatePublicHttpsWebhookUrl('https://hooks.slack.com/services/T1/B2/C3', publicDns);
  assert.equal(okRes.ok, true);
});

