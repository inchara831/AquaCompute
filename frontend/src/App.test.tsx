import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';

describe('AquaCompute verification console', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows clear AWS Not Configured state without fabricating live metrics', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/health')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            service: 'AquaCompute',
            version: '0.1.0',
            environment: 'development',
            timestamp: '2026-11-28T10:00:00Z',
            checks: { api: 'ok', aws_ec2_target: 'not_configured' },
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/v1/config/status')) {
        return new Response(
          JSON.stringify({
            configured_ready_for_live_ec2: false,
            configured_ready_for_aquamind: false,
            settings: {
              aws_region_configured: false,
              aws_region: null,
              aws_auth_mode: 'default_credential_chain',
              ec2_instance_configured: false,
              ec2_instance_id: null,
              polling_interval_seconds: 300,
              cloudwatch_metric_period_seconds: 300,
              s3_configured: false,
              bedrock_configured: false,
            },
            missing_configuration: ['AWS_REGION', 'EC2_INSTANCE_ID'],
            setup_instructions: ['Set AWS_REGION', 'Set EC2_INSTANCE_ID'],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/v1/analytics/profiles')) {
        return new Response(
          JSON.stringify({
            default_pue: 1.15,
            default_aws_wue_liters_per_kwh: 0.15,
            industry_avg_wue_liters_per_kwh: 1.8,
            methodology_reference: 'AWS Sustainability',
            profiles: [
              {
                instance_type: 't3.medium',
                vcpus: 2,
                memory_gib: 4,
                idle_watts: 3.4,
                max_watts: 12.5,
                architecture: 'x86_64',
              },
              {
                instance_type: 't4g.medium',
                vcpus: 2,
                memory_gib: 4,
                idle_watts: 2.1,
                max_watts: 7.2,
                architecture: 'arm64',
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/v1/aquamind/status')) {
        return new Response(
          JSON.stringify({
            status: 'not_configured',
            bedrock_region: null,
            knowledge_base_configured: false,
            model_id: null,
            setup_instructions: ['Set BEDROCK_KB_ID'],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/v1/analytics/what-if')) {
        return new Response(
          JSON.stringify({
            data_classification: 'simulated_scenario',
            is_live_aws_data: false,
            is_simulated_scenario: true,
            baseline: {
              label: 'Baseline',
              instance_type: 't3.medium',
              cpu_utilization_pct: 15,
              runtime_hours: 24,
              pue_factor: 1.15,
              wue_liters_per_kwh: 0.15,
              estimated_it_energy_kwh: 0.11,
              estimated_total_energy_kwh: 0.13,
              estimated_water_liters: 0.017,
              uncertainty_low_liters: 0.01,
              uncertainty_high_liters: 0.024,
              water_delta_liters: 0,
              water_reduction_pct: 0,
              energy_delta_kwh: 0,
              assumptions: ['Test assumption'],
            },
            scenarios: [
              {
                label: 'Graviton',
                instance_type: 't4g.medium',
                cpu_utilization_pct: 15,
                runtime_hours: 24,
                pue_factor: 1.15,
                wue_liters_per_kwh: 0.15,
                estimated_it_energy_kwh: 0.068,
                estimated_total_energy_kwh: 0.079,
                estimated_water_liters: 0.01,
                uncertainty_low_liters: 0.006,
                uncertainty_high_liters: 0.014,
                water_delta_liters: -0.007,
                water_reduction_pct: 39.8,
                energy_delta_kwh: -0.051,
                assumptions: ['Graviton assumption'],
              },
            ],
            simulated_at: '2026-11-28T10:00:00Z',
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/AWS Not Configured for Live EC2 Monitoring/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Live AWS Telemetry/i)).toBeInTheDocument();
    expect(screen.getByText(/Calculated Estimate/i)).toBeInTheDocument();
    expect(screen.getByText(/Simulated Scenario/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Run What-If Comparison/i }));
    await waitFor(() => {
      expect(screen.getByText(/39.80%/i)).toBeInTheDocument();
    });
  });

  it('renders live AWS metrics, unavailable metric labels, and calculated water estimates', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/health')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            service: 'AquaCompute',
            version: '0.1.0',
            environment: 'development',
            timestamp: '2026-11-28T10:00:00Z',
            checks: { api: 'ok', aws_ec2_target: 'configured' },
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/v1/config/status')) {
        return new Response(
          JSON.stringify({
            configured_ready_for_live_ec2: true,
            configured_ready_for_aquamind: false,
            settings: {
              aws_region_configured: true,
              aws_region: 'us-east-1',
              aws_auth_mode: 'default_credential_chain',
              ec2_instance_configured: true,
              ec2_instance_id: 'i-0123456789abcdef0',
              polling_interval_seconds: 300,
              cloudwatch_metric_period_seconds: 300,
              s3_configured: false,
              bedrock_configured: false,
            },
            missing_configuration: [],
            setup_instructions: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/v1/analytics/profiles')) {
        return new Response(
          JSON.stringify({
            default_pue: 1.15,
            default_aws_wue_liters_per_kwh: 0.15,
            industry_avg_wue_liters_per_kwh: 1.8,
            methodology_reference: 'AWS Sustainability',
            profiles: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/v1/aquamind/status')) {
        return new Response(
          JSON.stringify({
            status: 'not_configured',
            bedrock_region: null,
            knowledge_base_configured: false,
            model_id: null,
            setup_instructions: [],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/api/v1/metrics/current')) {
        return new Response(
          JSON.stringify({
            data_classification: 'live_aws_data',
            is_live_aws_data: true,
            is_calculated_estimate: false,
            is_demo_data: false,
            source: 'Amazon CloudWatch + Amazon EC2',
            collected_at: '2026-11-28T10:00:00Z',
            period_seconds: 300,
            polling_interval_seconds: 300,
            instance: {
              instance_id: 'i-0123456789abcdef0',
              region: 'us-east-1',
              instance_type: 't3.micro',
              state: 'running',
              availability_zone: 'us-east-1a',
              platform_details: 'Linux/UNIX',
            },
            metrics: {
              CPUUtilization: {
                metric_name: 'CPUUtilization',
                namespace: 'AWS/EC2',
                statistic: 'Average',
                unit: 'Percent',
                value: 14.5,
                timestamp: '2026-11-28T09:55:00Z',
                status: 'available',
              },
              DiskReadOps: {
                metric_name: 'DiskReadOps',
                namespace: 'AWS/EC2',
                statistic: 'Sum',
                unit: 'Count',
                value: null,
                timestamp: null,
                status: 'unavailable',
              },
            },
            notes: ['CloudWatch does not directly measure water consumption.'],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/api/v1/metrics/history')) {
        return new Response(
          JSON.stringify({
            data_classification: 'live_aws_data',
            is_live_aws_data: true,
            is_calculated_estimate: false,
            source: 'Amazon CloudWatch',
            instance_id: 'i-0123456789abcdef0',
            region: 'us-east-1',
            start_time: '2026-11-28T04:00:00Z',
            end_time: '2026-11-28T10:00:00Z',
            period_seconds: 300,
            series: {
              CPUUtilization: {
                metric_name: 'CPUUtilization',
                unit: 'Percent',
                statistic: 'Average',
                datapoints: [{ timestamp: '2026-11-28T09:55:00Z', value: 14.5 }],
              },
            },
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/v1/footprint/estimate')) {
        return new Response(
          JSON.stringify({
            data_classification: 'calculated_estimate',
            is_live_aws_data: false,
            is_calculated_estimate: true,
            estimated_water_liters: 0.0124,
            estimated_energy_kwh: 0.095,
            wue_liters_per_kwh: 0.15,
            pue_factor: 1.15,
            methodology_name: 'linear-cpu-power-pue-greengrid-wue-v1',
            methodology_reference: 'AWS Sustainability',
            assumptions: ['IT power assumption'],
            inputs_used: {
              instance_id: 'i-0123456789abcdef0',
              region: 'us-east-1',
              instance_type: 't3.micro',
              cpu_utilization_pct: 14.5,
              window_hours: 24,
              metrics_timestamp: '2026-11-28T09:55:00Z',
              metrics_source: 'live_aws_cloudwatch',
            },
            calculated_at: '2026-11-28T10:00:00Z',
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/v1/analytics/footprint/period')) {
        return new Response('{}', { status: 422 });
      }
      if (url.endsWith('/api/v1/analytics/recommendations')) {
        return new Response(
          JSON.stringify({
            data_classification: 'advisory_analysis',
            inputs_classification: 'live_aws_cloudwatch',
            instance_id: 'i-0123456789abcdef0',
            instance_type: 't3.micro',
            workload_band: 'underutilized',
            average_cpu_pct: 14.5,
            peak_cpu_pct: 14.5,
            datapoints_analyzed: 1,
            baseline_daily_water_liters: 0.0124,
            advisory_notice: 'Advisory only.',
            recommendations: [],
            evaluated_at: '2026-11-28T10:00:00Z',
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/0\.012400 L/i)).toBeInTheDocument();
    });
    expect(screen.getByText('Unavailable')).toBeInTheDocument();
    expect(screen.getByText(/underutilized/i)).toBeInTheDocument();
  });
});
