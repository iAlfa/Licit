import type { VerticalPreset } from '../types';

export const PRIORITY_REGIONS = new Set([
  'ncr',
  'region iv-a',
  'region iii',
  'region vii',
  'region xi',
]);

export const PRIORITY_AGENCIES = [
  'department of information and communications technology',
  'department of education',
  'department of health',
  'department of finance',
  'bureau of internal revenue',
  'philippine statistics authority',
  'university of the philippines',
  'landbank',
  'social security system',
  'philhealth',
];

export const PREFERRED_MODES = new Set([
  'public bidding',
  'competitive bidding (public bidding)',
  'negotiated procurement - small value procurement (sec. 34)',
  'small value procurement',
  'shopping - ordinary/regular office supplies & equipment (sec. 52.1.b)',
  'shopping - others',
]);

export const PHILIPPINE_HOLIDAYS = new Set([
  // 2026
  '2026-01-01',
  '2026-04-02',
  '2026-04-03',
  '2026-04-09',
  '2026-05-01',
  '2026-06-12',
  '2026-08-21',
  '2026-08-31',
  '2026-11-01',
  '2026-11-30',
  '2026-12-08',
  '2026-12-25',
  '2026-12-30',
  // 2027
  '2027-01-01',
  '2027-03-25',
  '2027-03-26',
  '2027-04-09',
  '2027-05-01',
  '2027-06-12',
  '2027-08-21',
  '2027-08-30',
  '2027-11-01',
  '2027-11-30',
  '2027-12-08',
  '2027-12-25',
  '2027-12-30',
  // 2028
  '2028-01-01',
  '2028-04-09',
  '2028-04-13',
  '2028-04-14',
  '2028-05-01',
  '2028-06-12',
  '2028-08-21',
  '2028-08-28',
  '2028-11-01',
  '2028-11-30',
  '2028-12-08',
  '2028-12-25',
  '2028-12-30',
]);

export const PHILIPPINE_HOLIDAYS_2026 = PHILIPPINE_HOLIDAYS;

export const VERTICAL_PRESETS: VerticalPreset[] = [
  {
    id: 'ict',
    label: 'IT Hardware & Enterprise ICT',
    vertical: 'IT Hardware, Software & Enterprise ICT Solutions',
    description: 'Laptops, servers, cybersecurity, cloud, networking, software & office IT machines',
    allowedClassifications: ['Goods', 'Goods - General Support Services', 'Consulting Services'],
    targetCategories: [
      'Information Technology',
      'Information Technology Parts & Accessories & Perip',
      'IT Broadcasting and Telecommunications',
      'Communication Equipment & Parts and Accessories',
      'Communication Equipment',
      'Computer Equipment and Accessories',
      'Software',
      'Data Voice or Multimedia Network Equipment or Platforms and Accessories',
      'Components for information technology or broadcasting or telecommunications',
      'Information Technology Service Delivery',
      'Computer services',
      'Communications Devices and Accessories',
      'Office machines and their supplies and accessories',
    ],
    includeKeywords: [
      'laptop', 'desktop', 'computer', 'workstation', 'server', 'network', 'switch', 'router',
      'firewall', 'access point', 'wi-fi', 'wifi', 'cybersecurity', 'antivirus', 'software',
      'license', 'cloud', 'database', 'ict', 'it equipment', 'printer', 'scanner', 'ups',
      'uninterruptible power', 'cctv', 'biometric', 'data center', 'structured cabling',
      'fiber optic', 'projector', 'smart tv', 'interactive display', 'tablet', 'monitor',
      'storage', 'nas', 'backup', 'erp', 'hris', 'pos', 'telecommunications', 'ip phone', 'voip',
    ],
    excludeKeywords: [
      'catering', 'meals and snacks', 'hotel accommodation', 'venue rental', 'lease of venue',
      'janitorial', 'security guard', 'fertilizer', 'seedlings', 'drugs and medicines',
      'pharmaceutical', 'construction of road', 'road concreting', 'drainage canal',
      'flood control', 'multi-purpose building', 'school building', 'uniforms', 't-shirt',
      'fuel and lubricants', 'diesel', 'gasoline', 'sports competition', 'tourism promotion',
    ],
    minAbcPhp: 100_000,
    maxAbcPhp: 50_000_000,
    sweetSpotMinAbcPhp: 500_000,
    sweetSpotMaxAbcPhp: 10_000_000,
    minBusinessDaysBuffer: 1,
  },
  {
    id: 'medical',
    label: 'Medical & Lab Equipment',
    vertical: 'Medical Equipment, Diagnostics & Laboratory Supplies',
    description: 'Hospital devices, diagnostics, lab instruments, and clinical supplies',
    allowedClassifications: ['Goods', 'Goods - General Support Services'],
    targetCategories: [
      'Hospital / Medical Equipment',
      'Medical Supplies and Laboratory Instrument',
      'Laboratory Supplies and Equipment',
      'Laboratory and scientific equipment',
      'Medical Equipment and Accessories and Supplies',
    ],
    includeKeywords: [
      'medical', 'hospital', 'laboratory', 'diagnostic', 'reagent', 'analyzer', 'ultrasound',
      'x-ray', 'ecg', 'patient monitor', 'surgical', 'syringe', 'autoclave', 'centrifuge',
      'microscope', 'ventilator', 'defibrillator', 'clinic', 'oxygen',
    ],
    excludeKeywords: [
      'catering', 'meals', 'road concreting', 'multi-purpose building', 'venue rental',
    ],
    minAbcPhp: 100_000,
    maxAbcPhp: 50_000_000,
    sweetSpotMinAbcPhp: 500_000,
    sweetSpotMaxAbcPhp: 15_000_000,
    minBusinessDaysBuffer: 1,
  },
  {
    id: 'office',
    label: 'Corporate Office Supplies',
    vertical: 'Corporate Office Supplies, Equipment & Consumables',
    description: 'High-volume stationery, toners, copiers, paper, and office consumables',
    allowedClassifications: ['Goods', 'Goods - General Support Services'],
    targetCategories: [
      'Office supplies',
      'Office Equipment Supplies and Consumables',
      'Office machines and their supplies and accessories',
      'Office Equipment',
    ],
    includeKeywords: [
      'office supplies', 'toner', 'ink cartridge', 'bond paper', 'copier', 'photocopier',
      'printer', 'folder', 'envelope', 'stationery', 'binder', 'laminator', 'shredder',
      'ribbon', 'drum', 'consumables',
    ],
    excludeKeywords: ['catering', 'meals', 'road concreting', 'drugs and medicines'],
    minAbcPhp: 50_000,
    maxAbcPhp: 20_000_000,
    sweetSpotMinAbcPhp: 200_000,
    sweetSpotMaxAbcPhp: 5_000_000,
    minBusinessDaysBuffer: 1,
  },
  {
    id: 'construction',
    label: 'Construction & Engineering Materials',
    vertical: 'Construction Materials & General Engineering Supplies',
    description: 'Hardware, steel, cement, electrical, plumbing, and civil materials',
    allowedClassifications: ['Goods', 'Civil Works', 'Civil Works - Infra Project'],
    targetCategories: [
      'Construction Materials and Supplies',
      'Hardware and Construction Supplies',
      'Hardware',
      'Pipe piping and pipe fittings',
      'Electrical Systems and Lighting Components',
    ],
    includeKeywords: [
      'cement', 'steel', 'rebar', 'lumber', 'plywood', 'paint', 'gravel', 'sand',
      'pipe', 'pvc', 'electrical', 'cable', 'solar street', 'roofing', 'hardware', 'tiles',
    ],
    excludeKeywords: ['catering', 'meals', 'venue rental', 'drugs and medicines'],
    minAbcPhp: 150_000,
    maxAbcPhp: 80_000_000,
    sweetSpotMinAbcPhp: 1_000_000,
    sweetSpotMaxAbcPhp: 20_000_000,
    minBusinessDaysBuffer: 1,
  },
];

