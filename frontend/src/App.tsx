import { useCallback, useEffect, useState } from 'react';
import { api, ApiRequestError } from './api/client';
import { AquaMindPanel } from './components/AquaMindPanel';
import { TrendChart } from './components/TrendChart';
import { WhatIfPanel } from './components/WhatIfPanel';
import type {
  AnalyticsCatalogResponse,
  AquaMindStatusResponse,
  ConfigStatusResponse,
  CurrentMetricsResponse,
  Ec2InstanceMetadata,
  HealthResponse,
  OptimizationEvaluateResponse,
  ResourceOverviewResponse,
  ResourcesSummaryResponse,
} from './types/api';

const TIME_PERIODS = [
  { hours: 1, label: 'Last 1 hour' },
  { hours: 6, label: 'Last 6 hours' },
  { hours: 24, label: 'Last 24 hours' },
  { hours: 168, label: 'Last 7 days' },
];

type ActiveTab = 'recommendations' | 'whatif' | 'aquamind';

function formatCloudWatchMetricPeriod(periodSeconds: number): string {
  if (periodSeconds >= 60 && periodSeconds % 60 === 0) {
    const minutes = periodSeconds / 60;
    return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  }
  return `${periodSeconds} second${periodSeconds === 1 ? '' : 's'}`;
}

function friendlyError(err: unknown): string {
  if (err instanceof ApiRequestError) {
    return err.message;
  }
  return err instanceof Error ? err.message : 'Unable to reach the AquaCompute backend.';
}

