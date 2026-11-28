"""Module A: Documented Water-Footprint Estimation Engine for AWS EC2."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone

from app.analytics.instance_profiles import (
    AWS_DEFAULT_PUE,
    AWS_DIRECT_WUE_LITERS_PER_KWH,
    INDUSTRY_AVG_WUE_LITERS_PER_KWH,
    METHODOLOGY_REFERENCE,
    Ec2PowerProfile,
    resolve_power_profile,
)
from app.core.exceptions import InsufficientDataError
from app.models.footprint import FootprintEstimateResponse, FootprintInputsSummary


@dataclass(frozen=True)
class WaterFootprintBreakdown:
    """Detailed intermediate calculation outputs for transparency and what-if comparisons."""

    profile: Ec2PowerProfile
    exact_profile_match: bool
    cpu_utilization_pct: float
    window_hours: float
    estimated_it_power_watts: float
    estimated_it_energy_kwh: float
    estimated_total_facility_energy_kwh: float
    pue_factor: float
    wue_liters_per_kwh: float
    estimated_water_liters: float
    uncertainty_low_liters: float
    uncertainty_high_liters: float
    industry_avg_water_liters: float
    assumptions: list[str]


def compute_water_footprint(
    *,
    cpu_utilization_pct: float | None,
    window_hours: float,
    instance_type: str | None = None,
    pue_factor: float = AWS_DEFAULT_PUE,
    wue_liters_per_kwh: float = AWS_DIRECT_WUE_LITERS_PER_KWH,
) -> WaterFootprintBreakdown:
    """Estimate energy (kWh) and cooling water (Liters) from EC2 utilization telemetry.

    Formula:
        1. P_IT(u) = P_idle + (P_max - P_idle) * (u / 100)     [Watts]
        2. E_IT = (P_IT * window_hours) / 1000                   [kWh]
        3. E_total = E_IT * PUE                                  [kWh]
        4. Water = E_IT * WUE                                    [Liters] (The Green Grid WUE)

    Raises InsufficientDataError if cpu_utilization_pct is None or out of bounds.
    """
    if cpu_utilization_pct is None:
        raise InsufficientDataError(
            "Insufficient data: CPUUtilization is unavailable for the selected EC2 instance/window. "
            "AquaCompute does not invent synthetic CPU values when CloudWatch datapoints are missing.",
            details={"missing_inputs": ["CPUUtilization"]},
        )
    if not (0.0 <= cpu_utilization_pct <= 100.0):
        raise ValueError("cpu_utilization_pct must be between 0.0 and 100.0.")
    if window_hours <= 0.0:
        raise ValueError("window_hours must be greater than 0.")
    if pue_factor < 1.0:
        raise ValueError("pue_factor must be >= 1.0.")
    if wue_liters_per_kwh <= 0.0:
        raise ValueError("wue_liters_per_kwh must be > 0.")

    profile, exact_match = resolve_power_profile(instance_type)
    u_ratio = cpu_utilization_pct / 100.0
    it_power_watts = profile.idle_watts + (profile.max_watts - profile.idle_watts) * u_ratio
    it_energy_kwh = (it_power_watts * window_hours) / 1000.0
    total_energy_kwh = it_energy_kwh * pue_factor

    # Per The Green Grid definition: WUE = Site Water (L) / IT Equipment Energy (kWh)
    water_liters = it_energy_kwh * wue_liters_per_kwh
    industry_avg_water_liters = it_energy_kwh * INDUSTRY_AVG_WUE_LITERS_PER_KWH

    # Documented +/-40% uncertainty band reflecting unmeasured host co-tenancy & regional cooling variance
    uncertainty_low = water_liters * 0.60
    uncertainty_high = water_liters * 1.40

    assumptions = [
        (
            f"IT power model: P_IT = {profile.idle_watts:.2f}W + "
            f"({profile.max_watts:.2f}W - {profile.idle_watts:.2f}W) * ({cpu_utilization_pct:.2f}% / 100) "
            f"= {it_power_watts:.3f}W for profile '{profile.instance_type}' ({profile.vcpus} vCPU, {profile.architecture})."
        ),
        (
            f"IT energy = {it_energy_kwh:.6f} kWh over {window_hours:.2f}h; "
            f"Total facility energy (with PUE={pue_factor:.2f}) = {total_energy_kwh:.6f} kWh."
        ),
        (
            f"Direct cooling water (The Green Grid WUE = {wue_liters_per_kwh:.3f} L/kWh * E_IT) "
            f"= {water_liters:.6f} L (industry legacy+indirect benchmark at 1.80 L/kWh = {industry_avg_water_liters:.6f} L)."
        ),
        (
            f"Uncertainty band (±40%): {uncertainty_low:.6f} L to {uncertainty_high:.6f} L. "
            "AWS does not expose per-instance water meters; CloudWatch CPU is a proxy for compute energy."
        ),
    ]
    if not exact_match:
        assumptions.append(
            f"Instance type '{instance_type}' was not in the catalog; used fallback profile '{profile.instance_type}'."
        )

    return WaterFootprintBreakdown(
        profile=profile,
        exact_profile_match=exact_match,
        cpu_utilization_pct=cpu_utilization_pct,
        window_hours=window_hours,
        estimated_it_power_watts=round(it_power_watts, 4),
        estimated_it_energy_kwh=round(it_energy_kwh, 6),
        estimated_total_facility_energy_kwh=round(total_energy_kwh, 6),
        pue_factor=pue_factor,
        wue_liters_per_kwh=wue_liters_per_kwh,
        estimated_water_liters=round(water_liters, 6),
        uncertainty_low_liters=round(uncertainty_low, 6),
        uncertainty_high_liters=round(uncertainty_high, 6),
        industry_avg_water_liters=round(industry_avg_water_liters, 6),
        assumptions=assumptions,
    )


class AquaComputeWaterFootprintCalculator:
    """Person 2 implementation of Person 1's `WaterFootprintCalculator` protocol."""

    methodology_name = "linear-cpu-power-pue-greengrid-wue-v1"

    def __init__(
        self,
        *,
        pue_factor: float = AWS_DEFAULT_PUE,
        wue_liters_per_kwh: float = AWS_DIRECT_WUE_LITERS_PER_KWH,
    ) -> None:
        self._pue = pue_factor
        self._wue = wue_liters_per_kwh

    def estimate(self, inputs: FootprintInputsSummary) -> FootprintEstimateResponse:
        breakdown = compute_water_footprint(
            cpu_utilization_pct=inputs.cpu_utilization_pct,
            window_hours=inputs.window_hours,
            instance_type=inputs.instance_type,
            pue_factor=self._pue,
            wue_liters_per_kwh=self._wue,
        )
        return FootprintEstimateResponse(
            estimated_water_liters=breakdown.estimated_water_liters,
            estimated_energy_kwh=breakdown.estimated_total_facility_energy_kwh,
            wue_liters_per_kwh=breakdown.wue_liters_per_kwh,
            pue_factor=breakdown.pue_factor,
            methodology_name=self.methodology_name,
            methodology_reference=METHODOLOGY_REFERENCE,
            assumptions=breakdown.assumptions,
            inputs_used=inputs,
            calculated_at=datetime.now(timezone.utc),
        )