export const EXCEPTION_META: Record<
  string,
  { label: string; risk: string }
> = {
  EXPIRED_PAST_CLOSING: {
    label: 'Already Closed / Past Deadline',
    risk: 'Prevents reps from chasing tenders whose statutory bid window already closed.',
  },
  INVALID_REFERENCE_ID: {
    label: "Invalid Ref ID (e.g. PhilGEPS 1.5 '0')",
    risk: 'Isolates PhilGEPS 1.5 AMP award-only rows that have no public bid reference.',
  },
  CANCELLED_OR_FAILED_NOTICE: {
    label: 'Cancelled or Failed Notice',
    risk: 'Blocks dead or failed procurements from polluting active B2B forecasts.',
  },
  DUPLICATE_RECORD: {
    label: 'Duplicate Line-Item / Tender Row',
    risk: 'Removes duplicate export rows that distort lead counts and assignments.',
  },
  CLOSING_BEFORE_PUBLISHED: {
    label: 'Closing Date Precedes Publish Date',
    risk: 'Flags chronologically impossible source agency timestamps for audit review.',
  },
  MISSING_OR_INVALID_CLOSING_DATE: {
    label: "Missing or 'NULL' Closing Date",
    risk: 'Stops unscheduled notices from silently breaking SLA urgency tiering.',
  },
  INVALID_ABC_AMOUNT: {
    label: 'Malformed / Zero ABC Budget',
    risk: 'Quarantines missing or non-positive budgets so pipeline ₱ totals stay auditable.',
  },
  ALREADY_CLOSED_STATUS: {
    label: 'Already Closed / Awarded Status',
    risk: 'Blocks Closed or Awarded notices from re-entering live daily sales triage.',
  },
  CONFLICTING_TENDER_METADATA: {
    label: 'Conflicting ABC or Closing Date',
    risk: 'Prevents silent overwrites when repeated Reference IDs disagree on value or deadline.',
  },
  MISSING_REQUIRED_FIELD: {
    label: 'Missing Agency or Notice Title',
    risk: 'Blocks incomplete postings lacking buyer identity or project description.',
  },
  MISSING_OR_INVALID_PUBLISHED_DATE: {
    label: 'Missing / Unparseable Publish Date',
    risk: 'Flags unparseable publication timestamps before timeline calculations.',
  },
};

export function formatPhp(amount: number): string {
  return `₱${amount.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatPhpCompact(amount: number): string {
  if (amount >= 1_000_000_000) return `₱${(amount / 1_000_000_000).toFixed(2)}B`;
  if (amount >= 1_000_000) return `₱${(amount / 1_000_000).toFixed(2)}M`;
  if (amount >= 1_000) return `₱${(amount / 1_000).toFixed(1)}K`;
  return `₱${amount.toLocaleString('en-PH', { maximumFractionDigits: 0 })}`;
}
