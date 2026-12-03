export type SlaTier = 'CRITICAL' | 'HIGH' | 'STANDARD';
export type ThemeMode = 'light' | 'dark' | 'system';

export type SlccStatus = 'ELIGIBLE' | 'NEEDS_JV' | 'EXEMPT_AMP' | 'UNCONFIGURED';

export type DealStage = 'New' | 'Evaluating' | 'Pursuing' | 'Submitted' | 'No-Bid';

export interface DealChecklist {
  platinum: boolean;
  mayorsPermit: boolean;
  taxClearance: boolean;
  slcc: boolean;
  nfcc: boolean;
  bidSecurity: boolean;
}

export interface DealWorkflowState {
  stage: DealStage;
  noBidReason: string;
  owner: string;
  notes: string;
  checklist: DealChecklist;
  updatedAt: string;
  lastWebhookPushedAt?: string;
}

export interface EligibilityProfile {
  platinumExpiry: string;
  mayorsPermitExpiry: string;
  taxClearanceExpiry: string;
  nfccExpiry: string;
  pcabLicenseExpiry?: string;
}

export interface WorkspaceStore {
  version: 1;
  theme: ThemeMode;
  sidebarCollapsed?: boolean;
  eligibility?: EligibilityProfile;
  webhookUrl?: string;
  deals: Record<string, DealWorkflowState>;
}

export interface TopAgencyStat {
  agency: string;
  qualified_bids: number;
  critical_bids: number;
  total_abc_php: number;
}

export interface RegionStat {
  region: string;
  qualified_bids: number;
  total_abc_php: number;
}

export interface CategoryStat {
  category: string;
  qualified_bids: number;
  total_abc_php: number;
}

export interface PipelineMetrics {
  run_timestamp_pht: string;
  as_of_datetime_pht: string;
  historical_replay_mode: boolean;
  supplier_vertical: string;
  input_files: string[];
  raw_rows_ingested: number;
  future_published_excluded_rows: number;
  quarantined_rows: number;
  valid_line_item_rows: number;
  unique_open_tenders: number;
  rolled_up_line_items: number;
  qualified_tenders: number;
  disqualified_tenders: number;
  insufficient_lead_time_tenders: number;
  qualification_rate_pct: number;
  total_open_abc_php: number;
  qualified_pipeline_abc_php: number;
  sla_breakdown: {
    CRITICAL: number;
    HIGH: number;
    STANDARD: number;
    EXPIRED: number;
  };
  sla_abc_breakdown: {
    CRITICAL: number;
    HIGH: number;
    STANDARD: number;
  };
  exception_breakdown: Record<string, number>;
  disqualification_breakdown: Record<string, number>;
  source_system_breakdown: Record<string, number>;
  top_agencies: TopAgencyStat[];
  region_breakdown: RegionStat[];
  category_breakdown: CategoryStat[];
}

export interface QualifiedBid {
  rank: number;
  sla_tier: SlaTier;
  lead_score: number;
  score_breakdown: string;
  business_days_remaining: number;
  calendar_days_remaining: number;
  source_system: string;
  bid_reference_no: string;
  solicitation_no: string;
  procuring_entity: string;
  region: string;
  area_of_delivery: string;
  notice_title: string;
  classification: string;
  procurement_mode: string;
  procurement_category: string;
  abc_php: number;
  published_date_pht: string;
  closing_datetime_pht: string;
  delivery_period: string;
  line_item_count: number;
  matched_category: boolean;
  matched_keywords: string;
  priority_region_match: boolean;
  priority_agency_match: boolean;
  notice_status_at_export: string;
  recommended_action: string;
  slcc_status?: SlccStatus;
}

export interface CompactOpenTender {
  s: string;
  r: string;
  sol: string;
  pe: string;
  reg: string;
  prov: string;
  area: string;
  title: string;
  cls: string;
  mode: string;
  cat: string;
  abc: number;
  pub: string;
  close: string;
  eod: boolean;
  del: string;
  st: string;
  cnt: number;
  items: string;
}

export interface ExceptionRecord {
  source_file: string;
  source_system: string;
  row_number: number;
  bid_reference_no: string;
  exception_code: string;
  exception_reason: string;
  procuring_entity: string;
  notice_title: string;
  abc_raw: string;
  published_date_raw: string;
  closing_date_raw: string;
  bid_notice_status: string;
}

export interface TriageBundle {
  bundle_source: string;
  is_custom_upload?: boolean;
  metrics: PipelineMetrics;
  qualified_bids: QualifiedBid[];
  open_tenders?: CompactOpenTender[];
  exceptions_preview: ExceptionRecord[];
  exceptions_total_count: number;
  all_exceptions?: ExceptionRecord[];
}

export interface VerticalPreset {
  id: string;
  label: string;
  vertical: string;
  description: string;
  allowedClassifications: string[];
  targetCategories: string[];
  includeKeywords: string[];
  excludeKeywords: string[];
  minAbcPhp: number;
  maxAbcPhp: number;
  sweetSpotMinAbcPhp: number;
  sweetSpotMaxAbcPhp: number;
  minBusinessDaysBuffer: number;
}

export interface LiveRulesConfig {
  presetId: string;
  minAbcPhp: number;
  maxAbcPhp: number;
  minBusinessDaysBuffer: number;
  maxSlccPhp: number | null;
  hideExceedsSlcc: boolean;
}
