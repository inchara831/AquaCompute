"""Pydantic schemas for Person 2 analytics: time-period estimates, optimization, what-if, and AquaMind briefs."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class Ec2PowerProfileSchema(BaseModel):
    instance_type: str
    vcpus: int
    memory_gib: float
    idle_watts: float
    max_watts: float
    architecture: str


class AnalyticsCatalogResponse(BaseModel):
    default_pue: float
    default_aws_wue_liters_per_kwh: float
    industry_avg_wue_liters_per_kwh: float
    methodology_reference: str
    profiles: list[Ec2PowerProfileSchema]


class PeriodFootprintRequest(BaseModel):
    instance_id: str | None = None
    start_time: datetime | None = None
    end_time: datetime | None = None
    period_seconds: int | None = Field(default=None, ge=60, le=3600)
    pue_factor: float = Field(default=1.15, ge=1.0, le=3.0)
    wue_liters_per_kwh: float = Field(default=0.15, gt=0.0, le=10.0)


class PeriodBucketEstimate(BaseModel):
    timestamp: datetime
    cpu_utilization_pct: float
    period_hours: float
    estimated_it_energy_kwh: float
    estimated_total_energy_kwh: float
    estimated_water_liters: float


class PeriodFootprintResponse(BaseModel):
    data_classification: Literal["calculated_estimate"] = "calculated_estimate"
    is_live_aws_data: bool = False
    is_calculated_estimate: bool = True
    metrics_source: Literal["live_aws_cloudwatch"] = "live_aws_cloudwatch"
    instance_id: str
    region: str
    instance_type: str | None = None
    start_time: datetime
    end_time: datetime
    period_seconds: int
    datapoints_used: int
    average_cpu_pct: float
    total_it_energy_kwh: float
    total_facility_energy_kwh: float
    total_estimated_water_liters: float
    uncertainty_low_liters: float
    uncertainty_high_liters: float
    industry_avg_water_liters: float
    pue_factor: float
    wue_liters_per_kwh: float
    methodology_reference: str
    buckets: list[PeriodBucketEstimate] = Field(default_factory=list)
    calculated_at: datetime


class OptimizationEvaluateRequest(BaseModel):
    instance_id: str | None = None
    use_live_metrics: bool = True
    lookback_hours: int = Field(default=6, ge=1, le=168)
    # Optional explicit inputs for synthetic/test evaluation
    simulated_instance_type: str | None = None
    simulated_cpu_samples_pct: list[float] | None = None


class RecommendationItem(BaseModel):
    recommendation_id: str
    category: str
    title: str
    advisory_only: bool = True
    rationale: str
    supporting_evidence: dict[str, Any]
    suggested_target_instance_type: str | None = None
    estimated_daily_water_saved_liters: float
    estimated_water_reduction_pct: float
    assumptions: list[str]


class OptimizationEvaluateResponse(BaseModel):
    data_classification: Literal["advisory_analysis"] = "advisory_analysis"
    inputs_classification: Literal["live_aws_cloudwatch", "simulated_test_input"]
    instance_id: str
    instance_type: str | None = None
    workload_band: Literal["idle", "underutilized", "moderate", "high", "insufficient_data"]
    average_cpu_pct: float | None = None
    peak_cpu_pct: float | None = None
    datapoints_analyzed: int
    baseline_daily_water_liters: float | None = None
    advisory_notice: str
    recommendations: list[RecommendationItem]
    evaluated_at: datetime


class WhatIfScenarioSpec(BaseModel):
    label: str = Field(..., min_length=1, max_length=120)
    instance_type: str | None = None
    cpu_utilization_pct: float = Field(..., ge=0.0, le=100.0)
    runtime_hours: float = Field(..., gt=0.0, le=8760.0)
    pue_factor: float = Field(default=1.15, ge=1.0, le=3.0)
    wue_liters_per_kwh: float = Field(default=0.15, gt=0.0, le=10.0)


class WhatIfRequest(BaseModel):
    baseline: WhatIfScenarioSpec
    scenarios: list[WhatIfScenarioSpec] = Field(..., min_length=1, max_length=10)


class WhatIfScenarioResult(BaseModel):
    label: str
    instance_type: str
    cpu_utilization_pct: float
    runtime_hours: float
    pue_factor: float
    wue_liters_per_kwh: float
    estimated_it_energy_kwh: float
    estimated_total_energy_kwh: float
    estimated_water_liters: float
    uncertainty_low_liters: float
    uncertainty_high_liters: float
    water_delta_liters: float
    water_reduction_pct: float
    energy_delta_kwh: float
    assumptions: list[str]


class WhatIfResponse(BaseModel):
    data_classification: Literal["simulated_scenario"] = "simulated_scenario"
    is_live_aws_data: bool = False
    is_simulated_scenario: bool = True
    baseline: WhatIfScenarioResult
    scenarios: list[WhatIfScenarioResult]
    simulated_at: datetime


class AquaMindBriefRequest(BaseModel):
    instance_id: str | None = None
    use_live_metrics: bool = True
    simulated_instance_type: str | None = None
    simulated_cpu_samples_pct: list[float] | None = None
    window_hours: float = Field(default=24.0, gt=0.0, le=720.0)
    ask_aquamind: bool = True
    custom_question: str | None = Field(default=None, max_length=1000)


class AquaMindBriefResponse(BaseModel):
    data_classification: Literal["analytics_with_optional_rag"] = "analytics_with_optional_rag"
    inputs_classification: Literal["live_aws_cloudwatch", "simulated_test_input"]
    summary_prompt_sent: str
    footprint_estimate: dict[str, Any] | None = None
    optimization_analysis: OptimizationEvaluateResponse
    aquamind_status: Literal["answered", "not_configured", "skipped", "error"]
    aquamind_answer: str | None = None
    aquamind_citations: list[dict[str, Any]] = Field(default_factory=list)
    aquamind_message: str | None = None
    generated_at: datetime


class ResourceOverviewRequest(BaseModel):
    instance_id: str | None = None
    window_hours: int = Field(default=24, ge=1, le=168)
    period_seconds: int | None = Field(default=None, ge=60, le=3600)


class ResourceOverviewResponse(BaseModel):
    """Beginner-friendly summary answering the 5 core dashboard questions for one resource."""

    data_classification: Literal["resource_overview"] = "resource_overview"
    resource_id: str
    resource_name: str | None = None
    resource_type: str | None = None
    region: str
    state: str | None = None
    window_hours: int
    period_label: str
    last_updated_at: datetime
    aggregation_period_seconds: int
    cloudwatch_delay_seconds: int = Field(deprecated=True)
    usage_status: Literal["busy", "moderate", "lightly_used", "idle", "insufficient_data"]
    usage_label: str
    average_cpu_pct: float | None = None
    estimate_status: Literal["estimated", "insufficient_data"]
    estimated_water_liters: float | None = None
    uncertainty_low_liters: float | None = None
    uncertainty_high_liters: float | None = None
    estimated_energy_kwh: float | None = None
    wue_liters_per_kwh: float
    pue_factor: float
    plain_english_why: str
    plain_english_method: str
    top_action_title: str
    top_action_summary: str
    recommendations: list[RecommendationItem] = Field(default_factory=list)
    trend_buckets: list[PeriodBucketEstimate] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)


class ResourcesSummaryRequest(BaseModel):
    window_hours: int = Field(default=24, ge=1, le=168)
    period_seconds: int | None = Field(default=None, ge=60, le=3600)
    instance_ids: list[str] | None = Field(default=None, max_length=20)


class ResourceSummaryRow(BaseModel):
    resource_id: str
    resource_name: str | None = None
    resource_type: str | None = None
    region: str
    state: str | None = None
    usage_status: Literal["busy", "moderate", "lightly_used", "idle", "insufficient_data"]
    usage_label: str
    average_cpu_pct: float | None = None
    estimate_status: Literal["estimated", "insufficient_data"]
    estimated_water_liters: float | None = None
    uncertainty_low_liters: float | None = None
    uncertainty_high_liters: float | None = None
    estimated_energy_kwh: float | None = None
    top_action_title: str


class ResourcesSummaryResponse(BaseModel):
    """Account/region-wide resource comparison and total estimated water footprint."""

    data_classification: Literal["resources_summary"] = "resources_summary"
    region: str
    window_hours: int
    period_label: str
    last_updated_at: datetime
    resource_count: int
    estimated_resource_count: int
    total_estimated_water_liters: float | None = None
    total_uncertainty_low_liters: float | None = None
    total_uncertainty_high_liters: float | None = None
    total_estimated_energy_kwh: float | None = None
    resources: list[ResourceSummaryRow] = Field(default_factory=list)
    notes: list[str] = Field(default_factory=list)
