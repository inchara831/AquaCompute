"""Documented AWS EC2 power profiles and data-center PUE/WUE factors.

Sources:
- Power curve model: Fan, Weber, Barroso (ISCA 2007), "Power Provisioning for a
  Warehouse-sized Computer": P(u) = P_idle + (P_max - P_idle) * (u / 100).
- EC2 vCPU/instance power baselines: Derived from Cloud Carbon Footprint AWS EC2
  coefficients (Teads Engineering / SPECpower_ssj2008 methodology), scaled to
  vCPU share of the underlying host.
- Hyperscale PUE & direct WUE: AWS Sustainability / Water Stewardship reports
  (global PUE ~1.15; AWS 2024 global WUE = 0.15 L/kWh).
- Industry comparison WUE: Lawrence Berkeley National Laboratory (LBNL) / Mytton (2021)
  npj Clean Water (1.80 L/kWh average including indirect cooling/electricity water).
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Ec2PowerProfile:
    """Estimated vCPU compute power envelope (Watts) for an EC2 instance type."""

    instance_type: str
    vcpus: int
    memory_gib: float
    idle_watts: float
    max_watts: float
    architecture: str
    notes: str = ""


# Credible baseline power profiles (Watts) based on Cloud Carbon Footprint / Teads vCPU share.
EC2_POWER_PROFILES: dict[str, Ec2PowerProfile] = {
    "t2.micro": Ec2PowerProfile("t2.micro", 1, 1.0, 1.5, 5.5, "x86_64"),
    "t2.small": Ec2PowerProfile("t2.small", 1, 2.0, 1.8, 6.5, "x86_64"),
    "t2.medium": Ec2PowerProfile("t2.medium", 2, 4.0, 3.2, 12.0, "x86_64"),
    "t3.micro": Ec2PowerProfile("t3.micro", 2, 1.0, 2.4, 9.6, "x86_64"),
    "t3.small": Ec2PowerProfile("t3.small", 2, 2.0, 2.8, 10.8, "x86_64"),
    "t3.medium": Ec2PowerProfile("t3.medium", 2, 4.0, 3.4, 12.5, "x86_64"),
    "t3.large": Ec2PowerProfile("t3.large", 2, 8.0, 4.2, 15.0, "x86_64"),
    "t3.xlarge": Ec2PowerProfile("t3.xlarge", 4, 16.0, 8.0, 28.5, "x86_64"),
    "t4g.micro": Ec2PowerProfile("t4g.micro", 2, 1.0, 1.4, 5.2, "arm64 (Graviton2)"),
    "t4g.small": Ec2PowerProfile("t4g.small", 2, 2.0, 1.7, 6.0, "arm64 (Graviton2)"),
    "t4g.medium": Ec2PowerProfile("t4g.medium", 2, 4.0, 2.1, 7.2, "arm64 (Graviton2)"),
    "m5.large": Ec2PowerProfile("m5.large", 2, 8.0, 4.0, 14.5, "x86_64"),
    "m5.xlarge": Ec2PowerProfile("m5.xlarge", 4, 16.0, 8.0, 29.0, "x86_64"),
    "m6g.large": Ec2PowerProfile("m6g.large", 2, 8.0, 2.4, 8.8, "arm64 (Graviton2)"),
    "c5.large": Ec2PowerProfile("c5.large", 2, 4.0, 3.8, 15.5, "x86_64"),
    "c6g.large": Ec2PowerProfile("c6g.large", 2, 4.0, 2.2, 9.0, "arm64 (Graviton2)"),
    "r5.large": Ec2PowerProfile("r5.large", 2, 16.0, 5.2, 17.5, "x86_64"),
}

# Fallback when EC2 instance type is unknown or omitted from lookup table.
DEFAULT_FALLBACK_PROFILE = Ec2PowerProfile(
    instance_type="unknown-generic-2vcpu",
    vcpus=2,
    memory_gib=4.0,
    idle_watts=3.4,
    max_watts=12.5,
    architecture="assumed-x86_64",
    notes="Fallback 2-vCPU profile used because exact instance type was unavailable or uncatalogued.",
)

# Documented data-center efficiency constants.
AWS_DEFAULT_PUE: float = 1.15
AWS_DIRECT_WUE_LITERS_PER_KWH: float = 0.15
INDUSTRY_AVG_WUE_LITERS_PER_KWH: float = 1.80

METHODOLOGY_REFERENCE: str = (
    "Fan et al. (ISCA 2007) linear CPU-power model + Cloud Carbon Footprint AWS EC2 vCPU "
    "coefficients + AWS Sustainability PUE (~1.15) & 2024 Global WUE (0.15 L/kWh, "
    "https://sustainability.aboutamazon.com/environment/the-cloud) + The Green Grid WUE definition."
)


def resolve_power_profile(instance_type: str | None) -> tuple[Ec2PowerProfile, bool]:
    """Return (Ec2PowerProfile, exact_match). Uses conservative generic fallback if uncatalogued."""
    if not instance_type:
        return DEFAULT_FALLBACK_PROFILE, False
    key = instance_type.strip().lower()
    if key in EC2_POWER_PROFILES:
        return EC2_POWER_PROFILES[key], True
    return DEFAULT_FALLBACK_PROFILE, False
