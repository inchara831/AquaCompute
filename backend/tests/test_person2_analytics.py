"""Module C tests: Water-footprint formulas, edge cases, optimization bands, what-if, and AquaMind brief."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.analytics.instance_profiles import AWS_DEFAULT_PUE, AWS_DIRECT_WUE_LITERS_PER_KWH
from app.analytics.optimizer import analyze_optimization, classify_workload
from app.analytics.water_footprint import (
    AquaComputeWaterFootprintCalculator,
    compute_water_footprint,
)
from app.analytics.what_if import WhatIfScenarioInput, run_what_if_simulation
from app.api.deps import get_aquamind_service, get_cloudwatch_client
from app.aws.bedrock_kb import BedrockKnowledgeBaseClient
from app.aws.cloudwatch import CloudWatchEc2Client
from app.core.config import Settings
from app.core.exceptions import InsufficientDataError
from app.main import create_app
from app.models.footprint import FootprintInputsSummary
from app.services.aquamind import AquaMindService
from tests.test_aquamind_rag import StubAgentRuntime, StubBedrockRuntime
from tests.test_cloudwatch_metrics import StubCloudWatchClient, StubEc2Client


def test_water_footprint_formula_units_and_exact_math() -> None:
    # t3.micro: idle=2.4W, max=9.6W -> at 50% CPU: 2.4 + 0.5*(9.6-2.4) = 6.0W
    # Over 10 hours: E_IT = 6.0 * 10 / 1000 = 0.06 kWh
    # Total facility energy = 0.06 * 1.15 = 0.069 kWh
    # Water (The Green Grid WUE = E_IT * WUE) = 0.06 * 0.15 = 0.009 L
    bd = compute_water_footprint(
        cpu_utilization_pct=50.0,
        window_hours=10.0,
        instance_type="t3.micro",
        pue_factor=AWS_DEFAULT_PUE,
        wue_liters_per_kwh=AWS_DIRECT_WUE_LITERS_PER_KWH,
    )
    assert bd.exact_profile_match is True
    assert bd.estimated_it_power_watts == pytest.approx(6.0, abs=1e-6)
    assert bd.estimated_it_energy_kwh == pytest.approx(0.06, abs=1e-6)
    assert bd.estimated_total_facility_energy_kwh == pytest.approx(0.069, abs=1e-6)
    assert bd.estimated_water_liters == pytest.approx(0.009, abs=1e-6)
    assert bd.uncertainty_low_liters < bd.estimated_water_liters < bd.uncertainty_high_liters


def test_water_footprint_missing_cpu_raises_insufficient_data() -> None:
    with pytest.raises(InsufficientDataError):
        compute_water_footprint(cpu_utilization_pct=None, window_hours=1.0, instance_type="t3.micro")


def test_water_footprint_edge_cases_and_fallback_profile() -> None:
    bd_zero = compute_water_footprint(
        cpu_utilization_pct=0.0,
        window_hours=1.0,
        instance_type="unknown.custom",
    )
    assert bd_zero.exact_profile_match is False
    assert bd_zero.estimated_it_power_watts == pytest.approx(3.4, abs=1e-6)
    assert any("fallback profile" in a for a in bd_zero.assumptions)

    with pytest.raises(ValueError):
        compute_water_footprint(cpu_utilization_pct=120.0, window_hours=1.0)
    with pytest.raises(ValueError):
        compute_water_footprint(cpu_utilization_pct=20.0, window_hours=0.0)
    with pytest.raises(ValueError):
        compute_water_footprint(cpu_utilization_pct=20.0, window_hours=1.0, pue_factor=0.9)


def test_workload_bands_low_moderate_high_and_empty() -> None:
    assert classify_workload(None) == "insufficient_data"
    assert classify_workload(2.1) == "idle"
    assert classify_workload(14.0) == "underutilized"
    assert classify_workload(45.0) == "moderate"
    assert classify_workload(82.0) == "high"

    # Idle/low workload -> schedule + downsize + graviton advisory options, all advisory_only=True
    low_res = analyze_optimization(
        instance_id="i-0123456789abcdef0",
        instance_type="t3.medium",
        cpu_samples_pct=[2.0, 3.0, 2.5],
    )
    assert low_res.workload_band == "idle"
    assert all(r.advisory_only is True for r in low_res.recommendations)
    categories = {r.category for r in low_res.recommendations}
    assert {"schedule_idle_stop", "rightsize_down", "graviton_migration"} <= categories
    assert all(r.estimated_daily_water_saved_liters >= 0.0 for r in low_res.recommendations)

    # Moderate workload on x86 -> graviton migration suggestion, no downsize
    mod_res = analyze_optimization(
        instance_id="i-0123456789abcdef0",
        instance_type="t3.medium",
        cpu_samples_pct=[35.0, 42.0, 38.0],
    )
    assert mod_res.workload_band == "moderate"
    assert {r.category for r in mod_res.recommendations} == {"graviton_migration"}

    # High workload -> warns against downsizing
    high_res = analyze_optimization(
        instance_id="i-0123456789abcdef0",
        instance_type="t3.medium",
        cpu_samples_pct=[78.0, 85.0, 81.0],
    )
    assert high_res.workload_band == "high"
    assert any(r.category == "workload_efficiency" for r in high_res.recommendations)
    assert not any(r.category == "rightsize_down" for r in high_res.recommendations)

    # Empty samples -> insufficient_data, no recommendations
    empty_res = analyze_optimization(
        instance_id="i-0123456789abcdef0",
        instance_type="t3.medium",
        cpu_samples_pct=[],
    )
    assert empty_res.workload_band == "insufficient_data"
    assert empty_res.recommendations == []


def test_what_if_simulation_compares_scenarios() -> None:
    baseline = WhatIfScenarioInput(
        label="Baseline t3.medium 24h",
        instance_type="t3.medium",
        cpu_utilization_pct=15.0,
        runtime_hours=24.0,
    )
    scenarios = [
        WhatIfScenarioInput(
            label="Graviton t4g.medium 24h",
            instance_type="t4g.medium",
            cpu_utilization_pct=15.0,
            runtime_hours=24.0,
        ),
        WhatIfScenarioInput(
            label="Scheduled 12h/day",
            instance_type="t3.medium",
            cpu_utilization_pct=15.0,
            runtime_hours=12.0,
        ),
    ]
    base_res, outcomes = run_what_if_simulation(baseline=baseline, scenarios=scenarios)
    assert len(outcomes) == 2
    assert outcomes[0].estimated_water_liters < base_res.estimated_water_liters
    assert outcomes[0].water_reduction_pct > 0.0
    assert outcomes[1].water_reduction_pct == pytest.approx(50.0, abs=0.1)


def test_footprint_integrated_in_development_mode_and_insufficient_data_handling() -> None:
    dev_settings = Settings(
        _env_file=None,
        app_env="development",
        aws_region="us-east-1",
        ec2_instance_id="i-0123456789abcdef0",
    )
    ts = datetime(2026, 11, 28, 12, 0, tzinfo=timezone.utc)
    cw_ok = CloudWatchEc2Client(
        dev_settings,
        ec2_client=StubEc2Client(),
        cloudwatch_client=StubCloudWatchClient(
            results=[{"Id": "cpu_util", "Timestamps": [ts], "Values": [25.0]}]
        ),
    )

    app = create_app(dev_settings)
    app.dependency_overrides[get_cloudwatch_client] = lambda: cw_ok
    client = TestClient(app)

    status_resp = client.get("/api/v1/footprint/status")
    assert status_resp.status_code == 200
    assert status_resp.json()["integrated"] is True

    est_resp = client.post("/api/v1/footprint/estimate", json={"window_hours": 4.0})
    assert est_resp.status_code == 200
    body = est_resp.json()
    assert body["data_classification"] == "calculated_estimate"
    assert body["is_live_aws_data"] is False
    assert body["estimated_water_liters"] > 0.0

    # When CloudWatch has no CPU datapoints -> 422 insufficient_data (never fabricates CPU)
    cw_empty = CloudWatchEc2Client(
        dev_settings,
        ec2_client=StubEc2Client(),
        cloudwatch_client=StubCloudWatchClient(results=[]),
    )
    app.dependency_overrides[get_cloudwatch_client] = lambda: cw_empty
    err_resp = client.post("/api/v1/footprint/estimate", json={"window_hours": 4.0})
    assert err_resp.status_code == 422
    assert err_resp.json()["error"] == "insufficient_data"


def test_period_footprint_what_if_and_aquamind_brief_endpoints() -> None:
    dev_settings = Settings(
        _env_file=None,
        app_env="development",
        aws_region="us-east-1",
        ec2_instance_id="i-0123456789abcdef0",
        bedrock_region="us-east-1",
        bedrock_kb_id="KBTEST1234",
        bedrock_model_id="anthropic.claude-3-haiku-20240307-v1:0",
    )
    now = datetime.now(timezone.utc)
    ts1 = now - timedelta(minutes=10)
    ts2 = now - timedelta(minutes=5)
    cw = CloudWatchEc2Client(
        dev_settings,
        ec2_client=StubEc2Client(),
        cloudwatch_client=StubCloudWatchClient(
            results=[
                {"Id": "cpu_util", "Timestamps": [ts1, ts2], "Values": [4.0, 4.5]},
                {"Id": "net_in", "Timestamps": [ts1, ts2], "Values": [500.0, 600.0]},
            ]
        ),
    )
    bedrock_client = BedrockKnowledgeBaseClient(
        dev_settings,
        agent_runtime_client=StubAgentRuntime(),
        bedrock_runtime_client=StubBedrockRuntime(),
    )
    aquamind_svc = AquaMindService(dev_settings, bedrock_client=bedrock_client, cloudwatch_client=cw)

    app = create_app(dev_settings)
    app.dependency_overrides[get_cloudwatch_client] = lambda: cw
    app.dependency_overrides[get_aquamind_service] = lambda: aquamind_svc
    client = TestClient(app)

    # Profiles catalog
    prof_resp = client.get("/api/v1/analytics/profiles")
    assert prof_resp.status_code == 200
    assert any(p["instance_type"] == "t3.micro" for p in prof_resp.json()["profiles"])

    # Period breakdown
    period_resp = client.post("/api/v1/analytics/footprint/period", json={})
    assert period_resp.status_code == 200
    p_body = period_resp.json()
    assert p_body["datapoints_used"] == 2
    assert len(p_body["buckets"]) == 2
    assert p_body["total_estimated_water_liters"] > 0.0

    # Recommendations
    rec_resp = client.post("/api/v1/analytics/recommendations", json={"use_live_metrics": True})
    assert rec_resp.status_code == 200
    assert rec_resp.json()["workload_band"] == "idle"

    # What-if API
    whatif_resp = client.post(
        "/api/v1/analytics/what-if",
        json={
            "baseline": {
                "label": "Current",
                "instance_type": "t3.micro",
                "cpu_utilization_pct": 10.0,
                "runtime_hours": 24,
            },
            "scenarios": [
                {
                    "label": "Graviton",
                    "instance_type": "t4g.micro",
                    "cpu_utilization_pct": 10.0,
                    "runtime_hours": 24,
                }
            ],
        },
    )
    assert whatif_resp.status_code == 200
    assert whatif_resp.json()["data_classification"] == "simulated_scenario"
    assert whatif_resp.json()["scenarios"][0]["water_reduction_pct"] > 0.0

    # AquaMind brief (uses Person 1's AquaMindService)
    brief_resp = client.post("/api/v1/analytics/aquamind-brief", json={"use_live_metrics": True})
    assert brief_resp.status_code == 200
    b_body = brief_resp.json()
    assert b_body["aquamind_status"] == "answered"
    assert len(b_body["aquamind_citations"]) == 1
    assert "WUE" in b_body["aquamind_answer"]


def test_calculator_protocol_conformance() -> None:
    calc = AquaComputeWaterFootprintCalculator()
    inputs = FootprintInputsSummary(
        instance_id="i-0123456789abcdef0",
        region="us-east-1",
        instance_type="t3.small",
        cpu_utilization_pct=30.0,
        window_hours=2.0,
        metrics_source="caller_supplied",
    )
    resp = calc.estimate(inputs)
    assert resp.methodology_name == "linear-cpu-power-pue-greengrid-wue-v1"
    assert resp.estimated_water_liters > 0


class _NamedEc2Client:
    def describe_instances(self, **kwargs: object) -> dict[str, object]:
        return {
            "Reservations": [
                {
                    "Instances": [
                        {
                            "InstanceId": "i-0123456789abcdef0",
                            "InstanceType": "t3.micro",
                            "State": {"Name": "running"},
                            "Placement": {"AvailabilityZone": "us-east-1a"},
                            "PlatformDetails": "Linux/UNIX",
                            "Tags": [{"Key": "Name", "Value": "WebApp-Prod"}],
                        }
                    ]
                }
            ]
        }


def test_list_instances_and_resource_overview_with_and_without_data() -> None:
    dev_settings = Settings(
        _env_file=None,
        app_env="development",
        aws_region="us-east-1",
        ec2_instance_id="i-0123456789abcdef0",
    )
    now = datetime.now(timezone.utc)
    ts1 = now - timedelta(hours=1)
    cw_with_data = CloudWatchEc2Client(
        dev_settings,
        ec2_client=_NamedEc2Client(),
        cloudwatch_client=StubCloudWatchClient(
            results=[{"Id": "cpu_util", "Timestamps": [ts1], "Values": [3.5]}]
        ),
    )

    app = create_app(dev_settings)
    app.dependency_overrides[get_cloudwatch_client] = lambda: cw_with_data
    client = TestClient(app)

    list_resp = client.get("/api/v1/metrics/instances")
    assert list_resp.status_code == 200
    assert list_resp.json()["instances"][0]["instance_name"] == "WebApp-Prod"

    ov_resp = client.post("/api/v1/analytics/resource-overview", json={"window_hours": 24})
    assert ov_resp.status_code == 200
    ov_body = ov_resp.json()
    assert ov_body["resource_name"] == "WebApp-Prod"
    assert ov_body["aggregation_period_seconds"] == 3600
    assert ov_body["cloudwatch_delay_seconds"] == 3600
    assert ov_body["estimate_status"] == "estimated"
    assert ov_body["usage_status"] == "idle"
    assert ov_body["estimated_water_liters"] > 0.0
    assert len(ov_body["trend_buckets"]) == 1

    # Missing CPU datapoints -> graceful "insufficient_data" overview without fabricating liters
    cw_no_data = CloudWatchEc2Client(
        dev_settings,
        ec2_client=_NamedEc2Client(),
        cloudwatch_client=StubCloudWatchClient(results=[]),
    )
    app.dependency_overrides[get_cloudwatch_client] = lambda: cw_no_data
    empty_ov = client.post("/api/v1/analytics/resource-overview", json={"window_hours": 24})
    assert empty_ov.status_code == 200
    empty_body = empty_ov.json()
    assert empty_body["estimate_status"] == "insufficient_data"
    assert empty_body["estimated_water_liters"] is None
    assert "Not enough data to estimate" in empty_body["plain_english_why"]


class _MultiEc2Client:
    def describe_instances(self, **kwargs: object) -> dict[str, object]:
        instances = [
            {
                "InstanceId": "i-0123456789abcdef0",
                "InstanceType": "t3.micro",
                "State": {"Name": "running"},
                "Placement": {"AvailabilityZone": "us-east-1a"},
                "PlatformDetails": "Linux/UNIX",
                "Tags": [{"Key": "Name", "Value": "WebApp-Prod"}],
            },
            {
                "InstanceId": "i-0fedcba9876543210",
                "InstanceType": "t3.small",
                "State": {"Name": "stopped"},
                "Placement": {"AvailabilityZone": "us-east-1b"},
                "PlatformDetails": "Linux/UNIX",
                "Tags": [{"Key": "Name", "Value": "Batch-Stopped"}],
            },
        ]
        requested = kwargs.get("InstanceIds")
        if isinstance(requested, list):
            instances = [i for i in instances if i["InstanceId"] in requested]
        return {"Reservations": [{"Instances": instances}]}


class _MultiMetricCloudWatchClient:
    def __init__(self, ts: datetime) -> None:
        self._ts = ts

    def get_metric_data(self, **kwargs: object) -> dict[str, object]:
        queries = kwargs.get("MetricDataQueries") or []
        instance_id = ""
        for q in queries:  # type: ignore[union-attr]
            dims = q.get("MetricStat", {}).get("Metric", {}).get("Dimensions", [])
            if dims:
                instance_id = dims[0].get("Value", "")
                break
        if instance_id == "i-0123456789abcdef0":
            return {
                "MetricDataResults": [
                    {"Id": "cpu_util", "Timestamps": [self._ts], "Values": [12.0]}
                ]
            }
        return {"MetricDataResults": []}


def test_resources_summary_compares_fleet_and_handles_missing_data() -> None:
    dev_settings = Settings(
        _env_file=None,
        app_env="development",
        aws_region="us-east-1",
        ec2_instance_id="i-0123456789abcdef0",
    )
    ts = datetime.now(timezone.utc) - timedelta(hours=1)
    cw_multi = CloudWatchEc2Client(
        dev_settings,
        ec2_client=_MultiEc2Client(),
        cloudwatch_client=_MultiMetricCloudWatchClient(ts),
    )

    app = create_app(dev_settings)
    app.dependency_overrides[get_cloudwatch_client] = lambda: cw_multi
    client = TestClient(app)

    resp = client.post("/api/v1/analytics/resources-summary", json={"window_hours": 24})
    assert resp.status_code == 200
    body = resp.json()
    assert body["data_classification"] == "resources_summary"
    assert body["resource_count"] == 2
    assert body["estimated_resource_count"] == 1
    assert body["total_estimated_water_liters"] > 0.0

    rows = {r["resource_id"]: r for r in body["resources"]}
    assert rows["i-0123456789abcdef0"]["estimate_status"] == "estimated"
    assert (
        rows["i-0123456789abcdef0"]["estimated_water_liters"]
        == body["total_estimated_water_liters"]
    )
    assert rows["i-0fedcba9876543210"]["estimate_status"] == "insufficient_data"
    assert rows["i-0fedcba9876543210"]["estimated_water_liters"] is None
