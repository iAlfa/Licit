import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatClosingTimestamp,
  formatCompactPhp,
  formatWholePhp,
  getUrgencyTone,
  smartCaseProcurementText,
} from '../src/lib/formatDisplay.ts';

test('smartCaseProcurementText normalizes ALL-CAPS agency names while preserving acronyms', () => {
  assert.equal(
    smartCaseProcurementText(
      'PHILIPPINE ENERGY RESEARCH AND POLICY INSTITUTE - TAGUIG CITY'
    ),
    'Philippine Energy Research and Policy Institute — Taguig City'
  );
  assert.equal(
    smartCaseProcurementText('DEPARTMENT OF PUBLIC WORKS AND HIGHWAYS - AURORA DEO'),
    'Department of Public Works and Highways — Aurora DEO'
  );
  assert.equal(
    smartCaseProcurementText('SUPPLY,DELIVERY,TESTING AND COMMISSIONING OF ICT EQUIPMENT'),
    'Supply, Delivery, Testing and Commissioning of ICT Equipment'
  );
});

test('smartCaseProcurementText preserves already mixed-case strings while tidying comma spacing', () => {
  assert.equal(
    smartCaseProcurementText('Supply Delivery Installation and Maintenance of Cloud Server Subscription'),
    'Supply Delivery Installation and Maintenance of Cloud Server Subscription'
  );
});

test('formatClosingTimestamp formats PHT dates and marks EOD assumed entries cleanly', () => {
  assert.deepEqual(formatClosingTimestamp('2026-07-17 09:00 PHT'), {
    short: 'Jul 17, 9:00 AM',
    isoDate: '2026-07-17',
    isEodAssumed: false,
  });
  assert.deepEqual(formatClosingTimestamp('2026-07-17 17:00 PHT (EOD assumed)'), {
    short: 'Jul 17, 5:00 PM*',
    isoDate: '2026-07-17',
    isEodAssumed: true,
  });
});

test('getUrgencyTone reserves imminent red strictly for <=1d left', () => {
  assert.equal(getUrgencyTone(0), 'imminent');
  assert.equal(getUrgencyTone(1), 'imminent');
  assert.equal(getUrgencyTone(2), 'soon');
  assert.equal(getUrgencyTone(3), 'soon');
  assert.equal(getUrgencyTone(4), 'normal');
});

test('formatWholePhp prints consistent whole-peso units', () => {
  assert.equal(formatWholePhp(1700000), '₱1,700,000');
  assert.equal(formatWholePhp(770000), '₱770,000');
  assert.equal(formatWholePhp(123045.62), '₱123,046');
});

test('formatCompactPhp abbreviates large peso totals cleanly', () => {
  assert.equal(formatCompactPhp(1_250_000_000), '₱1.25B');
  assert.equal(formatCompactPhp(327_200_000), '₱327.2M');
  assert.equal(formatCompactPhp(85_400), '₱85K');
  assert.equal(formatCompactPhp(950), '₱950');
});
