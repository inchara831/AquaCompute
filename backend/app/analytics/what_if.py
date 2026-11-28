"""Module B: What-If Scenario Simulator comparing instance types, CPU levels, and runtimes."""

from __future__ import annotations

from dataclasses import dataclass

from app.analytics.instance_profiles import (
    AWS_DEFAULT_PUE,
    AWS_DIRECT_WUE_LITERS_PER_KWH,
)
from app.analytics.water_footprint import WaterFootprintBreakdown, compute_water_footprint


@dataclass(frozen=True)
class WhatIfScenarioInput:
    label: str
    instance_type: str | None
    cpu_utilization_pct: float
    runtime_hours: float
    pue_factor: float = AWS_DEFAULT_PUE
    wue_liters_per_kwh: float = AWS_DIRECT_WUE_LITERS_PER_KWH


@dataclass(frozen=True)
class WhatIfScenarioOutcome:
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


def run_what_if_simulation(
    *,
    baseline: WhatIfScenarioInput,
    scenarios: list[WhatIfScenarioInput],
) -> tuple[WaterFootprintBreakdown, list[WhatIfScenarioOutcome]]:
    """Simulate candidate infrastructure/utilization configurations against a baseline."""
    base_res = compute_water_footprint(
        cpu_utilization_pct=baseline.cpu_utilization_pct,
        window_hours=baseline.runtime_hours,
        instance_type=baseline.instance_type,
        pue_factor=baseline.pue_factor,
        wue_liters_per_kwh=baseline.wue_liters_per_kwh,
    )

    outcomes: list[WhatIfScenarioOutcome] = []
    for sc in scenarios:
        cand = compute_water_footprint(
            cpu_utilization_pct=sc.cpu_utilization_pct,
            window_hours=sc.runtime_hours,
            instance_type=sc.instance_type,
            pue_factor=sc.pue_factor,
            wue_liters_per_kwh=sc.wue_liters_per_kwh,
        )
        water_delta = cand.estimated_water_liters - base_res.estimated_water_liters
        reduction_pct = (
            ((base_res.estimated_water_liters - cand.estimated_water_liters) / base_res.estimated_water_liters) * 100.0
            if base_res.estimated_water_liters > 0
            else 0.0
        )
        energy_delta = (
            cand.estimated_total_facility_energy_kwh - base_res.estimated_total_facility_energy_kwh
        )
        outcomes.append(
            WhatIfScenarioOutcome(
                label=sc.label,
                instance_type=cand.profile.instance_type,
                cpu_utilization_pct=sc.cpu_utilization_pct,
                runtime_hours=sc.runtime_hours,
                pue_factor=sc.pue_factor,
                wue_liters_per_kwh=sc.wue_liters_per_kwh,
                estimated_it_energy_kwh=cand.estimated_it_energy_kwh,
                estimated_total_energy_kwh=cand.estimated_total_facility_energy_kwh,
                estimated_water_liters=cand.estimated_water_liters,
                uncertainty_low_liters=cand.uncertainty_low_liters,
                uncertainty_high_liters=cand.uncertainty_high_liters,
                water_delta_liters=round(water_delta, 6),
                water_reduction_pct=round(reduction_pct, 2),
                energy_delta_kwh=round(energy_delta, 6),
                assumptions=cand.assumptions,
            )
        )
    return base_res, outcomes
