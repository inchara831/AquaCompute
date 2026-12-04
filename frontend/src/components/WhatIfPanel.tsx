import { useEffect, useState } from 'react';
import { api, ApiRequestError } from '../api/client';
import type { Ec2PowerProfile, WhatIfResponse } from '../types/api';

interface WhatIfPanelProps {
  profiles: Ec2PowerProfile[];
  defaultInstanceType?: string | null;
  defaultCpuPct?: number | null;
}

export function WhatIfPanel({
  profiles,
  defaultInstanceType,
  defaultCpuPct,
}: WhatIfPanelProps) {
  const catalogTypes = profiles.map((p) => p.instance_type);
  const initialType =
    defaultInstanceType && catalogTypes.includes(defaultInstanceType)
      ? defaultInstanceType
      : catalogTypes[0] ?? 't3.medium';

  const [baseType, setBaseType] = useState<string>(initialType);
  const [baseCpu, setBaseCpu] = useState<number>(
    defaultCpuPct !== null && defaultCpuPct !== undefined ? Math.round(defaultCpuPct) : 15
  );
  const [baseHours, setBaseHours] = useState<number>(24);

  const [altType, setAltType] = useState<string>('t4g.medium');
  const [altCpu, setAltCpu] = useState<number>(
    defaultCpuPct !== null && defaultCpuPct !== undefined ? Math.round(defaultCpuPct) : 15
  );
  const [altHours, setAltHours] = useState<number>(12);

  const [result, setResult] = useState<WhatIfResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (defaultInstanceType && catalogTypes.includes(defaultInstanceType)) {
      setBaseType(defaultInstanceType);
    }
    if (defaultCpuPct !== null && defaultCpuPct !== undefined) {
      setBaseCpu(Math.round(defaultCpuPct));
    }
  }, [defaultInstanceType, defaultCpuPct, catalogTypes.length]);

  async function handleSimulate(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const resp = await api.runWhatIf({
        baseline: {
          label: `Current setup (${baseType}, ${baseHours}h)`,
          instance_type: baseType,
          cpu_utilization_pct: baseCpu,
          runtime_hours: baseHours,
        },
        scenarios: [
          {
            label: `Energy-efficient Graviton server (${altType}, ${baseHours}h)`,
            instance_type: altType,
            cpu_utilization_pct: altCpu,
            runtime_hours: baseHours,
          },
          {
            label: `Turned off outside work hours (${baseType}, ${altHours}h)`,
            instance_type: baseType,
            cpu_utilization_pct: baseCpu,
            runtime_hours: altHours,
          },
          {
            label: `Both changes together (${altType}, ${altHours}h)`,
            instance_type: altType,
            cpu_utilization_pct: altCpu,
            runtime_hours: altHours,
          },
        ],
      });
      setResult(resp);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Could not run comparison right now.'
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="card" aria-labelledby="whatif-heading">
      <div className="card-header">
        <h2 id="whatif-heading">What-If Simulator</h2>
        <span className="badge badge-simulated">Simulated Scenario</span>
      </div>
      <p className="muted">
        Explore how switching server types, lowering usage, or running fewer hours could change
        estimated water use. These comparisons are simulated and do not alter your AWS account.
      </p>

      <form onSubmit={handleSimulate}>
        <div className="grid-2">
          <div className="card card-champagne" style={{ marginBottom: 0 }}>
            <h3>Your Starting Point</h3>
            <div className="field" style={{ marginBottom: 10 }}>
              <label htmlFor="base-type">Server size / type</label>
              <select
                id="base-type"
                value={baseType}
                onChange={(e) => setBaseType(e.target.value)}
              >
                {(catalogTypes.length ? catalogTypes : ['t3.micro', 't3.medium', 'm5.large']).map(
                  (t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  )
                )}
              </select>
            </div>
            <div className="field" style={{ marginBottom: 10 }}>
              <label htmlFor="base-cpu">Average activity level (% CPU)</label>
              <input
                id="base-cpu"
                type="number"
                min={0}
                max={100}
                value={baseCpu}
                onChange={(e) => setBaseCpu(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="base-hours">Hours running per day</label>
              <input
                id="base-hours"
                type="number"
                min={1}
                max={24}
                value={baseHours}
                onChange={(e) => setBaseHours(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="card card-champagne" style={{ marginBottom: 0 }}>
            <h3>What If You Changed To...</h3>
            <div className="field" style={{ marginBottom: 10 }}>
              <label htmlFor="alt-type">Different server type</label>
              <select
                id="alt-type"
                value={altType}
                onChange={(e) => setAltType(e.target.value)}
              >
                {(catalogTypes.length ? catalogTypes : ['t4g.micro', 't4g.medium', 'm6g.large']).map(
                  (t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  )
                )}
              </select>
            </div>
            <div className="field" style={{ marginBottom: 10 }}>
              <label htmlFor="alt-cpu">Lower or adjusted activity (% CPU)</label>
              <input
                id="alt-cpu"
                type="number"
                min={0}
                max={100}
                value={altCpu}
                onChange={(e) => setAltCpu(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="alt-hours">Shorter runtime (hours/day)</label>
              <input
                id="alt-hours"
                type="number"
                min={1}
                max={24}
                value={altHours}
                onChange={(e) => setAltHours(Number(e.target.value))}
              />
            </div>
          </div>
        </div>

        <div style={{ marginTop: 14 }}>
          <button type="submit" className="btn-primary" disabled={loading}>
            {loading ? 'Calculating comparison...' : 'Compare Scenarios'}
          </button>
        </div>
      </form>

      {error && <div className="banner banner-error" style={{ marginTop: 12 }}>{error}</div>}

      {result && (
        <div style={{ marginTop: 16 }}>
          <table>
            <thead>
              <tr>
                <th>Scenario (Simulated)</th>
                <th>Estimated Energy</th>
                <th>Estimated Water</th>
                <th>Potential Water Savings</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <strong>{result.baseline.label}</strong>
                </td>
                <td>{result.baseline.estimated_total_energy_kwh.toFixed(4)} kWh</td>
                <td>{result.baseline.estimated_water_liters.toFixed(5)} L</td>
                <td>Starting baseline</td>
              </tr>
              {result.scenarios.map((sc) => (
                <tr key={sc.label}>
                  <td>{sc.label}</td>
                  <td>{sc.estimated_total_energy_kwh.toFixed(4)} kWh</td>
                  <td>{sc.estimated_water_liters.toFixed(5)} L</td>
                  <td>
                    <strong>{sc.water_reduction_pct.toFixed(1)}%</strong> (
                    {Math.abs(sc.water_delta_liters).toFixed(5)} L{' '}
                    {sc.water_delta_liters <= 0 ? 'less' : 'more'})
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted" style={{ marginTop: 10 }}>
            <strong>Assumptions:</strong> {result.baseline.assumptions.join(' ')}
          </p>
        </div>
      )}
    </section>
  );
}
