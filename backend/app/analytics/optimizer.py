"""Module B: Advisory EC2 Optimization & Underutilization Analyzer.

All recommendations are strictly advisory. AquaCompute NEVER starts, stops,
resizes, or modifies any AWS resources automatically.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from app.analytics.instance_profiles import (
    AWS_DEFAULT_PUE,
    AWS_DIRECT_WUE_LITERS_PER_KWH,
    EC2_POWER_PROFILES,
)
from app.analytics.water_footprint import compute_water_footprint

WorkloadBand = Literal["idle", "underutilized", "moderate", "high", "insufficient_data"]

_RIGHTSIZE_SUGGESTIONS: dict[str, str] = {
    "t3.xlarge": "t3.large",
    "t3.large": "t3.medium",
    "t3.medium": "t3.small",
    "t3.small": "t3.micro",
    "m5.xlarge": "m5.large",
    "m5.large": "t3.medium",
    "r5.large": "t3.medium",
    "c5.large": "t3.medium",
}

_GRAVITON_SUGGESTIONS: dict[str, str] = {
    "t3.micro": "t4g.micro",
    "t3.small": "t4g.small",
    "t3.medium": "t4g.medium",
    "m5.large": "m6g.large",
    "c5.large": "c6g.large",
}


@dataclass(frozen=True)
class OptimizationRecommendation:
    recommendation_id: str
    category: str
    title: str
    advisory_only: bool
    rationale: str
    supporting_evidence: dict[str, object]
    suggested_target_instance_type: str | None
    estimated_daily_water_saved_liters: float
    estimated_water_reduction_pct: float
    assumptions: list[str]


@dataclass(frozen=True)
class OptimizationAnalysisResult:
    instance_id: str
    instance_type: str | None
    workload_band: WorkloadBand
    average_cpu_pct: float | None
    peak_cpu_pct: float | None
    datapoints_analyzed: int
    baseline_daily_water_liters: float | None
    advisory_notice: str
    recommendations: list[OptimizationRecommendation]


def classify_workload(avg_cpu_pct: float | None) -> WorkloadBand:
    """Classify EC2 CPU utilization into documented utilization bands."""
    if avg_cpu_pct is None:
        return "insufficient_data"
    if avg_cpu_pct < 5.0:
        return "idle"
    if avg_cpu_pct < 20.0:
        return "underutilized"
    if avg_cpu_pct < 70.0:
        return "moderate"
    return "high"


def analyze_optimization(
    *,
    instance_id: str,
    instance_type: str | None,
    cpu_samples_pct: list[float],
    network_total_bytes: float | None = None,
    pue_factor: float = AWS_DEFAULT_PUE,
    wue_liters_per_kwh: float = AWS_DIRECT_WUE_LITERS_PER_KWH,
) -> OptimizationAnalysisResult:
    """Inspect collected EC2 metrics and return strictly advisory optimization options."""
    advisory_notice = (
        "Advisory only: AquaCompute never stops, resizes, or modifies AWS resources automatically. "
        "Validate workload latency, memory, and SLA requirements before applying any change."
    )

    if not cpu_samples_pct:
        return OptimizationAnalysisResult(
            instance_id=instance_id,
            instance_type=instance_type,
            workload_band="insufficient_data",
            average_cpu_pct=None,
            peak_cpu_pct=None,
            datapoints_analyzed=0,
            baseline_daily_water_liters=None,
            advisory_notice=advisory_notice,
            recommendations=[],
        )

    avg_cpu = sum(cpu_samples_pct) / len(cpu_samples_pct)
    peak_cpu = max(cpu_samples_pct)
    band = classify_workload(avg_cpu)

    baseline_24h = compute_water_footprint(
        cpu_utilization_pct=avg_cpu,
        window_hours=24.0,
        instance_type=instance_type,
        pue_factor=pue_factor,
        wue_liters_per_kwh=wue_liters_per_kwh,
    )

    recommendations: list[OptimizationRecommendation] = []
    evidence: dict[str, object] = {
        "average_cpu_pct": round(avg_cpu, 2),
        "peak_cpu_pct": round(peak_cpu, 2),
        "datapoints_analyzed": len(cpu_samples_pct),
        "instance_type": instance_type or "unknown",
    }
    if network_total_bytes is not None:
        evidence["network_total_bytes"] = round(network_total_bytes, 2)

    # 1. Idle / non-production runtime review
    if band == "idle":
        scheduled_12h = compute_water_footprint(
            cpu_utilization_pct=avg_cpu,
            window_hours=12.0,
            instance_type=instance_type,
            pue_factor=pue_factor,
            wue_liters_per_kwh=wue_liters_per_kwh,
        )
        saved_l = max(0.0, baseline_24h.estimated_water_liters - scheduled_12h.estimated_water_liters)
        pct = (saved_l / baseline_24h.estimated_water_liters * 100.0) if baseline_24h.estimated_water_liters > 0 else 0.0
        recommendations.append(
            OptimizationRecommendation(
                recommendation_id="adv-idle-schedule",
                category="schedule_idle_stop",
                title="Review idle instance runtime & consider off-hours scheduling",
                advisory_only=True,
                rationale=(
                    f"Observed average CPU is {avg_cpu:.2f}% (peak {peak_cpu:.2f}%), which is below the 5% idle threshold. "
                    "If this is a dev/test or batch environment, stopping it outside active hours avoids idle server power draw."
                ),
                supporting_evidence=evidence,
                suggested_target_instance_type=None,
                estimated_daily_water_saved_liters=round(saved_l, 6),
                estimated_water_reduction_pct=round(pct, 2),
                assumptions=[
                    "Compares 24h/day continuous runtime against 12h/day scheduled runtime at the same observed CPU.",
                    "Does not account for EBS volume storage overhead or business availability SLAs.",
                ],
            )
        )

    # 2. Downsize instance type when idle or underutilized and peak CPU has headroom
    normalized_type = (instance_type or "").strip().lower()
    if band in {"idle", "underutilized"} and peak_cpu < 60.0 and normalized_type in _RIGHTSIZE_SUGGESTIONS:
        smaller = _RIGHTSIZE_SUGGESTIONS[normalized_type]
        # Conservatively estimate CPU scales up slightly on a smaller instance unless already same vCPU count
        current_vcpus = EC2_POWER_PROFILES[normalized_type].vcpus if normalized_type in EC2_POWER_PROFILES else 2
        target_vcpus = EC2_POWER_PROFILES[smaller].vcpus
        scale_factor = current_vcpus / target_vcpus if target_vcpus > 0 else 1.0
        projected_cpu = min(95.0, avg_cpu * scale_factor)
        downsized = compute_water_footprint(
            cpu_utilization_pct=projected_cpu,
            window_hours=24.0,
            instance_type=smaller,
            pue_factor=pue_factor,
            wue_liters_per_kwh=wue_liters_per_kwh,
        )
        saved_l = max(0.0, baseline_24h.estimated_water_liters - downsized.estimated_water_liters)
        pct = (saved_l / baseline_24h.estimated_water_liters * 100.0) if baseline_24h.estimated_water_liters > 0 else 0.0
        if saved_l > 0:
            recommendations.append(
                OptimizationRecommendation(
                    recommendation_id="adv-rightsize-down",
                    category="rightsize_down",
                    title=f"Evaluate downsizing from {instance_type} to {smaller}",
                    advisory_only=True,
                    rationale=(
                        f"Average CPU ({avg_cpu:.2f}%) and peak CPU ({peak_cpu:.2f}%) indicate spare capacity. "
                        f"Reviewing memory usage and downsizing to {smaller} reduces baseline idle power draw."
                    ),
                    supporting_evidence=evidence,
                    suggested_target_instance_type=smaller,
                    estimated_daily_water_saved_liters=round(saved_l, 6),
                    estimated_water_reduction_pct=round(pct, 2),
                    assumptions=[
                        f"Projected CPU on {smaller} estimated as {projected_cpu:.2f}% (scaled by vCPU ratio).",
                        "Verify RAM requirements via CloudWatch Agent or OS metrics before resizing.",
                    ],
                )
            )

    # 3. Graviton migration advisory for x86 instances
    if normalized_type in _GRAVITON_SUGGESTIONS:
        graviton = _GRAVITON_SUGGESTIONS[normalized_type]
        grav_est = compute_water_footprint(
            cpu_utilization_pct=avg_cpu,
            window_hours=24.0,
            instance_type=graviton,
            pue_factor=pue_factor,
            wue_liters_per_kwh=wue_liters_per_kwh,
        )
        saved_l = max(0.0, baseline_24h.estimated_water_liters - grav_est.estimated_water_liters)
        pct = (saved_l / baseline_24h.estimated_water_liters * 100.0) if baseline_24h.estimated_water_liters > 0 else 0.0
        recommendations.append(
            OptimizationRecommendation(
                recommendation_id="adv-graviton-arm64",
                category="graviton_migration",
                title=f"Consider AWS Graviton ({graviton}) migration review",
                advisory_only=True,
                rationale=(
                    f"ARM64 Graviton instances ({graviton}) draw lower estimated power per vCPU than x86 ({instance_type}) "
                    "at equivalent utilization."
                ),
                supporting_evidence=evidence,
                suggested_target_instance_type=graviton,
                estimated_daily_water_saved_liters=round(saved_l, 6),
                estimated_water_reduction_pct=round(pct, 2),
                assumptions=[
                    "Assumes workload supports arm64 containers/packages and achieves comparable CPU utilization.",
                ],
            )
        )

    # 4. High utilization advisory (do NOT downsize)
    if band == "high":
        recommendations.append(
            OptimizationRecommendation(
                recommendation_id="adv-high-utilization",
                category="workload_efficiency",
                title="High CPU detected — avoid downsizing; review workload profiling & auto-scaling",
                advisory_only=True,
                rationale=(
                    f"Observed average CPU is {avg_cpu:.2f}% (peak {peak_cpu:.2f}%). "
                    "Do not shrink this instance; instead inspect hot loops, caching, or horizontal scaling."
                ),
                supporting_evidence=evidence,
                suggested_target_instance_type=None,
                estimated_daily_water_saved_liters=0.0,
                estimated_water_reduction_pct=0.0,
                assumptions=[
                    "At >=70% average CPU, reliability and tail latency take precedence over instance downsizing.",
                ],
            )
        )

    return OptimizationAnalysisResult(
        instance_id=instance_id,
        instance_type=instance_type,
        workload_band=band,
        average_cpu_pct=round(avg_cpu, 2),
        peak_cpu_pct=round(peak_cpu, 2),
        datapoints_analyzed=len(cpu_samples_pct),
        baseline_daily_water_liters=baseline_24h.estimated_water_liters,
        advisory_notice=advisory_notice,
        recommendations=recommendations,
    )