export default function App() {
  const [selectedInstanceId, setSelectedInstanceId] = useState('');
  const [manualInstanceId, setManualInstanceId] = useState('');
  const [windowHours, setWindowHours] = useState(24);
  const [activeTab, setActiveTab] = useState<ActiveTab>('recommendations');

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [config, setConfig] = useState<ConfigStatusResponse | null>(null);
  const [catalog, setCatalog] = useState<AnalyticsCatalogResponse | null>(null);
  const [aquaMindStatus, setAquaMindStatus] = useState<AquaMindStatusResponse | null>(null);
  const [instances, setInstances] = useState<Ec2InstanceMetadata[]>([]);

  const [overview, setOverview] = useState<ResourceOverviewResponse | null>(null);
  const [resourcesSummary, setResourcesSummary] = useState<ResourcesSummaryResponse | null>(null);
  const [currentMetrics, setCurrentMetrics] = useState<CurrentMetricsResponse | null>(null);

  const [loadingBoot, setLoadingBoot] = useState(true);
  const [loadingResource, setLoadingResource] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [resourceError, setResourceError] = useState<string | null>(null);

  // Explicit synthetic practice runner inside Technical Details only
  const [syntheticCpuCsv, setSyntheticCpuCsv] = useState('3.2, 4.1, 2.8, 3.9');
  const [syntheticType, setSyntheticType] = useState('t3.medium');
  const [syntheticResult, setSyntheticResult] = useState<OptimizationEvaluateResponse | null>(null);
  const [syntheticLoading, setSyntheticLoading] = useState(false);
  const [syntheticError, setSyntheticError] = useState<string | null>(null);

  const loadResourceData = useCallback(
    async (targetId?: string, hoursOverride?: number) => {
      const resolvedId = (targetId ?? manualInstanceId.trim()) || selectedInstanceId || undefined;
      const resolvedHours = hoursOverride ?? windowHours;

      setLoadingResource(true);
      setResourceError(null);
      try {
        const [ov, cur, fleet] = await Promise.all([
          api.getResourceOverview({
            instance_id: resolvedId,
            window_hours: resolvedHours,
          }),
          api.getCurrentMetrics(resolvedId),
          api.getResourcesSummary({ window_hours: resolvedHours }).catch(() => null),
        ]);
        setOverview(ov);
        setCurrentMetrics(cur);
        setResourcesSummary(fleet);
      } catch (err) {
        setOverview(null);
        setCurrentMetrics(null);
        setResourcesSummary(null);
        setResourceError(friendlyError(err));
      } finally {
        setLoadingResource(false);
      }
    },
    [manualInstanceId, selectedInstanceId, windowHours]
  );

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      setLoadingBoot(true);
      setBootError(null);
      try {
        const [h, c, cat, am] = await Promise.all([
          api.getHealth(),
          api.getConfigStatus(),
          api.getAnalyticsCatalog(),
          api.getAquaMindStatus(),
        ]);
        if (!active) return;
        setHealth(h);
        setConfig(c);
        setCatalog(cat);
        setAquaMindStatus(am);

        if (c.settings.aws_region_configured) {
          try {
            const listResp = await api.listInstances();
            if (active) setInstances(listResp.instances);
          } catch {
            // Optional discovery: fall back to configured EC2_INSTANCE_ID if DescribeInstances is scoped.
          }
        }

        const defaultId = c.settings.ec2_instance_id ?? '';
        if (defaultId) {
          setSelectedInstanceId(defaultId);
        }
        if (c.configured_ready_for_live_ec2) {
          await loadResourceData(defaultId, 24);
        }
      } catch (err) {
        if (!active) return;
        setBootError(friendlyError(err));
      } finally {
        if (active) setLoadingBoot(false);
      }
    }
    void bootstrap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleRunSyntheticPractice() {
    setSyntheticLoading(true);
    setSyntheticError(null);
    try {
      const samples = syntheticCpuCsv
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => !Number.isNaN(n));
      const res = await api.evaluateRecommendations({
        use_live_metrics: false,
        simulated_instance_type: syntheticType,
        simulated_cpu_samples_pct: samples,
      });
      setSyntheticResult(res);
    } catch (err) {
      setSyntheticResult(null);
      setSyntheticError(friendlyError(err));
    } finally {
      setSyntheticLoading(false);
    }
  }

  const periodLabel =
    overview?.period_label ??
    TIME_PERIODS.find((p) => p.hours === windowHours)?.label ??
    `Last ${windowHours} hours`;

  return (
    <div className="page-shell">
      <header className="hero-header">
        <div>
          <h1>AquaCompute</h1>
          <p className="hero-subtitle">
            Simple cloud water-footprint monitor — clear estimates from your AWS server activity.
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => setActiveTab('aquamind')}
        >
          Explain This with AquaMind
        </button>
      </header>

      {/* Simple 2-control toolbar */}
      <div className="toolbar-card">
        <div className="control-group">
          <div className="field">
            <label htmlFor="resource-select">AWS Server (Resource)</label>
            {instances.length > 0 ? (
              <select
                id="resource-select"
                value={selectedInstanceId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedInstanceId(id);
                  setManualInstanceId('');
                  void loadResourceData(id, windowHours);
                }}
              >
                {instances.map((inst) => (
                  <option key={inst.instance_id} value={inst.instance_id}>
                    {inst.instance_name
                      ? `${inst.instance_name} (${inst.instance_id})`
                      : inst.instance_id}{' '}
                    — {inst.instance_type ?? 'EC2'}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id="resource-select"
                placeholder={
                  config?.settings.ec2_instance_id ?? 'Configured EC2 ID (e.g. i-0123...)'
                }
                value={manualInstanceId || selectedInstanceId}
                onChange={(e) => setManualInstanceId(e.target.value)}
              />
            )}
          </div>

          <div className="field">
            <label htmlFor="period-select">Time Period</label>
            <select
              id="period-select"
              value={windowHours}
              onChange={(e) => {
                const hrs = Number(e.target.value);
                setWindowHours(hrs);
                if (config?.configured_ready_for_live_ec2 || manualInstanceId.trim()) {
                  void loadResourceData(undefined, hrs);
                }
              }}
            >
              {TIME_PERIODS.map((p) => (
                <option key={p.hours} value={p.hours}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="control-group">
          <button
            type="button"
            className="btn-primary"
            onClick={() => void loadResourceData()}
            disabled={loadingResource || loadingBoot}
          >
            {loadingResource ? 'Refreshing...' : 'Refresh Data'}
          </button>
        </div>
      </div>

      {overview && (
        <p className="muted" style={{ marginTop: -8, marginBottom: 14 }}>
          Last checked: <strong>{new Date(overview.last_updated_at).toLocaleString()}</strong>.{' '}
          CloudWatch metric period:{' '}
          <strong>
            {formatCloudWatchMetricPeriod(
              currentMetrics?.period_seconds ??
                config?.settings.cloudwatch_metric_period_seconds ??
                overview.aggregation_period_seconds
            )}
          </strong>
          . Trend chart buckets:{' '}
          <strong>{formatCloudWatchMetricPeriod(overview.aggregation_period_seconds)}</strong>. New
          datapoints can take a few minutes to appear.
        </p>
      )}

      {loadingBoot && <div className="banner banner-info">Checking connection to AquaCompute...</div>}
      {bootError && (
        <div className="banner banner-error">
          <strong>Cannot reach backend service:</strong> {bootError}
        </div>
      )}

      {config && !config.configured_ready_for_live_ec2 && (
        <div className="banner banner-setup" role="status">
          <strong>AWS is not connected yet</strong> — live server readings are paused so no fake
          numbers are shown.
          <ul style={{ margin: '6px 0 8px 18px' }}>
            {config.setup_instructions.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setActiveTab('whatif')}
          >
            Try Simulated What-If Calculator Instead
          </button>
        </div>
      )}

      {resourceError && (
        <div className="banner banner-error">
          <strong>Could not load live AWS data:</strong> {resourceError}
        </div>
      )}

      {/* The 5 Core Questions at a Glance */}
      <section aria-label="Key water footprint answers" className="answers-grid">
        <article className="answer-tile">
          <div className="answer-question">1. Monitored AWS Resource</div>
          <div className="answer-value">
            {overview
              ? overview.resource_name || overview.resource_id
              : config?.settings.ec2_instance_id ?? 'Not configured'}
          </div>
          <div className="answer-detail">
            {overview ? (
              <>
                ID: <code>{overview.resource_id}</code> ({overview.resource_type ?? 'EC2'} in{' '}
                {overview.region}, {overview.state ?? 'unknown state'})
              </>
            ) : (
              'Connect your AWS region and EC2 instance ID in backend/.env.'
            )}
          </div>
          <div>
            <span className="badge badge-live">Live AWS Data</span>
          </div>
        </article>

        <article className="answer-tile">
          <div className="answer-question">2. Estimated Water Footprint</div>
          <div className="answer-value">
            {overview
              ? overview.estimate_status === 'estimated' &&
                overview.estimated_water_liters !== null
                ? `${overview.estimated_water_liters.toFixed(4)} Liters`
                : 'Not enough data to estimate'
              : 'Waiting for AWS data'}
          </div>
          <div className="answer-detail">
            {overview?.estimate_status === 'estimated' &&
            overview.uncertainty_low_liters !== null &&
            overview.uncertainty_high_liters !== null
              ? `Likely range: ${overview.uncertainty_low_liters.toFixed(
                  4
                )}–${overview.uncertainty_high_liters.toFixed(
                  4
                )} L. AWS does not measure exact liters per server.`
              : 'Requires live server CPU activity readings from AWS CloudWatch.'}
          </div>
          <div>
            <span className="badge badge-estimate">Calculated Estimate</span>
          </div>
        </article>

        <article className="answer-tile">
          <div className="answer-question">3. Time Period Covered</div>
          <div className="answer-value">{periodLabel}</div>
          <div className="answer-detail">
            {overview?.estimated_energy_kwh !== null && overview?.estimated_energy_kwh !== undefined
              ? `Estimated electricity used: ${overview.estimated_energy_kwh.toFixed(4)} kWh`
              : 'Select a time window above to inspect usage and water estimates.'}
          </div>
          <div>
            <span className="badge badge-estimate">Period Total</span>
          </div>
        </article>

        <article className="answer-tile">
          <div className="answer-question">4. Why Is It This Amount?</div>
          <div className="answer-value" style={{ fontSize: '1.1rem' }}>
            {overview ? overview.usage_label : 'No activity data yet'}
          </div>
          <div className="answer-detail">
            {overview
              ? overview.plain_english_why
              : 'Once connected, AquaCompute translates your server CPU activity into estimated energy and cooling water.'}
          </div>
        </article>

        <article className="answer-tile">
          <div className="answer-question">5. Simple Action to Reduce It</div>
          <div className="answer-value" style={{ fontSize: '1.08rem' }}>
            {overview ? overview.top_action_title : 'Review idle runtime or server size'}
          </div>
          <div className="answer-detail">
            {overview
              ? overview.top_action_summary
              : 'All suggestions are advisory only — AquaCompute never modifies your AWS servers automatically.'}
          </div>
          <div>
            <span className="badge badge-advisory">Advisory Only</span>
          </div>
        </article>
      </section>

      {/* Resource-wise Card + Total + Simple Trend */}
      {overview && (
        <section className="card" aria-labelledby="resource-card-heading">
          <div className="card-header">
            <h2 id="resource-card-heading">Resource Breakdown & Trend</h2>
            <span className="badge badge-estimate">Resource Comparison</span>
          </div>

          {resourcesSummary && resourcesSummary.resource_count > 1 && (
            <div className="card card-champagne" style={{ marginBottom: 14 }}>
              <div className="card-header">
                <strong>
                  Total Estimated Water Footprint ({resourcesSummary.period_label})
                </strong>
                <span className="badge badge-estimate">
                  {resourcesSummary.estimated_resource_count} of {resourcesSummary.resource_count}{' '}
                  servers with readings
                </span>
              </div>
              <div style={{ fontSize: '1.25rem', fontWeight: 700, color: '#064E3B' }}>
                {resourcesSummary.total_estimated_water_liters !== null
                  ? `${resourcesSummary.total_estimated_water_liters.toFixed(4)} Liters`
                  : 'Not enough data to estimate'}
              </div>
              {resourcesSummary.total_uncertainty_low_liters !== null &&
                resourcesSummary.total_uncertainty_high_liters !== null && (
                  <div className="muted">
                    Combined likely range:{' '}
                    {resourcesSummary.total_uncertainty_low_liters.toFixed(4)}–
                    {resourcesSummary.total_uncertainty_high_liters.toFixed(4)} L (
                    {resourcesSummary.total_estimated_energy_kwh?.toFixed(4) ?? '0.0000'} kWh est.)
                  </div>
                )}
            </div>
          )}

          <table>
            <thead>
              <tr>
                <th>Resource</th>
                <th>Type & Region</th>
                <th>Recent Usage</th>
                <th>Est. Water ({overview.period_label})</th>
                <th>Data Source</th>
              </tr>
            </thead>
            <tbody>
              {(resourcesSummary && resourcesSummary.resources.length > 0
                ? resourcesSummary.resources
                : [overview]
              ).map((row) => {
                const isSelected = row.resource_id === overview.resource_id;
                return (
                  <tr
                    key={row.resource_id}
                    style={isSelected ? { backgroundColor: '#FDF6EA' } : undefined}
                  >
                    <td>
                      <strong>{row.resource_name || row.resource_id}</strong>
                      {row.resource_name && (
                        <div className="muted">
                          <code>{row.resource_id}</code>
                        </div>
                      )}
                      {resourcesSummary && resourcesSummary.resource_count > 1 && !isSelected && (
                        <button
                          type="button"
                          className="chip-btn"
                          style={{ marginTop: 4 }}
                          onClick={() => {
                            setSelectedInstanceId(row.resource_id);
                            setManualInstanceId('');
                            void loadResourceData(row.resource_id, windowHours);
                          }}
                        >
                          Inspect Server
                        </button>
                      )}
                    </td>
                    <td>
                      {row.resource_type ?? 'EC2'} ({row.region})
                    </td>
                    <td>
                      {row.average_cpu_pct !== null
                        ? `${row.average_cpu_pct.toFixed(1)}% avg CPU — ${row.usage_label}`
                        : 'Not enough data to estimate'}
                    </td>
                    <td>
                      {row.estimated_water_liters !== null
                        ? `${row.estimated_water_liters.toFixed(4)} Liters`
                        : 'Not enough data to estimate'}
                    </td>
                    <td>
                      <span className="badge badge-live">Live AWS</span>{' '}
                      <span className="badge badge-estimate">Calculated Estimate</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <p className="muted" style={{ marginTop: 10 }}>
            <strong>How it was calculated:</strong> {overview.plain_english_method}
          </p>

          <TrendChart buckets={overview.trend_buckets} periodLabel={overview.period_label} />
        </section>
      )}

      {/* Calm Tabbed Solutions + AquaMind */}
      <nav className="tabs" aria-label="AquaCompute solutions">
        <button
          type="button"
          className={`tab-btn ${activeTab === 'recommendations' ? 'active' : ''}`}
          onClick={() => setActiveTab('recommendations')}
        >
          Recommendations
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'whatif' ? 'active' : ''}`}
          onClick={() => setActiveTab('whatif')}
        >
          What-If Simulator
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'aquamind' ? 'active' : ''}`}
          onClick={() => setActiveTab('aquamind')}
        >
          Ask AquaMind (AI Guide)
        </button>
      </nav>

      {activeTab === 'recommendations' && (
        <section className="card" aria-labelledby="rec-heading">
          <div className="card-header">
            <h2 id="rec-heading">Advisory Recommendations</h2>
            <span className="badge badge-advisory">Advisory Only — No Auto-Changes</span>
          </div>
          {!overview ? (
            <p className="muted">
              Connect an AWS EC2 instance to see tailored suggestions based on your real server
              usage, or switch to the <strong>What-If Simulator</strong> tab to explore scenarios.
            </p>
          ) : overview.recommendations.length === 0 ? (
            <p className="muted">
              {overview.estimate_status === 'insufficient_data'
                ? 'Not enough data to generate usage recommendations for this time period.'
                : 'Your server usage looks steady — no immediate size or runtime reductions are suggested.'}
            </p>
          ) : (
            <div style={{ display: 'grid', gap: 12 }}>
              {overview.recommendations.map((rec) => (
                <div
                  key={rec.recommendation_id}
                  className="card card-champagne"
                  style={{ marginBottom: 0 }}
                >
                  <div className="card-header">
                    <strong>{rec.title}</strong>
                    <span className="badge badge-estimate">
                      Est. savings: {rec.estimated_water_reduction_pct.toFixed(1)}% (
                      {rec.estimated_daily_water_saved_liters.toFixed(4)} L/day)
                    </span>
                  </div>
                  <p style={{ margin: '4px 0 6px' }}>{rec.rationale}</p>
                  <div className="muted">
                    Assumptions: {rec.assumptions.join(' ')}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === 'whatif' && (
        <WhatIfPanel
          profiles={catalog?.profiles ?? []}
          defaultInstanceType={overview?.resource_type}
          defaultCpuPct={overview?.average_cpu_pct}
        />
      )}

      {activeTab === 'aquamind' && (
        <AquaMindPanel
          status={aquaMindStatus}
          hasLiveMetrics={Boolean(config?.configured_ready_for_live_ec2)}
          overview={overview}
        />
      )}

      {/* Expandable Technical Details */}
      <details className="technical-drawer">
        <summary>Technical Details, Raw CloudWatch Metrics & Practice Test</summary>

        <div style={{ marginTop: 12 }}>
          <h3>Backend Connection Health</h3>
          <p className="muted">
            API status: {health?.status ?? 'unknown'} | AWS EC2 target:{' '}
            {health?.checks.aws_ec2_target ?? 'unknown'} | AquaMind KB:{' '}
            {health?.checks.bedrock_kb ?? 'unknown'}
          </p>

          {currentMetrics && (
            <>
              <h3>Raw Amazon CloudWatch Readings (Live AWS Data)</h3>
              <table>
                <thead>
                  <tr>
                    <th>Metric</th>
                    <th>Value</th>
                    <th>Unit</th>
                    <th>Status</th>
                    <th>Recorded At</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.values(currentMetrics.metrics).map((m) => (
                    <tr key={m.metric_name}>
                      <td>{m.metric_name}</td>
                      <td>{m.value !== null ? m.value.toFixed(2) : 'Unavailable'}</td>
                      <td>{m.unit ?? '-'}</td>
                      <td>{m.status}</td>
                      <td>{m.timestamp ? new Date(m.timestamp).toLocaleString() : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {overview && overview.assumptions.length > 0 && (
            <>
              <h3>Formula Assumptions & Uncertainty</h3>
              <ul>
                {overview.assumptions.map((a) => (
                  <li key={a} className="muted">
                    {a}
                  </li>
                ))}
              </ul>
            </>
          )}

          <h3>Practice Recommendation Check (Simulated Test Input)</h3>
          <p className="muted">
            Useful for testing the recommendation logic when no live EC2 instance is connected.
          </p>
          <div className="control-group">
            <select value={syntheticType} onChange={(e) => setSyntheticType(e.target.value)}>
              {(catalog?.profiles.map((p) => p.instance_type) ?? ['t3.medium', 't3.micro']).map(
                (t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                )
              )}
            </select>
            <input
              aria-label="Simulated CPU percentages"
              value={syntheticCpuCsv}
              onChange={(e) => setSyntheticCpuCsv(e.target.value)}
            />
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void handleRunSyntheticPractice()}
              disabled={syntheticLoading}
            >
              {syntheticLoading ? 'Checking...' : 'Run Simulated Check'}
            </button>
          </div>
          {syntheticResult && (
            <div style={{ marginTop: 10 }}>
              <span className="badge badge-simulated">Simulated Test Input</span>{' '}
              Band: <strong>{syntheticResult.workload_band}</strong> (Avg CPU:{' '}
              {syntheticResult.average_cpu_pct}%) —{' '}
              {syntheticResult.recommendations.map((r) => r.title).join('; ') ||
                'No changes suggested'}
            </div>
          )}
          {syntheticError && (
            <div className="banner banner-error" role="alert">
              {syntheticError}
            </div>
          )}
        </div>
      </details>
    </div>
  );
}
