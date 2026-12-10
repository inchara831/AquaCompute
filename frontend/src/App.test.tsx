import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';

describe('AquaCompute classic dashboard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows clear AWS setup guidance when unconfigured and lets user run What-If Simulator', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/health')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            service: 'AquaCompute',
            version: '0.1.0',
            environment: 'development',
            timestamp: '2026-11-30T10:00:00Z',
            checks: { api: 'ok', aws_ec2_target: 'not_configured', bedrock_kb: 'not_configured' },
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
              label: 'Current setup (t3.medium, 24h)',
              instance_type: 't3.medium',
              cpu_utilization_pct: 15,
              runtime_hours: 24,
              pue_factor: 1.15,
              wue_liters_per_kwh: 0.15,
              estimated_it_energy_kwh: 0.114,
              estimated_total_energy_kwh: 0.131,
              estimated_water_liters: 0.0171,
              uncertainty_low_liters: 0.0103,
              uncertainty_high_liters: 0.0239,
              water_delta_liters: 0,
              water_reduction_pct: 0,
              energy_delta_kwh: 0,
              assumptions: ['Linear CPU power curve'],
            },
            scenarios: [
              {
                label: 'Energy-efficient Graviton server (t4g.medium, 24h)',
                instance_type: 't4g.medium',
                cpu_utilization_pct: 15,
                runtime_hours: 24,
                pue_factor: 1.15,
                wue_liters_per_kwh: 0.15,
                estimated_it_energy_kwh: 0.068,
                estimated_total_energy_kwh: 0.079,
                estimated_water_liters: 0.0102,
                uncertainty_low_liters: 0.0061,
                uncertainty_high_liters: 0.0143,
                water_delta_liters: -0.0069,
                water_reduction_pct: 40.3,
                energy_delta_kwh: -0.052,
                assumptions: ['Graviton profile'],
              },
            ],
            simulated_at: '2026-11-30T10:00:00Z',
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/AWS is not connected yet/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/1\. Monitored AWS Resource/i)).toBeInTheDocument();
    expect(screen.getByText(/2\. Estimated Water Footprint/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Try Simulated What-If Calculator Instead/i }));
    fireEvent.click(screen.getByRole('button', { name: /Compare Scenarios/i }));

    await waitFor(() => {
      expect(screen.getByText(/40\.3%/i)).toBeInTheDocument();
    });
  });

  it('renders resource-wise overview, live AWS badge, trend chart, and AquaMind tab', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/health')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            service: 'AquaCompute',
            version: '0.1.0',
            environment: 'development',
            timestamp: '2026-11-30T10:00:00Z',
            checks: { api: 'ok', aws_ec2_target: 'configured', bedrock_kb: 'configured' },
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/v1/config/status')) {
        return new Response(
          JSON.stringify({
            configured_ready_for_live_ec2: true,
            configured_ready_for_aquamind: true,
            settings: {
              aws_region_configured: true,
              aws_region: 'us-east-1',
              aws_auth_mode: 'default_credential_chain',
              ec2_instance_configured: true,
              ec2_instance_id: 'i-0123456789abcdef0',
              polling_interval_seconds: 300,
              cloudwatch_metric_period_seconds: 300,
              s3_configured: false,
              bedrock_configured: true,
            },
            missing_configuration: [],
            setup_instructions: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/v1/metrics/instances')) {
        return new Response(
          JSON.stringify({
            region: 'us-east-1',
            instances: [
              {
                instance_id: 'i-0123456789abcdef0',
                instance_name: 'WebApp-Prod',
                region: 'us-east-1',
                instance_type: 't3.micro',
                state: 'running',
                availability_zone: 'us-east-1a',
                platform_details: 'Linux/UNIX',
              },
            ],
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
            status: 'configured',
            bedrock_region: 'us-east-1',
            knowledge_base_configured: true,
            model_id: 'anthropic.claude-3-haiku-20240307-v1:0',
            setup_instructions: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/v1/analytics/resource-overview')) {
        return new Response(
          JSON.stringify({
            data_classification: 'resource_overview',
            resource_id: 'i-0123456789abcdef0',
            resource_name: 'WebApp-Prod',
            resource_type: 't3.micro',
            region: 'us-east-1',
            state: 'running',
            window_hours: 24,
            period_label: 'Last 24 hours',
            last_updated_at: '2026-11-30T10:00:00Z',
            aggregation_period_seconds: 3600,
            usage_status: 'idle',
            usage_label: 'Mostly idle (very low activity)',
            average_cpu_pct: 3.4,
            estimate_status: 'estimated',
            estimated_water_liters: 0.0152,
            uncertainty_low_liters: 0.0091,
            uncertainty_high_liters: 0.0213,
            estimated_energy_kwh: 0.1165,
            wue_liters_per_kwh: 0.15,
            pue_factor: 1.15,
            plain_english_why: 'During last 24 hours, this t3.micro server averaged 3.4% CPU usage.',
            plain_english_method: 'Calculated from real AWS CloudWatch CPU readings.',
            top_action_title: 'Review idle instance runtime & consider off-hours scheduling',
            top_action_summary: 'Advisory only — potential reduction ~50.0%.',
            recommendations: [
              {
                recommendation_id: 'adv-idle-schedule',
                category: 'schedule_idle_stop',
                title: 'Review idle instance runtime & consider off-hours scheduling',
                advisory_only: true,
                rationale: 'Observed average CPU is below 5%.',
                supporting_evidence: {},
                suggested_target_instance_type: null,
                estimated_daily_water_saved_liters: 0.0076,
                estimated_water_reduction_pct: 50.0,
                assumptions: ['12h/day schedule'],
              },
            ],
            trend_buckets: [
              {
                timestamp: '2026-11-30T09:00:00Z',
                cpu_utilization_pct: 3.4,
                period_hours: 1,
                estimated_it_energy_kwh: 0.004,
                estimated_total_energy_kwh: 0.0046,
                estimated_water_liters: 0.0006,
              },
            ],
            assumptions: ['IT power curve assumption'],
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
            collected_at: '2026-11-30T10:00:00Z',
            period_seconds: 300,
            polling_interval_seconds: 300,
            instance: {
              instance_id: 'i-0123456789abcdef0',
              instance_name: 'WebApp-Prod',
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
                value: 3.4,
                timestamp: '2026-11-30T09:55:00Z',
                status: 'available',
              },
            },
            notes: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/v1/analytics/resources-summary')) {
        return new Response(
          JSON.stringify({
            data_classification: 'resources_summary',
            region: 'us-east-1',
            window_hours: 24,
            period_label: 'Last 24 hours',
            last_updated_at: '2026-11-30T10:00:00Z',
            resource_count: 2,
            estimated_resource_count: 1,
            total_estimated_water_liters: 0.0152,
            total_uncertainty_low_liters: 0.0091,
            total_uncertainty_high_liters: 0.0213,
            total_estimated_energy_kwh: 0.1165,
            resources: [
              {
                resource_id: 'i-0123456789abcdef0',
                resource_name: 'WebApp-Prod',
                resource_type: 't3.micro',
                region: 'us-east-1',
                state: 'running',
                usage_status: 'idle',
                usage_label: 'Mostly idle (very low activity)',
                average_cpu_pct: 3.4,
                estimate_status: 'estimated',
                estimated_water_liters: 0.0152,
                uncertainty_low_liters: 0.0091,
                uncertainty_high_liters: 0.0213,
                estimated_energy_kwh: 0.1165,
                top_action_title: 'Review idle instance runtime & consider off-hours scheduling',
              },
              {
                resource_id: 'i-0fedcba9876543210',
                resource_name: 'Batch-Stopped',
                resource_type: 't3.small',
                region: 'us-east-1',
                state: 'stopped',
                usage_status: 'insufficient_data',
                usage_label: 'Not enough data to estimate',
                average_cpu_pct: null,
                estimate_status: 'insufficient_data',
                estimated_water_liters: null,
                uncertainty_low_liters: null,
                uncertainty_high_liters: null,
                estimated_energy_kwh: null,
                top_action_title: 'Check server status or choose a longer time window',
              },
            ],
            notes: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/v1/aquamind/ask')) {
        return new Response(
          JSON.stringify({
            answer: 'Your WebApp-Prod server is mostly idle [Source 1].',
            citations: [
              {
                source_uri: 's3://docs/wue.pdf',
                source_type: 'S3',
                excerpt: 'WUE measures cooling water per IT kWh.',
                score: 0.9,
                metadata: {},
              },
            ],
            live_metrics_included: true,
            bedrock_model_id: 'anthropic.claude-3-haiku-20240307-v1:0',
            provenance_note: 'CloudWatch does not directly measure liters of water.',
            answered_at: '2026-11-30T10:00:00Z',
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    render(<App />);

    await waitFor(() => {
      expect(screen.getAllByText(/0\.0152 Liters/i).length).toBeGreaterThanOrEqual(2);
    });
    expect(screen.getByText('5 minutes')).toBeInTheDocument();
    expect(screen.getByText('60 minutes')).toBeInTheDocument();
    expect(screen.getByText(/Total Estimated Water Footprint/i)).toBeInTheDocument();
    expect(screen.getByText(/Batch-Stopped/i)).toBeInTheDocument();
    expect(screen.getAllByText(/WebApp-Prod/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByLabelText(/Estimated water footprint trend over time/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Ask AquaMind \(AI Guide\)/i }));
    expect(screen.getByRole('button', { name: /Generate Full AquaMind Brief/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Ask AquaMind$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Your WebApp-Prod server is mostly idle/i)).toBeInTheDocument();
    });
  });
});
