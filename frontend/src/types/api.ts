export interface HealthResponse {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  environment: string;
  timestamp: string;
  checks: Record<string, string>;
}

export interface ConfigStatusResponse {
  configured_ready_for_live_ec2: boolean;
  configured_ready_for_aquamind: boolean;
  settings: {
    aws_region_configured: boolean;
    aws_region: string | null;
    aws_auth_mode: string;
    ec2_instance_configured: boolean;
    ec2_instance_id: string | null;
    polling_interval_seconds: number;
    cloudwatch_metric_period_seconds: number;
    s3_configured: boolean;
    bedrock_configured: boolean;
  };
  missing_configuration: string[];
  setup_instructions: string[];
}

export interface MetricPoint {
  metric_name: string;
  namespace: string;
  statistic: string;
  unit: string | null;
  value: number | null;
  timestamp: string | null;
  status: 'available' | 'unavailable';
}

export interface Ec2InstanceMetadata {
  instance_id: string;
  instance_name: string | null;
  region: string;
  instance_type: string | null;
  state: string | null;
  availability_zone: string | null;
  platform_details: string | null;
}

export interface Ec2InstanceListResponse {
  region: string;
  instances: Ec2InstanceMetadata[];
}

export interface CurrentMetricsResponse {
  data_classification: 'live_aws_data';
  is_live_aws_data: boolean;
  is_calculated_estimate: boolean;
  is_demo_data: boolean;
  source: string;
  collected_at: string;
  period_seconds: number;
  polling_interval_seconds: number;
  instance: Ec2InstanceMetadata;
  metrics: Record<string, MetricPoint>;
  notes: string[];
}

export interface MetricSeriesSample {
  timestamp: string;
  value: number;
}

export interface MetricHistorySeries {
  metric_name: string;
  unit: string | null;
  statistic: string;
  datapoints: MetricSeriesSample[];
}

export interface HistoricalMetricsResponse {
  data_classification: 'live_aws_data';
  is_live_aws_data: boolean;
  is_calculated_estimate: boolean;
  source: string;
  instance_id: string;
  region: string;
  start_time: string;
  end_time: string;
  period_seconds: number;
  series: Record<string, MetricHistorySeries>;
}

export interface CollectionRunStatus {
  run_id: string;
  trigger: 'manual_api' | 'eventbridge_lambda';
  status: 'success' | 'partial' | 'failed';
  instance_id: string | null;
  region: string | null;
  started_at: string;
  completed_at: string | null;
  records_stored: number;
  error_message: string | null;
}

export interface CollectionRecord {
  record_id: string;
  instance_id: string;
  region: string;
  instance_type: string | null;
  collected_at: string;
  data_classification: 'live_aws_data';
  metrics: Record<string, MetricPoint>;
  s3_report_key: string | null;
}

export interface CollectionHistoryResponse {
  instance_id: string;
  region: string;
  polling_interval_seconds: number;
  latest_run: CollectionRunStatus | null;
  records: CollectionRecord[];
}

export interface CollectNowResponse {
  record: CollectionRecord;
  run_status: CollectionRunStatus;
}

export interface FootprintStatusResponse {
  integrated: boolean;
  methodology_name: string | null;
  message: string;
  integration_instructions: string;
}

export interface FootprintEstimateResponse {
  data_classification: 'calculated_estimate';
  is_live_aws_data: boolean;
  is_calculated_estimate: boolean;
  estimated_water_liters: number;
  estimated_energy_kwh: number;
  wue_liters_per_kwh: number;
  pue_factor: number;
  methodology_name: string;
  methodology_reference: string;
  assumptions: string[];
  inputs_used: {
    instance_id: string;
    region: string;
    instance_type: string | null;
    cpu_utilization_pct: number | null;
    window_hours: number;
    metrics_timestamp: string | null;
    metrics_source: 'live_aws_cloudwatch' | 'caller_supplied';
  };
  calculated_at: string;
}

export interface PeriodFootprintResponse {
  data_classification: 'calculated_estimate';
  instance_id: string;
  region: string;
  instance_type: string | null;
  start_time: string;
  end_time: string;
  period_seconds: number;
  datapoints_used: number;
  average_cpu_pct: number;
  total_it_energy_kwh: number;
  total_facility_energy_kwh: number;
  total_estimated_water_liters: number;
  uncertainty_low_liters: number;
  uncertainty_high_liters: number;
  industry_avg_water_liters: number;
  pue_factor: number;
  wue_liters_per_kwh: number;
  methodology_reference: string;
  buckets: Array<{
    timestamp: string;
    cpu_utilization_pct: number;
    period_hours: number;
    estimated_it_energy_kwh: number;
    estimated_total_energy_kwh: number;
    estimated_water_liters: number;
  }>;
  calculated_at: string;
}

export interface RecommendationItem {
  recommendation_id: string;
  category: string;
  title: string;
  advisory_only: boolean;
  rationale: string;
  supporting_evidence: Record<string, unknown>;
  suggested_target_instance_type: string | null;
  estimated_daily_water_saved_liters: number;
  estimated_water_reduction_pct: number;
  assumptions: string[];
}

