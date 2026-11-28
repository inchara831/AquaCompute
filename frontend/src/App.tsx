import { useCallback, useEffect, useState } from 'react';
import { api, ApiRequestError } from './api/client';
import { AquaMindPanel } from './components/AquaMindPanel';
import { WhatIfPanel } from './components/WhatIfPanel';
import type {
  AnalyticsCatalogResponse,
  AquaMindStatusResponse,
  ConfigStatusResponse,
  CurrentMetricsResponse,
  FootprintEstimateResponse,
  HealthResponse,
  HistoricalMetricsResponse,
  OptimizationEvaluateResponse,
  PeriodFootprintResponse,
} from './types/api';

function formatApiError(err: unknown): string {
  if (err instanceof ApiRequestError) {
    return `[${err.status}] ${err.errorCode}: ${err.message}`;
  }
  return err instanceof Error ? err.message : 'Unexpected network error';
}

export default function App() {
  const [instanceInput, setInstanceInput] = useState('');
  const [windowHours, setWindowHours] = useState(24);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [config, setConfig] = useState<ConfigStatusResponse | null>(null);
  const [catalog, setCatalog] = useState<AnalyticsCatalogResponse | null>(null);
  const [aquaMindStatus, setAquaMindStatus] = useState<AquaMindStatusResponse | null>(null);

  const [liveMetrics, setLiveMetrics] = useState<CurrentMetricsResponse | null>(null);
  const [history, setHistory] = useState<HistoricalMetricsResponse | null>(null);
  const [footprint, setFootprint] = useState<FootprintEstimateResponse | null>(null);
  const [periodFootprint, setPeriodFootprint] = useState<PeriodFootprintResponse | null>(null);
  const [recommendations, setRecommendations] = useState<OptimizationEvaluateResponse | null>(null);

  const [loadingBoot, setLoadingBoot] = useState(true);
  const [loadingLive, setLoadingLive] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [footprintError, setFootprintError] = useState<string | null>(null);

  // Explicit synthetic test mode ONLY for optimization testing when live AWS is unconfigured.
  const [syntheticCpuCsv, setSyntheticCpuCsv] = useState('3.2, 4.1, 2.8, 3.9');
  const [syntheticType, setSyntheticType] = useState('t3.medium');
  const [syntheticLoading, setSyntheticLoading] = useState(false);

  const loadLivePipeline = useCallback(
    async (overrideId?: string) => {
      const target = (overrideId ?? instanceInput).trim() || undefined;
      setLoadingLive(true);
      setLiveError(null);
      setFootprintError(null);

      try {
        const [currentResp, histResp] = await Promise.all([
          api.getCurrentMetrics(target),
          api.getHistoricalMetrics(target),
        ]);
        setLiveMetrics(currentResp);
        setHistory(histResp);

        const [fpRes, periodRes, recRes] = await Promise.allSettled([
          api.estimateFootprint({
            instance_id: target,
            use_live_metrics: true,
            window_hours: windowHours,
          }),
          api.estimatePeriodFootprint({ instance_id: target }),
          api.evaluateRecommendations({
            instance_id: target,
            use_live_metrics: true,
            lookback_hours: 6,
          }),
        ]);

        if (fpRes.status === 'fulfilled') {
          setFootprint(fpRes.value);
        } else {
          setFootprint(null);
          setFootprintError(formatApiError(fpRes.reason));
        }

        if (periodRes.status === 'fulfilled') {
          setPeriodFootprint(periodRes.value);
        } else {
          setPeriodFootprint(null);
        }

        if (recRes.status === 'fulfilled') {
          setRecommendations(recRes.value);
        } else {
          setRecommendations(null);
        }
      } catch (err) {
        setLiveMetrics(null);
        setHistory(null);
        setFootprint(null);
        setPeriodFootprint(null);
        setLiveError(formatApiError(err));
      } finally {
        setLoadingLive(false);
      }
    },
    [instanceInput, windowHours]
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
        if (c.configured_ready_for_live_ec2) {
          await loadLivePipeline(c.settings.ec2_instance_id ?? undefined);
        }
      } catch (err) {
        if (!active) return;
        setBootError(formatApiError(err));
      } finally {
        if (active) setLoadingBoot(false);
      }
    }
    void bootstrap();
    return () => {
      active = false;
    };
  }, [loadLivePipeline]);

  async function runSyntheticOptimizationTest() {
    setSyntheticLoading(true);
    setFootprintError(null);
    try {
      const samples = syntheticCpuCsv
        .split(',')
        .map((v) => Number(v.trim()))
        .filter((n) => !Number.isNaN(n));
      const res = await api.evaluateRecommendations({
        use_live_metrics: false,
        simulated_instance_type: syntheticType,
        simulated_cpu_samples_pct: samples,
      });
      setRecommendations(res);
    } catch (err) {
      setFootprintError(formatApiError(err));
    } finally {
      setSyntheticLoading(false);
    }
  }

  const cpuHistory = history?.series?.CPUUtilization?.datapoints ?? [];

  return (
    <div className="container">
      <header className="top-bar">
        <div>
          <h1 style={{ margin: 0 }}>AquaCompute — Verification Console</h1>
          <div className="muted">
            Functional interface for live EC2 telemetry, documented WUE footprint estimates, advisory
            optimization, what-if simulation, and AquaMind RAG.
          </div>
        </div>
        <div className="controls-row">
          <input
            aria-label="EC2 Instance ID override"
            placeholder="Optional i-... override"
            value={instanceInput}
            onChange={(e) => setInstanceInput(e.target.value)}
          />
          <label>
            Window (h):{' '}
            <input
              type="number"
              min={1}
              max={720}
              style={{ width: 64 }}
              value={windowHours}
              onChange={(e) => setWindowHours(Number(e.target.value))}
            />
          </label>
          <button
            type="button"
            onClick={() => void loadLivePipeline()}
            disabled={loadingLive || loadingBoot}
          >
            {loadingLive ? 'Refreshing AWS...' : 'Fetch Live AWS Data'}
          </button>
        </div>
      </header>

      {loadingBoot && <div className="notice notice-info">Checking backend status...</div>}
      {bootError && (
        <div className="notice notice-error">
          <strong>Backend unreachable:</strong> {bootError}
        </div>
      )}

      {health && config && (
        <section className="panel" aria-labelledby="status-heading">
          <div className="panel-header">
            <h2 id="status-heading">Backend & AWS Configuration Status</h2>
            <span className="muted">
              Backend {health.version} ({health.environment}) | Poll interval:{' '}
              {config.settings.polling_interval_seconds}s | CW period:{' '}
              {config.settings.cloudwatch_metric_period_seconds}s
            </span>
          </div>
          {!config.configured_ready_for_live_ec2 ? (
            <div className="notice notice-warn">
              <strong>AWS Not Configured for Live EC2 Monitoring.</strong> Missing:{' '}
              {config.missing_configuration.join(', ')}.
              <ul>
                {config.setup_instructions.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
              <p className="muted">
                No fake readings are substituted in Live Metrics views. You can still test the
                What-If Simulator and Synthetic Optimization Test Mode below.
              </p>
            </div>
          ) : (
            <div className="notice notice-info">
              Target EC2: <code>{config.settings.ec2_instance_id}</code> in{' '}
              <code>{config.settings.aws_region}</code>. Note: CloudWatch metrics are aggregated in{' '}
              {config.settings.cloudwatch_metric_period_seconds}s periods (delayed, not instantaneous).
            </div>
          )}
        </section>
      )}

      {/* Panel 1: Live EC2 Telemetry */}
      <section className="panel" aria-labelledby="live-heading">
        <div className="panel-header">
          <h2 id="live-heading">EC2 Metrics</h2>
          <span className="badge badge-live">Live AWS Telemetry</span>
        </div>

        {loadingLive && <p>Loading CloudWatch metrics...</p>}
        {liveError && <div className="notice notice-error">{liveError}</div>}
        {!loadingLive && !liveError && !liveMetrics && (
          <p className="muted">
            No live CloudWatch data loaded yet. Configure AWS credentials/instance or click "Fetch
            Live AWS Data".
          </p>
        )}

        {liveMetrics && (
          <>
            <p className="muted">
              Instance: <strong>{liveMetrics.instance.instance_id}</strong> (
              {liveMetrics.instance.instance_type ?? 'unknown type'}, state:{' '}
              {liveMetrics.instance.state ?? 'unknown'}, region: {liveMetrics.instance.region}) |
              Collected: {new Date(liveMetrics.collected_at).toLocaleString()} | Period:{' '}
              {liveMetrics.period_seconds}s
            </p>
            <table>
              <thead>
                <tr>
                  <th>Metric</th>
                  <th>Stat</th>
                  <th>Value</th>
                  <th>Unit</th>
                  <th>Status</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {Object.values(liveMetrics.metrics).map((m) => (
                  <tr key={m.metric_name}>
                    <td>{m.metric_name}</td>
                    <td>{m.statistic}</td>
                    <td>{m.value !== null ? m.value.toFixed(2) : 'Unavailable'}</td>
                    <td>{m.unit ?? '-'}</td>
                    <td>{m.status}</td>
                    <td>{m.timestamp ? new Date(m.timestamp).toLocaleString() : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {liveMetrics.notes.map((n) => (
              <p key={n} className="muted">
                {n}
              </p>
            ))}
          </>
        )}
      </section>

      {/* Panel 2: Calculated Water-Footprint Estimates */}
      <section className="panel" aria-labelledby="footprint-heading">
        <div className="panel-header">
          <h2 id="footprint-heading">Water-Footprint Estimation (Module A)</h2>
          <span className="badge badge-calculated">Calculated Estimate</span>
        </div>
        <p className="muted">
          AWS does not measure liters of water directly. Estimates apply documented server CPU-power
          curves, PUE ({catalog?.default_pue ?? 1.15}), and AWS direct WUE (
          {catalog?.default_aws_wue_liters_per_kwh ?? 0.15} L/kWh).
        </p>

        {footprintError && <div className="notice notice-warn">{footprintError}</div>}

        {footprint && (
          <div>
            <table>
              <tbody>
                <tr>
                  <th>Estimated Water Footprint</th>
                  <td>
                    <strong>{footprint.estimated_water_liters.toFixed(6)} L</strong> (over{' '}
                    {footprint.inputs_used.window_hours}h)
                  </td>
                </tr>
                <tr>
                  <th>Estimated Facility Energy</th>
                  <td>{footprint.estimated_energy_kwh.toFixed(6)} kWh</td>
                </tr>
                <tr>
                  <th>Observed CPU Input</th>
                  <td>
                    {footprint.inputs_used.cpu_utilization_pct !== null
                      ? `${footprint.inputs_used.cpu_utilization_pct.toFixed(2)}%`
                      : 'Insufficient data'}{' '}
                    ({footprint.inputs_used.metrics_source})
                  </td>
                </tr>
                <tr>
                  <th>Methodology</th>
                  <td>
                    <code>{footprint.methodology_name}</code> — {footprint.methodology_reference}
                  </td>
                </tr>
              </tbody>
            </table>
            <ul>
              {footprint.assumptions.map((a) => (
                <li key={a} className="muted">
                  {a}
                </li>
              ))}
            </ul>
          </div>
        )}

        {periodFootprint && (
          <div style={{ marginTop: 12 }}>
            <h3>Time-Period Total ({periodFootprint.datapoints_used} CloudWatch buckets)</h3>
            <p>
              Total Water: <strong>{periodFootprint.total_estimated_water_liters.toFixed(6)} L</strong>{' '}
              (Uncertainty ±40%: {periodFootprint.uncertainty_low_liters.toFixed(6)}–
              {periodFootprint.uncertainty_high_liters.toFixed(6)} L) | Industry 1.80 L/kWh
              benchmark: {periodFootprint.industry_avg_water_liters.toFixed(6)} L
            </p>
          </div>
        )}
      </section>

      {/* Panel 3: Historical Trends */}
      <section className="panel" aria-labelledby="history-heading">
        <div className="panel-header">
          <h2 id="history-heading">Historical CloudWatch Trends</h2>
          <span className="badge badge-live">Live AWS History</span>
        </div>
        {cpuHistory.length === 0 ? (
          <p className="muted">No historical CloudWatch CPU datapoints loaded.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>CPUUtilization (%)</th>
              </tr>
            </thead>
            <tbody>
              {cpuHistory.slice(-12).map((pt) => (
                <tr key={pt.timestamp}>
                  <td>{new Date(pt.timestamp).toLocaleString()}</td>
                  <td>{pt.value.toFixed(2)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* Panel 4: Advisory Optimization Recommendations */}
      <section className="panel" aria-labelledby="opt-heading">
        <div className="panel-header">
          <h2 id="opt-heading">Optimization Recommendations (Module B)</h2>
          <span className="badge badge-advisory">Advisory Only</span>
        </div>

        <div className="controls-row" style={{ marginBottom: 10 }}>
          <span className="badge badge-simulated">Synthetic Test Mode</span>
          <select value={syntheticType} onChange={(e) => setSyntheticType(e.target.value)}>
            {(catalog?.profiles.map((p) => p.instance_type) ?? ['t3.medium', 't3.micro']).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <input
            aria-label="Synthetic CPU samples"
            value={syntheticCpuCsv}
            onChange={(e) => setSyntheticCpuCsv(e.target.value)}
            placeholder="e.g. 3.2, 4.1, 2.8"
          />
          <button
            type="button"
            onClick={() => void runSyntheticOptimizationTest()}
            disabled={syntheticLoading}
          >
            {syntheticLoading ? 'Analyzing...' : 'Test Synthetic Workload'}
          </button>
        </div>

        {recommendations && (
          <div>
            <p>
              Input Source:{' '}
              <span
                className={`badge ${
                  recommendations.inputs_classification === 'live_aws_cloudwatch'
                    ? 'badge-live'
                    : 'badge-simulated'
                }`}
              >
                {recommendations.inputs_classification}
              </span>{' '}
              | Workload Band: <strong>{recommendations.workload_band}</strong> | Avg CPU:{' '}
              {recommendations.average_cpu_pct ?? 'N/A'}%
            </p>
            <p className="muted">{recommendations.advisory_notice}</p>
            {recommendations.recommendations.length === 0 ? (
              <p className="muted">No optimization recommendations generated.</p>
            ) : (
              <ul>
                {recommendations.recommendations.map((rec) => (
                  <li key={rec.recommendation_id} style={{ marginBottom: 8 }}>
                    <strong>{rec.title}</strong> — Est. reduction:{' '}
                    {rec.estimated_water_reduction_pct.toFixed(2)}% (
                    {rec.estimated_daily_water_saved_liters.toFixed(6)} L/day)
                    <div className="muted">{rec.rationale}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Panel 5: What-If Simulator */}
      <WhatIfPanel
        profiles={catalog?.profiles ?? []}
        defaultInstanceType={liveMetrics?.instance.instance_type}
        defaultCpuPct={liveMetrics?.metrics?.CPUUtilization?.value ?? undefined}
      />

      {/* Panel 6: AquaMind Integration */}
      <AquaMindPanel status={aquaMindStatus} />
    </div>
  );
}
