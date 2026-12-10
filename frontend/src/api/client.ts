import type {
  AnalyticsCatalogResponse,
  ApiErrorPayload,
  AquaMindAskResponse,
  AquaMindBriefResponse,
  AquaMindStatusResponse,
  CollectionHistoryResponse,
  CollectNowResponse,
  ConfigStatusResponse,
  CurrentMetricsResponse,
  Ec2InstanceListResponse,
  FootprintEstimateResponse,
  FootprintStatusResponse,
  HealthResponse,
  HistoricalMetricsResponse,
  OptimizationEvaluateResponse,
  PeriodFootprintResponse,
  ResourceOverviewResponse,
  ResourcesSummaryResponse,
  WhatIfResponse,
} from '../types/api';

const BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export class ApiRequestError extends Error {
  readonly status: number;
  readonly errorCode: string;
  readonly details?: Record<string, unknown>;

  constructor(payload: ApiErrorPayload) {
    super(payload.message);
    this.status = payload.status;
    this.errorCode = payload.error;
    this.details = payload.details;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE_URL}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });

  const text = await response.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { message: text.slice(0, 500) };
    }
  }

  if (!response.ok) {
    throw new ApiRequestError({
      status: response.status,
      error: String(parsed.error ?? 'http_error'),
      message: String(parsed.message ?? parsed.detail ?? `Request failed (${response.status})`),
      details: (parsed.details as Record<string, unknown> | undefined) ?? undefined,
    });
  }

  return parsed as T;
}

export const api = {
  getHealth: () => requestJson<HealthResponse>('/api/v1/health'),
  getConfigStatus: () => requestJson<ConfigStatusResponse>('/api/v1/config/status'),
  listInstances: () => requestJson<Ec2InstanceListResponse>('/api/v1/metrics/instances'),
  getCurrentMetrics: (instanceId?: string) =>
    requestJson<CurrentMetricsResponse>(
      `/api/v1/metrics/current${instanceId ? `?instance_id=${encodeURIComponent(instanceId)}` : ''}`
    ),
  getResourceOverview: (body: { instance_id?: string; window_hours: number }) =>
    requestJson<ResourceOverviewResponse>('/api/v1/analytics/resource-overview', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getResourcesSummary: (body: { window_hours: number; instance_ids?: string[] }) =>
    requestJson<ResourcesSummaryResponse>('/api/v1/analytics/resources-summary', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  generateAquaMindBrief: (body: {
    instance_id?: string;
    use_live_metrics: boolean;
    window_hours: number;
    ask_aquamind: boolean;
    custom_question?: string;
  }) =>
    requestJson<AquaMindBriefResponse>('/api/v1/analytics/aquamind-brief', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getHistoricalMetrics: (
    options:
      | string
      | {
          instanceId?: string;
          startTime?: string;
          endTime?: string;
          periodSeconds?: number;
        } = {}
  ) => {
    const filters = typeof options === 'string' ? { instanceId: options } : options;
    const query = new URLSearchParams();
    if (filters.instanceId) query.set('instance_id', filters.instanceId);
    if (filters.startTime) query.set('start_time', filters.startTime);
    if (filters.endTime) query.set('end_time', filters.endTime);
    if (filters.periodSeconds !== undefined) {
      query.set('period_seconds', String(filters.periodSeconds));
    }
    const queryString = query.toString();
    const suffix = queryString ? `?${queryString}` : '';
    return requestJson<HistoricalMetricsResponse>(`/api/v1/metrics/history${suffix}`);
  },
  getCollectionHistory: (options: { instanceId?: string; limit?: number } = {}) => {
    const query = new URLSearchParams();
    if (options.instanceId) query.set('instance_id', options.instanceId);
    if (options.limit !== undefined) query.set('limit', String(options.limit));
    const queryString = query.toString();
    const suffix = queryString ? `?${queryString}` : '';
    return requestJson<CollectionHistoryResponse>(`/api/v1/collections${suffix}`);
  },
  collectNow: (body: { instance_id?: string; export_to_s3?: boolean }) =>
    requestJson<CollectNowResponse>('/api/v1/collections/collect', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getFootprintStatus: () => requestJson<FootprintStatusResponse>('/api/v1/footprint/status'),
  estimateFootprint: (body: {
    instance_id?: string;
    use_live_metrics: boolean;
    window_hours: number;
    custom_cpu_utilization_pct?: number;
  }) =>
    requestJson<FootprintEstimateResponse>('/api/v1/footprint/estimate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getAnalyticsCatalog: () => requestJson<AnalyticsCatalogResponse>('/api/v1/analytics/profiles'),
  estimatePeriodFootprint: (body: {
    instance_id?: string;
    start_time?: string;
    end_time?: string;
    period_seconds?: number;
    pue_factor?: number;
    wue_liters_per_kwh?: number;
  }) =>
    requestJson<PeriodFootprintResponse>('/api/v1/analytics/footprint/period', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  evaluateRecommendations: (body: {
    instance_id?: string;
    use_live_metrics: boolean;
    lookback_hours?: number;
    simulated_instance_type?: string;
    simulated_cpu_samples_pct?: number[];
  }) =>
    requestJson<OptimizationEvaluateResponse>('/api/v1/analytics/recommendations', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  runWhatIf: (body: {
    baseline: {
      label: string;
      instance_type: string;
      cpu_utilization_pct: number;
      runtime_hours: number;
    };
    scenarios: Array<{
      label: string;
      instance_type: string;
      cpu_utilization_pct: number;
      runtime_hours: number;
    }>;
  }) =>
    requestJson<WhatIfResponse>('/api/v1/analytics/what-if', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getAquaMindStatus: () => requestJson<AquaMindStatusResponse>('/api/v1/aquamind/status'),
  askAquaMind: (body: { question: string; include_live_metrics: boolean }) =>
    requestJson<AquaMindAskResponse>('/api/v1/aquamind/ask', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};
