
import math

from dataclasses import dataclass, field
from typing import Optional


STANDARD_RATINGS_A = [
    6, 10, 16, 20, 25, 32, 40, 50,
    63, 80, 100, 125, 160, 200, 250,
    320, 400, 500, 630, 800, 1000,
    1250, 1600,
]

EFFICIENCY_DEFAULTS = {
    "IE3": 0.90,
    "IE5": 0.95,
}

DOL_MAX_KW_DEFAULT = 7.5
STAR_DELTA_MAX_KW_DEFAULT = 55.0


@dataclass
class MotorCurrentResult:
    motor_kw: float
    voltage_v: int
    efficiency_used: float
    power_factor_used: float
    calculated_flc_a: float
    rated_current_a: Optional[float]
    current_used_a: float
    assumptions: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


@dataclass
class FeederResult:
    motor_current_a: float
    safety_factor: float
    minimum_protection_a: float
    selected_protection_a: int
    assumptions: list[str] = field(default_factory=list)


@dataclass
class PanelLevelResult:
    duty_pump_count: int
    standby_pump_count: int
    max_simultaneous_pumps: int
    total_operating_current_a: float
    main_incomer_minimum_a: float
    main_incomer_selected_a: int
    safety_factor: float
    assumptions: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


def _positive(value, name):

    if not math.isfinite(value) or value <= 0:
        raise ValueError(f"{name} must be positive")


def _validate_safety_factor(safety_factor):

    if not math.isfinite(safety_factor) or safety_factor < 1:
        raise ValueError("Safety factor must be at least 1")


def calculate_motor_flc(
    motor_kw: float,
    voltage_v: int,
    efficiency_class: str = "IE3",
    efficiency_pct: Optional[float] = None,
    power_factor: float = 0.85,
) -> MotorCurrentResult:

    _positive(motor_kw, "Motor power")
    _positive(voltage_v, "Supply voltage")

    if not 0 < power_factor <= 1:
        raise ValueError("Power factor must be between 0 and 1")

    assumptions = []
    warnings = []

    if efficiency_pct is not None:

        if not 0 < efficiency_pct <= 100:
            raise ValueError(
                "Efficiency must be between 0 and 100 percent"
            )

        efficiency = efficiency_pct / 100

        assumptions.append(
            f"Engineer-specified efficiency: {efficiency_pct}%"
        )

    else:

        if efficiency_class not in EFFICIENCY_DEFAULTS:
            raise ValueError(
                f"Unsupported efficiency class: {efficiency_class}. "
                "Provide actual motor efficiency."
            )

        efficiency = EFFICIENCY_DEFAULTS[efficiency_class]

        assumptions.append(
            f"Estimated {efficiency_class} efficiency: "
            f"{efficiency * 100:.0f}%"
        )

        warnings.append(
            "Efficiency is estimated. Verify motor nameplate data."
        )

    flc = (
        motor_kw * 1000
        / (
            math.sqrt(3)
            * voltage_v
            * power_factor
            * efficiency
        )
    )

    assumptions.append(
        "Estimated three-phase FLC using "
        "P / (sqrt(3) × V × PF × efficiency)."
    )

    return MotorCurrentResult(
        motor_kw=motor_kw,
        voltage_v=voltage_v,
        efficiency_used=efficiency,
        power_factor_used=power_factor,
        calculated_flc_a=flc,
        rated_current_a=None,
        current_used_a=flc,
        assumptions=assumptions,
        warnings=warnings,
    )


def apply_nameplate_current(
    result: MotorCurrentResult,
    rated_current_a: float,
) -> MotorCurrentResult:

    _positive(rated_current_a, "Rated motor current")

    result.rated_current_a = rated_current_a
    result.current_used_a = rated_current_a

    result.assumptions.append(
        f"Nameplate current {rated_current_a}A used "
        f"instead of estimated {result.calculated_flc_a:.2f}A."
    )

    return result


