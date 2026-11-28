"""Person 2 analytics API routes: time-period footprint, recommendations, what-if, and AquaMind brief."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException

from app.analytics.instance_profiles import (
    AWS_DEFAULT_PUE,
    AWS_DIRECT_WUE_LITERS_PER_KWH,
    EC2_POWER_PROFILES,
    INDUSTRY_AVG_WUE_LITERS_PER_KWH,
    METHODOLOGY_REFERENCE,
)
from app.analytics.optimizer import analyze_optimization
from app.analytics.water_footprint import compute_water_footprint
from app.analytics.what_if import WhatIfScenarioInput, run_what_if_simulation
from app.api.deps import get_aquamind_service, get_cloudwatch_client
from app.aws.cloudwatch import CloudWatchEc2Client
from app.core.config import Settings, get_settings
from app.core.exceptions import AquaComputeError, InsufficientDataError
from app.models.analytics import (
    AnalyticsCatalogResponse,
    AquaMindBriefRequest,
    AquaMindBriefResponse,
    Ec2PowerProfileSchema,
    OptimizationEvaluateRequest,
    OptimizationEvaluateResponse,
    PeriodBucketEstimate,
    PeriodFootprintRequest,
    PeriodFootprintResponse,
    RecommendationItem,
    WhatIfRequest,
    WhatIfResponse,
    WhatIfScenarioResult,
)
from app.models.rag import AquaMindAskRequest
from app.services.aquamind import AquaMindService

router = APIRouter(prefix="/analytics", tags=["Person 2 Analytics & Optimization"])


@router.get("/profiles", response_model=AnalyticsCatalogResponse)
def get_analytics_catalog() -> AnalyticsCatalogResponse:
    """Return documented EC2 power profiles and PUE/WUE methodology constants."""
    return AnalyticsCatalogResponse(
        default_pue=AWS_DEFAULT_PUE,
        default_aws_wue_liters_per_kwh=AWS_DIRECT_WUE_LITERS_PER_KWH,
        industry_avg_wue_liters_per_kwh=INDUSTRY_AVG_WUE_LITERS_PER_KWH,
        methodology_reference=METHODOLOGY_REFERENCE,
        profiles=[
            Ec2PowerProfileSchema(
                instance_type=p.instance_type,
                vcpus=p.vcpus,
                memory_gib=p.memory_gib,
                idle_watts=p.idle_watts,
                max_watts=p.max_watts,
                architecture=p.architecture,
            )
            for p in EC2_POWER_PROFILES.values()
        ],
    )


@router.post("/footprint/period", response_model=PeriodFootprintResponse)
def estimate_footprint_over_period(
    payload: PeriodFootprintRequest,
    settings: Settings = Depends(get_settings),
    cw: CloudWatchEc2Client = Depends(get_cloudwatch_client),
) -> PeriodFootprintResponse:
    """Estimate energy and water footprint across live CloudWatch history buckets."""
    region, target_id = settings.validate_ec2_monitoring_target(payload.instance_id)
    metadata = cw.describe_instance(target_id, region)

    try:
        history = cw.get_historical_metrics(
            instance_id=target_id,
            start_time=payload.start_time,
            end_time=payload.end_time,
            period_seconds=payload.period_seconds,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    cpu_series = history.series.get("CPUUtilization")
    datapoints = cpu_series.datapoints if cpu_series else []
    if not datapoints:
        raise InsufficientDataError(
            "Insufficient data: CloudWatch returned zero CPUUtilization datapoints for the requested period.",
            details={"instance_id": target_id, "missing_inputs": ["CPUUtilization"]},
        )

    period_hours = history.period_seconds / 3600.0
    buckets: list[PeriodBucketEstimate] = []
    total_it_kwh = 0.0
    total_facility_kwh = 0.0
    total_water_l = 0.0
    total_industry_l = 0.0

    for sample in datapoints:
        b = compute_water_footprint(
            cpu_utilization_pct=sample.value,
            window_hours=period_hours,
            instance_type=metadata.instance_type,
            pue_factor=payload.pue_factor,
            wue_liters_per_kwh=payload.wue_liters_per_kwh,
        )
        total_it_kwh += b.estimated_it_energy_kwh
        total_facility_kwh += b.estimated_total_facility_energy_kwh
        total_water_l += b.estimated_water_liters
        total_industry_l += b.industry_avg_water_liters
        buckets.append(
            PeriodBucketEstimate(
                timestamp=sample.timestamp,
                cpu_utilization_pct=round(sample.value, 4),
                period_hours=round(period_hours, 4),
                estimated_it_energy_kwh=b.estimated_it_energy_kwh,
                estimated_total_energy_kwh=b.estimated_total_facility_energy_kwh,
                estimated_water_liters=b.estimated_water_liters,
            )
        )

    avg_cpu = sum(s.value for s in datapoints) / len(datapoints)
    return PeriodFootprintResponse(
        instance_id=target_id,
        region=region,
        instance_type=metadata.instance_type,
        start_time=history.start_time,
        end_time=history.end_time,
        period_seconds=history.period_seconds,
        datapoints_used=len(datapoints),
        average_cpu_pct=round(avg_cpu, 2),
        total_it_energy_kwh=round(total_it_kwh, 6),
        total_facility_energy_kwh=round(total_facility_kwh, 6),
        total_estimated_water_liters=round(total_water_l, 6),
        uncertainty_low_liters=round(total_water_l * 0.60, 6),
        uncertainty_high_liters=round(total_water_l * 1.40, 6),
        industry_avg_water_liters=round(total_industry_l, 6),
        pue_factor=payload.pue_factor,
        wue_liters_per_kwh=payload.wue_liters_per_kwh,
        methodology_reference=METHODOLOGY_REFERENCE,
        buckets=buckets,
        calculated_at=datetime.now(timezone.utc),
    )


def _run_optimization_from_request(
    payload: OptimizationEvaluateRequest,
    settings: Settings,
    cw: CloudWatchEc2Client,
) -> OptimizationEvaluateResponse:
    if payload.use_live_metrics:
        region, target_id = settings.validate_ec2_monitoring_target(payload.instance_id)
        metadata = cw.describe_instance(target_id, region)
        end_time = datetime.now(timezone.utc)
        start_time = end_time - timedelta(hours=payload.lookback_hours)
        history = cw.get_historical_metrics(
            instance_id=target_id,
            start_time=start_time,
            end_time=end_time,
        )
        cpu_samples = [
            s.value for s in (history.series.get("CPUUtilization").datapoints if history.series.get("CPUUtilization") else [])
        ]
        net_in = sum(
            s.value for s in (history.series.get("NetworkIn").datapoints if history.series.get("NetworkIn") else [])
        )
        net_out = sum(
            s.value for s in (history.series.get("NetworkOut").datapoints if history.series.get("NetworkOut") else [])
        )
        analysis = analyze_optimization(
            instance_id=target_id,
            instance_type=metadata.instance_type,
            cpu_samples_pct=cpu_samples,
            network_total_bytes=net_in + net_out,
        )
        inputs_cls = "live_aws_cloudwatch"
    else:
        if payload.simulated_cpu_samples_pct is None:
            raise HTTPException(
                status_code=422,
                detail="Provide simulated_cpu_samples_pct when use_live_metrics is false.",
            )
        for sample in payload.simulated_cpu_samples_pct:
            if not (0.0 <= sample <= 100.0):
                raise HTTPException(
                    status_code=422,
                    detail="All simulated_cpu_samples_pct values must be between 0 and 100.",
                )
        analysis = analyze_optimization(
            instance_id=payload.instance_id or "simulated-ec2-instance",
            instance_type=payload.simulated_instance_type,
            cpu_samples_pct=payload.simulated_cpu_samples_pct,
        )
        inputs_cls = "simulated_test_input"

    return OptimizationEvaluateResponse(
        inputs_classification=inputs_cls,
        instance_id=analysis.instance_id,
        instance_type=analysis.instance_type,
        workload_band=analysis.workload_band,
        average_cpu_pct=analysis.average_cpu_pct,
        peak_cpu_pct=analysis.peak_cpu_pct,
        datapoints_analyzed=analysis.datapoints_analyzed,
        baseline_daily_water_liters=analysis.baseline_daily_water_liters,
        advisory_notice=analysis.advisory_notice,
        recommendations=[
            RecommendationItem(
                recommendation_id=r.recommendation_id,
                category=r.category,
                title=r.title,
                advisory_only=r.advisory_only,
                rationale=r.rationale,
                supporting_evidence=r.supporting_evidence,
                suggested_target_instance_type=r.suggested_target_instance_type,
                estimated_daily_water_saved_liters=r.estimated_daily_water_saved_liters,
                estimated_water_reduction_pct=r.estimated_water_reduction_pct,
                assumptions=r.assumptions,
            )
            for r in analysis.recommendations
        ],
        evaluated_at=datetime.now(timezone.utc),
    )


@router.post("/recommendations", response_model=OptimizationEvaluateResponse)
def evaluate_recommendations(
    payload: OptimizationEvaluateRequest,
    settings: Settings = Depends(get_settings),
    cw: CloudWatchEc2Client = Depends(get_cloudwatch_client),
) -> OptimizationEvaluateResponse:
    """Analyze live CloudWatch or test workload series and emit advisory recommendations."""
    return _run_optimization_from_request(payload, settings, cw)


@router.post("/what-if", response_model=WhatIfResponse)
def simulate_what_if(payload: WhatIfRequest) -> WhatIfResponse:
    """Compare simulated EC2 instance types, CPU utilization, and runtime durations."""
    base_in = WhatIfScenarioInput(
        label=payload.baseline.label,
        instance_type=payload.baseline.instance_type,
        cpu_utilization_pct=payload.baseline.cpu_utilization_pct,
        runtime_hours=payload.baseline.runtime_hours,
        pue_factor=payload.baseline.pue_factor,
        wue_liters_per_kwh=payload.baseline.wue_liters_per_kwh,
    )
    cand_in = [
        WhatIfScenarioInput(
            label=s.label,
            instance_type=s.instance_type,
            cpu_utilization_pct=s.cpu_utilization_pct,
            runtime_hours=s.runtime_hours,
            pue_factor=s.pue_factor,
            wue_liters_per_kwh=s.wue_liters_per_kwh,
        )
        for s in payload.scenarios
    ]
    base_out, cand_outs = run_what_if_simulation(baseline=base_in, scenarios=cand_in)

    baseline_result = WhatIfScenarioResult(
        label=payload.baseline.label,
        instance_type=base_out.profile.instance_type,
        cpu_utilization_pct=payload.baseline.cpu_utilization_pct,
        runtime_hours=payload.baseline.runtime_hours,
        pue_factor=payload.baseline.pue_factor,
        wue_liters_per_kwh=payload.baseline.wue_liters_per_kwh,
        estimated_it_energy_kwh=base_out.estimated_it_energy_kwh,
        estimated_total_energy_kwh=base_out.estimated_total_facility_energy_kwh,
        estimated_water_liters=base_out.estimated_water_liters,
        uncertainty_low_liters=base_out.uncertainty_low_liters,
        uncertainty_high_liters=base_out.uncertainty_high_liters,
        water_delta_liters=0.0,
        water_reduction_pct=0.0,
        energy_delta_kwh=0.0,
        assumptions=base_out.assumptions,
    )

    return WhatIfResponse(
        baseline=baseline_result,
        scenarios=[
            WhatIfScenarioResult(
                label=o.label,
                instance_type=o.instance_type,
                cpu_utilization_pct=o.cpu_utilization_pct,
                runtime_hours=o.runtime_hours,
                pue_factor=o.pue_factor,
                wue_liters_per_kwh=o.wue_liters_per_kwh,
                estimated_it_energy_kwh=o.estimated_it_energy_kwh,
                estimated_total_energy_kwh=o.estimated_total_energy_kwh,
                estimated_water_liters=o.estimated_water_liters,
                uncertainty_low_liters=o.uncertainty_low_liters,
                uncertainty_high_liters=o.uncertainty_high_liters,
                water_delta_liters=o.water_delta_liters,
                water_reduction_pct=o.water_reduction_pct,
                energy_delta_kwh=o.energy_delta_kwh,
                assumptions=o.assumptions,
            )
            for o in cand_outs
        ],
        simulated_at=datetime.now(timezone.utc),
    )


@router.post("/aquamind-brief", response_model=AquaMindBriefResponse)
def generate_aquamind_brief(
    payload: AquaMindBriefRequest,
    settings: Settings = Depends(get_settings),
    cw: CloudWatchEc2Client = Depends(get_cloudwatch_client),
    aquamind: AquaMindService = Depends(get_aquamind_service),
) -> AquaMindBriefResponse:
    """Combine footprint & optimization findings and optionally query Person 1's AquaMind RAG."""
    opt_req = OptimizationEvaluateRequest(
        instance_id=payload.instance_id,
        use_live_metrics=payload.use_live_metrics,
        simulated_instance_type=payload.simulated_instance_type,
        simulated_cpu_samples_pct=payload.simulated_cpu_samples_pct,
    )
    opt_res = _run_optimization_from_request(opt_req, settings, cw)

    footprint_dict: dict[str, object] | None = None
    if opt_res.average_cpu_pct is not None:
        bd = compute_water_footprint(
            cpu_utilization_pct=opt_res.average_cpu_pct,
            window_hours=payload.window_hours,
            instance_type=opt_res.instance_type,
        )
        footprint_dict = {
            "window_hours": payload.window_hours,
            "estimated_it_energy_kwh": bd.estimated_it_energy_kwh,
            "estimated_total_energy_kwh": bd.estimated_total_facility_energy_kwh,
            "estimated_water_liters": bd.estimated_water_liters,
            "uncertainty_low_liters": bd.uncertainty_low_liters,
            "uncertainty_high_liters": bd.uncertainty_high_liters,
            "wue_liters_per_kwh": bd.wue_liters_per_kwh,
            "pue_factor": bd.pue_factor,
        }

    rec_titles = [r.title for r in opt_res.recommendations] or ["No downsizing actions needed."]
    question = payload.custom_question or (
        f"For EC2 instance {opt_res.instance_id} (type={opt_res.instance_type or 'unknown'}, "
        f"band={opt_res.workload_band}, avg_cpu={opt_res.average_cpu_pct}%), "
        f"estimated water={footprint_dict['estimated_water_liters'] if footprint_dict else 'unavailable'}L over {payload.window_hours}h, "
        f"and advisory options ({'; '.join(rec_titles)}), what sustainability and WUE best practices apply?"
    )

    if not payload.ask_aquamind:
        return AquaMindBriefResponse(
            inputs_classification=opt_res.inputs_classification,
            summary_prompt_sent=question,
            footprint_estimate=footprint_dict,
            optimization_analysis=opt_res,
            aquamind_status="skipped",
            aquamind_message="AquaMind Bedrock query skipped by request (ask_aquamind=false).",
            generated_at=datetime.now(timezone.utc),
        )

    kb_status = aquamind.get_status()
    if kb_status.status == "not_configured":
        return AquaMindBriefResponse(
            inputs_classification=opt_res.inputs_classification,
            summary_prompt_sent=question,
            footprint_estimate=footprint_dict,
            optimization_analysis=opt_res,
            aquamind_status="not_configured",
            aquamind_message=(
                "Amazon Bedrock Knowledge Base is not configured yet. "
                "Local footprint and advisory optimization results are still provided above."
            ),
            generated_at=datetime.now(timezone.utc),
        )

    try:
        rag_resp = aquamind.ask(
            AquaMindAskRequest(
                question=question,
                include_live_metrics=payload.use_live_metrics,
            )
        )
        return AquaMindBriefResponse(
            inputs_classification=opt_res.inputs_classification,
            summary_prompt_sent=question,
            footprint_estimate=footprint_dict,
            optimization_analysis=opt_res,
            aquamind_status="answered",
            aquamind_answer=rag_resp.answer,
            aquamind_citations=[c.model_dump() for c in rag_resp.citations],
            aquamind_message=rag_resp.provenance_note,
            generated_at=datetime.now(timezone.utc),
        )
    except AquaComputeError as exc:
        return AquaMindBriefResponse(
            inputs_classification=opt_res.inputs_classification,
            summary_prompt_sent=question,
            footprint_estimate=footprint_dict,
            optimization_analysis=opt_res,
            aquamind_status="error",
            aquamind_message=exc.message,
            generated_at=datetime.now(timezone.utc),
        )
