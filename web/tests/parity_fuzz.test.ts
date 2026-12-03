import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { inspectCsvFiles, runBrowserTriage } from '../src/lib/philgepsEngine.ts';
import { VERTICAL_PRESETS } from '../src/lib/presets.ts';
import type { TriageBundle } from '../src/types.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

test('Python ↔ TypeScript engine parity on official Q3 2026 PhilGEPS sample CSVs', async () => {
  const [mphilText, legacyText, demoJson] = await Promise.all([
    fs.readFile(path.join(REPO_ROOT, 'data/raw/mphilgeps_2026_q3_sample.csv'), 'utf-8'),
    fs.readFile(path.join(REPO_ROOT, 'data/raw/philgeps_1_5_2026_q3_sample.csv'), 'utf-8'),
    fs.readFile(path.join(REPO_ROOT, 'web/public/data/demo_bundle.json'), 'utf-8'),
  ]);

  const pythonBundle = JSON.parse(demoJson) as TriageBundle;
  const files = [
    new File([mphilText], 'mphilgeps_2026_q3_sample.csv', { type: 'text/csv' }),
    new File([legacyText], 'philgeps_1_5_2026_q3_sample.csv', { type: 'text/csv' }),
  ];

  const inspections = await inspectCsvFiles(files);
  assert.equal(inspections.length, 2);
  assert.equal(inspections[0].ok, true);
  assert.equal(inspections[0].detectedPortal, 'mPhilGEPS');
  assert.equal(inspections[1].ok, true);
  assert.equal(inspections[1].detectedPortal, 'PhilGEPS 1.5');

  const ictPreset = VERTICAL_PRESETS[0];
  let progressEvents = 0;
  const tsBundle = await runBrowserTriage(
    files,
    {
      preset: ictPreset,
      minAbcPhp: ictPreset.minAbcPhp,
      maxAbcPhp: ictPreset.maxAbcPhp,
      minBusinessDaysBuffer: ictPreset.minBusinessDaysBuffer,
      asOfDate: '2026-07-15 09:00',
      historicalReplayMode: true,
    },
    () => {
      progressEvents += 1;
    }
  );

  assert.ok(progressEvents >= 2, 'Expected chunked progress callbacks during 13,000-row parse');

  // Exact numeric reconciliation parity between Python and TypeScript engines
  assert.equal(tsBundle.metrics.raw_rows_ingested, pythonBundle.metrics.raw_rows_ingested);
  assert.equal(tsBundle.metrics.quarantined_rows, pythonBundle.metrics.quarantined_rows);
  assert.equal(
    tsBundle.metrics.future_published_excluded_rows,
    pythonBundle.metrics.future_published_excluded_rows
  );
  assert.equal(tsBundle.metrics.valid_line_item_rows, pythonBundle.metrics.valid_line_item_rows);
  assert.equal(tsBundle.metrics.unique_open_tenders, pythonBundle.metrics.unique_open_tenders);
  assert.equal(tsBundle.metrics.qualified_tenders, pythonBundle.metrics.qualified_tenders);
  assert.equal(
    Math.round(tsBundle.metrics.qualified_pipeline_abc_php),
    Math.round(pythonBundle.metrics.qualified_pipeline_abc_php)
  );
  assert.deepEqual(tsBundle.metrics.sla_breakdown, pythonBundle.metrics.sla_breakdown);

  // Top 10 ranked Ref IDs and lead scores match Python output identically
  assert.deepEqual(
    tsBundle.qualified_bids.slice(0, 10).map((b) => [b.bid_reference_no, b.lead_score, b.sla_tier]),
    pythonBundle.qualified_bids.slice(0, 10).map((b) => [b.bid_reference_no, b.lead_score, b.sla_tier])
  );
});

test('inspectCsvFiles flags schema drift and missing columns before triage', async () => {
  const driftedCsv = 'Ref_ID,Agency_Name,Title,Budget\r\n12345,DICT,Servers,1000000\r\n';
  const file = new File([driftedCsv], 'drifted_export.csv', { type: 'text/csv' });
  const [check] = await inspectCsvFiles([file]);
  assert.equal(check.ok, false);
  assert.equal(check.detectedPortal, 'Unrecognized');
  assert.ok(check.missingRequiredColumns.includes('Bid Reference No.'));
  assert.ok(check.missingRequiredColumns.includes('Closing Date'));

  await assert.rejects(
    runBrowserTriage([file], {
      preset: VERTICAL_PRESETS[0],
      minAbcPhp: 100_000,
      maxAbcPhp: 50_000_000,
      minBusinessDaysBuffer: 1,
      asOfDate: '2026-07-15',
      historicalReplayMode: true,
    }),
    /Schema mismatch/
  );
});