def next_standard_rating(minimum_a: float) -> int:

    _positive(minimum_a, "Minimum required rating")

    for rating in STANDARD_RATINGS_A:

        if rating >= minimum_a:
            return rating

    raise ValueError(
        f"Required rating {minimum_a:.2f}A exceeds "
        f"supported maximum {STANDARD_RATINGS_A[-1]}A. "
        "Engineering review required."
    )


def calculate_feeder_protection(
    motor_current_a: float,
    safety_factor: float = 1.25,
) -> FeederResult:

    _positive(motor_current_a, "Motor current")
    _validate_safety_factor(safety_factor)

    minimum = motor_current_a * safety_factor

    selected = next_standard_rating(minimum)

    return FeederResult(
        motor_current_a=motor_current_a,
        safety_factor=safety_factor,
        minimum_protection_a=minimum,
        selected_protection_a=selected,
        assumptions=[
            f"Preliminary feeder requirement: "
            f"{motor_current_a:.2f}A × {safety_factor} "
            f"= {minimum:.2f}A.",
            f"Selected nominal rating: {selected}A.",
            "Verify protection coordination and cable sizing.",
        ],
    )


def select_starter_type(
    motor_kw: float,
    dol_max_kw: float = DOL_MAX_KW_DEFAULT,
    star_delta_max_kw: float = STAR_DELTA_MAX_KW_DEFAULT,
) -> str:

    _positive(motor_kw, "Motor power")
    _positive(dol_max_kw, "DOL threshold")

    if star_delta_max_kw < dol_max_kw:
        raise ValueError("Invalid starter selection thresholds")

    if motor_kw <= dol_max_kw:
        return "DOL"

    if motor_kw <= star_delta_max_kw:
        return "STAR_DELTA"

    return "VFD"


def calculate_panel_level(
    duty_pump_currents_a: list[float],
    standby_pump_currents_a: list[float],
    max_simultaneous_pumps: Optional[int],
    safety_factor: float = 1.25,
) -> PanelLevelResult:

    _validate_safety_factor(safety_factor)

    duty_count = len(duty_pump_currents_a)
    standby_count = len(standby_pump_currents_a)

    all_currents = (
        duty_pump_currents_a
        + standby_pump_currents_a
    )

    if not all_currents:
        raise ValueError("At least one pump is required")

    for current in all_currents:
        _positive(current, "Pump current")

    if max_simultaneous_pumps is None:

        max_sim = duty_count

        if max_sim == 0:
            raise ValueError(
                "Specify simultaneous operating pumps "
                "when no duty pumps are configured"
            )

    else:
        max_sim = max_simultaneous_pumps

    if not isinstance(max_sim, int):
        raise ValueError("Simultaneous pump count must be an integer")

    if not 1 <= max_sim <= len(all_currents):
        raise ValueError(
            "Invalid maximum simultaneous pump count"
        )

    # Conservative preliminary assumption:
    # standby pumps may replace running duty pumps.
    operating_currents = sorted(
        all_currents,
        reverse=True,
    )[:max_sim]

    total_current = sum(operating_currents)

    minimum_incomer = total_current * safety_factor

    selected_incomer = next_standard_rating(
        minimum_incomer
    )

    return PanelLevelResult(
        duty_pump_count=duty_count,
        standby_pump_count=standby_count,
        max_simultaneous_pumps=max_sim,
        total_operating_current_a=total_current,
        main_incomer_minimum_a=minimum_incomer,
        main_incomer_selected_a=selected_incomer,
        safety_factor=safety_factor,
        assumptions=[
            f"Maximum simultaneous pumps: {max_sim}.",
            "Highest-current installed pumps used for "
            "conservative preliminary load estimation.",
            f"Total operating current: {total_current:.2f}A.",
            f"Minimum incomer requirement: {minimum_incomer:.2f}A.",
            f"Selected nominal rating: {selected_incomer}A.",
        ],
        warnings=[
            "Confirm actual duty/standby control strategy.",
            "Final protection sizing requires engineering review.",
        ],
    )


def get_enclosure_ip(panel_type: str) -> str:

    if "IP65" in panel_type:
        return "IP65"

    if "IP54" in panel_type:
        return "IP54"

    return "Open"


