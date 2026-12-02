import assert from 'node:assert/strict';
import test from 'node:test';
import {
  escapeIcsText,
  parseWorkspaceBackupJson,
  sanitizeSpreadsheetCell,
  sanitizeSpreadsheetRow,
} from '../src/lib/security.ts';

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

test('parseWorkspaceBackupJson normalizes valid backups cleanly', () => {
  const valid = JSON.stringify({
    version: 1,
    theme: 'dark',
    sidebarCollapsed: true,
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
    const deal = res.store.deals['mPhilGEPS::42920'];
    assert.equal(deal.stage, 'Pursuing');
    assert.equal(deal.noBidReason, '');
    assert.equal(deal.notes, 'Check Annex Anote');
    assert.equal(deal.checklist.platinum, true);
    assert.equal(deal.checklist.mayorsPermit, true);
    assert.equal(deal.checklist.bidSecurity, false);
  }
});