export interface OptimizationEvaluateResponse {
  data_classification: 'advisory_analysis';
  inputs_classification: 'live_aws_cloudwatch' | 'simulated_test_input';
  instance_id: string;
  instance_type: string | null;
  workload_band: 'idle' | 'underutilized' | 'moderate' | 'high' | 'insufficient_data';
  average_cpu_pct: number | null;
  peak_cpu_pct: number | null;
  datapoints_analyzed: number;
  baseline_daily_water_liters: number | null;
  advisory_notice: string;
  recommendations: RecommendationItem[];
  evaluated_at: string;
}

export interface Ec2PowerProfile {
  instance_type: string;
  vcpus: number;
  memory_gib: number;
  idle_watts: number;
  max_watts: number;
  architecture: string;
}

export interface AnalyticsCatalogResponse {
  default_pue: number;
  default_aws_wue_liters_per_kwh: number;
  industry_avg_wue_liters_per_kwh: number;
  methodology_reference: string;
  profiles: Ec2PowerProfile[];
}

export interface WhatIfScenarioResult {
  label: string;
  instance_type: string;
  cpu_utilization_pct: number;
  runtime_hours: number;
  pue_factor: number;
  wue_liters_per_kwh: number;
  estimated_it_energy_kwh: number;
  estimated_total_energy_kwh: number;
  estimated_water_liters: number;
  uncertainty_low_liters: number;
  uncertainty_high_liters: number;
  water_delta_liters: number;
  water_reduction_pct: number;
  energy_delta_kwh: number;
  assumptions: string[];
}

export interface WhatIfResponse {
  data_classification: 'simulated_scenario';
  is_live_aws_data: boolean;
  is_simulated_scenario: boolean;
  baseline: WhatIfScenarioResult;
  scenarios: WhatIfScenarioResult[];
  simulated_at: string;
}

export interface AquaMindStatusResponse {
  status: 'configured' | 'not_configured';
  bedrock_region: string | null;
  knowledge_base_configured: boolean;
  model_id: string | null;
  setup_instructions: string[];
}

export interface AquaMindAskResponse {
  answer: string;
  citations: Array<{
    source_uri: string | null;
    source_type: string | null;
    excerpt: string;
    score: number | null;
    metadata: Record<string, string>;
  }>;
  live_metrics_included: boolean;
  bedrock_model_id: string;
  provenance_note: string;
  answered_at: string;
}

export interface ApiErrorPayload {
  status: number;
  error: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ResourceOverviewResponse {
  data_classification: 'resource_overview';
  resource_id: string;
  resource_name: string | null;
  resource_type: string | null;
  region: string;
  state: string | null;
  window_hours: number;
  period_label: string;
  last_updated_at: string;
  aggregation_period_seconds: number;
  /** @deprecated Use aggregation_period_seconds. Retained for older API consumers. */
  cloudwatch_delay_seconds: number;
  usage_status: 'busy' | 'moderate' | 'lightly_used' | 'idle' | 'insufficient_data';
  usage_label: string;
  average_cpu_pct: number | null;
  estimate_status: 'estimated' | 'insufficient_data';
  estimated_water_liters: number | null;
  uncertainty_low_liters: number | null;
  uncertainty_high_liters: number | null;
  estimated_energy_kwh: number | null;
  wue_liters_per_kwh: number;
  pue_factor: number;
  plain_english_why: string;
  plain_english_method: string;
  top_action_title: string;
  top_action_summary: string;
  recommendations: RecommendationItem[];
  trend_buckets: Array<{
    timestamp: string;
    cpu_utilization_pct: number;
    period_hours: number;
    estimated_it_energy_kwh: number;
    estimated_total_energy_kwh: number;
    estimated_water_liters: number;
  }>;
  assumptions: string[];
}

export interface ResourceSummaryRow {
  resource_id: string;
  resource_name: string | null;
  resource_type: string | null;
  region: string;
  state: string | null;
  usage_status: 'busy' | 'moderate' | 'lightly_used' | 'idle' | 'insufficient_data';
  usage_label: string;
  average_cpu_pct: number | null;
  estimate_status: 'estimated' | 'insufficient_data';
  estimated_water_liters: number | null;
  uncertainty_low_liters: number | null;
  uncertainty_high_liters: number | null;
  estimated_energy_kwh: number | null;
  top_action_title: string;
}

export interface ResourcesSummaryResponse {
  data_classification: 'resources_summary';
  region: string;
  window_hours: number;
  period_label: string;
  last_updated_at: string;
  resource_count: number;
  estimated_resource_count: number;
  total_estimated_water_liters: number | null;
  total_uncertainty_low_liters: number | null;
  total_uncertainty_high_liters: number | null;
  total_estimated_energy_kwh: number | null;
  resources: ResourceSummaryRow[];
  notes: string[];
}

export interface AquaMindBriefResponse {
  data_classification: 'analytics_with_optional_rag';
  inputs_classification: 'live_aws_cloudwatch' | 'simulated_test_input';
  summary_prompt_sent: string;
  footprint_estimate: Record<string, unknown> | null;
  optimization_analysis: OptimizationEvaluateResponse;
  aquamind_status: 'answered' | 'not_configured' | 'skipped' | 'error';
  aquamind_answer: string | null;
  aquamind_citations: Array<{
    source_uri?: string | null;
    source_type?: string | null;
    excerpt?: string;
  }>;
  aquamind_message: string | null;
  generated_at: string;
}