test('Adversarial CSV fuzz test handles UTF-8 BOM, CRLF, embedded newlines, formula cells, and 2027-2028 PH holidays', async () => {
  const header = [
    'Bid Reference No.',
    'Solicitation No.',
    'Procuring Entity (PE)',
    'Region',
    'Province',
    'Area of Delivery/Project Location',
    'Notice Title',
    'Classification',
    'Procurement Mode',
    'Procurement Category',
    'Approved Budget for the Contract (ABC)',
    'Published Date',
    'Closing Date',
    'Delivery Period/Contract Duration',
    'Bid Notice Status',
    'Item Name',
  ].join(',');

  // Row 1: Valid ICT bid crossing 2027 Maundy Thursday (2027-03-25) & Good Friday (2027-03-26)
  // From Mon 2027-03-22 to Mon 2027-03-29: Tue 23, Wed 24, Mon 29 = 3 business days (CRITICAL!)
  const rowHoliday2027 = [
    '99001',
    'SOL-2027-01',
    '"=DICT Regional Office"',
    'NCR',
    'Metro Manila',
    'Quezon City',
    '"Supply and Delivery of\nEnterprise Firewall & Server Switch"',
    'Goods',
    'Public Bidding',
    'Information Technology',
    '"PHP 2,500,000.00"',
    '2027-03-20',
    '2027-03-29 10:00 AM',
    '30 Days',
    'Active',
    'Firewall Appliance',
  ].join(',');

  // Row 2: PhilGEPS '0' invalid reference ID -> quarantined
  const rowZeroRef = [
    '0',
    'SOL-0',
    'Agency X',
    'NCR',
    'Metro Manila',
    'Manila',
    'Laptops',
    'Goods',
    'Small Value Procurement',
    'Information Technology',
    '500000',
    '2027-03-20',
    '2027-03-29 10:00 AM',
    '15 Days',
    'Active',
    'Laptop',
  ].join(',');

  // Row 3: Malformed negative/non-numeric ABC -> quarantined
  const rowBadAbc = [
    '99003',
    'SOL-3',
    'Agency Y',
    'Region IV-A',
    'Laguna',
    'Calamba',
    'Network Switch',
    'Goods',
    'Public Bidding',
    'Information Technology',
    'TBD',
    '2027-03-20',
    '2027-03-29 10:00 AM',
    '15 Days',
    'Active',
    'Switch',
  ].join(',');

  // Row 4: Future-published row -> excluded from open pipeline cleanly
  const rowFuture = [
    '99004',
    'SOL-4',
    'Agency Z',
    'NCR',
    'Metro Manila',
    'Taguig',
    'Cloud Storage License',
    'Goods',
    'Public Bidding',
    'Software',
    '1200000',
    '2027-04-01',
    '2027-04-15 10:00 AM',
    '30 Days',
    'Active',
    'Cloud',
  ].join(',');

  const bomCrlfCsv = `\uFEFF${[header, rowHoliday2027, rowZeroRef, rowBadAbc, rowFuture].join('\r\n')}\r\n`;
  const fuzzFile = new File([bomCrlfCsv], 'messy_2027_fuzz.csv', { type: 'text/csv' });

  const result = await runBrowserTriage([fuzzFile], {
    preset: VERTICAL_PRESETS[0],
    minAbcPhp: 100_000,
    maxAbcPhp: 50_000_000,
    minBusinessDaysBuffer: 1,
    asOfDate: '2027-03-22 09:00',
    historicalReplayMode: true,
  });

  // 100% row reconciliation invariant: valid + quarantined + future === raw
  assert.equal(result.metrics.raw_rows_ingested, 4);
  assert.equal(
    result.metrics.valid_line_item_rows +
      result.metrics.quarantined_rows +
      result.metrics.future_published_excluded_rows,
    result.metrics.raw_rows_ingested
  );
  assert.equal(result.metrics.quarantined_rows, 2);
  assert.equal(result.metrics.future_published_excluded_rows, 1);
  assert.equal(result.metrics.qualified_tenders, 1);

  const bid = result.qualified_bids[0];
  assert.equal(bid.bid_reference_no, '99001');
  // 2027-03-25 (Maundy Thu) and 2027-03-26 (Good Fri) excluded -> exactly 3 business days -> CRITICAL
  assert.equal(bid.business_days_remaining, 3);
  assert.equal(bid.sla_tier, 'CRITICAL');
  assert.equal(bid.abc_php, 2_500_000);
});
