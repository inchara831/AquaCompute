import { useState } from 'react';
import { api, ApiRequestError } from '../api/client';
import type {
  Ec2PowerProfile,
  WhatIfResponse,
} from '../types/api';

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
  const [baseCpu, setBaseCpu] = useState<number>(defaultCpuPct ?? 15);
  const [baseHours, setBaseHours] = useState<number>(24);

  const [altType, setAltType] = useState<string>('t4g.medium');
  const [altCpu, setAltCpu] = useState<number>(defaultCpuPct ?? 15);
  const [altHours, setAltHours] = useState<number>(12);

  const [result, setResult] = useState<WhatIfResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSimulate(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const resp = await api.runWhatIf({
        baseline: {
          label: `Baseline (${baseType})`,
          instance_type: baseType,
          cpu_utilization_pct: baseCpu,
          runtime_hours: baseHours,
        },
        scenarios: [
          {
            label: `Graviton / Alt Instance (${altType}, ${baseHours}h)`,
            instance_type: altType,
            cpu_utilization_pct: altCpu,
            runtime_hours: baseHours,
          },
          {
            label: `Reduced Runtime (${baseType}, ${altHours}h)`,
            instance_type: baseType,
            cpu_utilization_pct: baseCpu,
            runtime_hours: altHours,
          },
          {
            label: `Combined (${altType}, ${altHours}h)`,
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
          ? `${err.errorCode}: ${err.message}`
          : 'Failed to run what-if simulation.'
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="whatif-heading">
      <div className="panel-header">
        <h2 id="whatif-heading">What-If Simulator</h2>
        <span className="badge badge-simulated">Simulated Scenario</span>
      </div>
      <p className="muted">
        Compares hypothetical EC2 types, CPU utilization, and runtime durations using the documented
        PUE/WUE power model. Values below are simulated, not live AWS measurements.
      </p>

      <form onSubmit={handleSimulate} className="grid-2">
        <div>
          <h3>Baseline Configuration</h3>
          <label>
            Instance Type:{' '}
            <select value={baseType} onChange={(e) => setBaseType(e.target.value)}>
              {(catalogTypes.length ? catalogTypes : ['t3.micro', 't3.medium', 'm5.large']).map(
                (t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                )
              )}
            </select>
          </label>
          <br />
          <label>
            CPU (%):{' '}
            <input
              type="number"
              min={0}
              max={100}
              step={1}
              value={baseCpu}
              onChange={(e) => setBaseCpu(Number(e.target.value))}
            />
          </label>
          <br />
          <label>
            Runtime (hours):{' '}
            <input
              type="number"
              min={1}
              max={8760}
              step={1}
              value={baseHours}
              onChange={(e) => setBaseHours(Number(e.target.value))}
            />
          </label>
        </div>

        <div>
          <h3>Candidate Changes</h3>
          <label>
            Candidate Instance Type:{' '}
            <select value={altType} onChange={(e) => setAltType(e.target.value)}>
              {(catalogTypes.length ? catalogTypes : ['t4g.micro', 't4g.medium', 'm6g.large']).map(
                (t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                )
              )}
            </select>
          </label>
          <br />
          <label>
            Candidate CPU (%):{' '}
            <input
              type="number"
              min={0}
              max={100}
              step={1}
              value={altCpu}
              onChange={(e) => setAltCpu(Number(e.target.value))}
            />
          </label>
          <br />
          <label>
            Scheduled Runtime (hours):{' '}
            <input
              type="number"
              min={1}
              max={8760}
              step={1}
              value={altHours}
              onChange={(e) => setAltHours(Number(e.target.value))}
            />
          </label>
        </div>

        <div>
          <button type="submit" disabled={loading}>
            {loading ? 'Simulating...' : 'Run What-If Comparison'}
          </button>
        </div>
      </form>

      {error && <div className="notice notice-error">{error}</div>}

      {result && (
        <div>
          <table>
            <thead>
              <tr>
                <th>Scenario</th>
                <th>Instance</th>
                <th>CPU (%)</th>
                <th>Hours</th>
                <th>Total Energy (kWh)</th>
                <th>Est. Water (L)</th>
                <th>Reduction (%)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <strong>{result.baseline.label}</strong>
                </td>
                <td>{result.baseline.instance_type}</td>
                <td>{result.baseline.cpu_utilization_pct.toFixed(1)}</td>
                <td>{result.baseline.runtime_hours}</td>
                <td>{result.baseline.estimated_total_energy_kwh.toFixed(6)}</td>
                <td>{result.baseline.estimated_water_liters.toFixed(6)}</td>
                <td>0.0% (baseline)</td>
              </tr>
              {result.scenarios.map((sc) => (
                <tr key={sc.label}>
                  <td>{sc.label}</td>
                  <td>{sc.instance_type}</td>
                  <td>{sc.cpu_utilization_pct.toFixed(1)}</td>
                  <td>{sc.runtime_hours}</td>
                  <td>{sc.estimated_total_energy_kwh.toFixed(6)}</td>
                  <td>{sc.estimated_water_liters.toFixed(6)}</td>
                  <td>{sc.water_reduction_pct.toFixed(2)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">
            Assumptions: {result.baseline.assumptions.join(' | ')}
          </p>
        </div>
      )}
    </section>
  );
}
