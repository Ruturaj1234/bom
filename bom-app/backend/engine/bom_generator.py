"""
BOM generation orchestrator.

Combines electrical calculations, rule execution,
product matching results and final BOM assembly.
"""

import logging
import uuid
from typing import Optional

from schemas.bom import (
    BomLineItem,
    CustomBomInput,
    PanelCalculation,
    PumpCalculation,
    PumpConfig,
    QuickBomInput,
)

from schemas.rules import RuleProfile

from engine.calculations import (
    apply_nameplate_current,
    calculate_feeder_protection,
    calculate_motor_flc,
    calculate_panel_level,
    get_enclosure_ip,
    select_starter_type,
)

from engine.rule_runner import (
    ComponentRequirement,
    run_rules,
)

logger = logging.getLogger(__name__)


def _resolve_starter(pump: PumpConfig, defaults) -> str:

    starter = str(pump.starter_type).upper()

    if starter != "AUTO":

        if starter not in {
            "DOL",
            "STAR_DELTA",
            "VFD",
        }:
            raise ValueError(
                f"Invalid starter type: {starter}"
            )

        return starter

    return select_starter_type(
        pump.motor_kw,
        dol_max_kw=defaults.dol_max_kw,
        star_delta_max_kw=defaults.star_delta_max_kw,
    )


def _get_value(obj, field_name, default):

    value = getattr(obj, field_name, None)

    return default if value is None else value


def run_calculations(
    bom_input: QuickBomInput | CustomBomInput,
    rule_profile: RuleProfile,
) -> tuple[
    PanelCalculation,
    list[ComponentRequirement],
    list[dict],
]:

    defaults = rule_profile.electrical_defaults

    if not bom_input.pumps:
        raise ValueError(
            "At least one pump is required."
        )

    pump_indices = [
        pump.index for pump in bom_input.pumps
    ]

    if len(set(pump_indices)) != len(pump_indices):
        raise ValueError(
            "Pump indices must be unique."
        )

    control_voltage = _get_value(
        bom_input,
        "control_voltage",
        defaults.control_voltage,
    )

    power_factor = _get_value(
        bom_input,
        "power_factor",
        defaults.power_factor,
    )

    max_simultaneous_pumps = getattr(
        bom_input,
        "max_simultaneous_pumps",
        None,
    )

    pump_calcs = []

    duty_currents = []
    standby_currents = []

    pump_configs_for_rules = []

    calculation_warnings = []
    unresolved = []

    # ----------------------------------------
    # 1. Individual pump calculations
    # ----------------------------------------

    for pump in bom_input.pumps:

        flc_result = calculate_motor_flc(
            motor_kw=pump.motor_kw,
            voltage_v=bom_input.supply_voltage,
            efficiency_class=pump.efficiency_class,
            efficiency_pct=(
                pump.efficiency_pct if pump.efficiency_pct is not None else
                (100 * (defaults.efficiency_ie3 if pump.efficiency_class == "IE3" else defaults.efficiency_ie5)
                 if isinstance(bom_input, CustomBomInput) else None)
            ),
            power_factor=power_factor,
        )

        if pump.rated_current_a is not None:

            flc_result = apply_nameplate_current(
                flc_result,
                pump.rated_current_a,
            )

        starter_type = _resolve_starter(
            pump,
            defaults,
        )

        feeder = calculate_feeder_protection(
            flc_result.current_used_a,
            safety_factor=defaults.safety_factor,
        )

        pump_warnings = [
            f"Pump {pump.index}: {warning}"
            for warning in flc_result.warnings
        ]

        calculation_warnings.extend(
            pump_warnings
        )

        pc = PumpCalculation(
            pump_index=pump.index,
            motor_kw=pump.motor_kw,
            efficiency_used=flc_result.efficiency_used,
            power_factor_used=flc_result.power_factor_used,

            calculated_flc_a=round(
                flc_result.calculated_flc_a,
                2,
            ),

            rated_current_a=flc_result.rated_current_a,

            current_used_a=round(
                flc_result.current_used_a,
                2,
            ),

            feeder_protection_a=(
                feeder.selected_protection_a
            ),

            starter_type=starter_type,

            assumptions=(
                flc_result.assumptions
                + feeder.assumptions
            ),
        )

        pump_calcs.append(pc)

        duty = str(pump.duty).lower()

        if duty == "duty":

            duty_currents.append(
                flc_result.current_used_a
            )

        elif duty == "standby":

            standby_currents.append(
                flc_result.current_used_a
            )

        else:

            raise ValueError(
                f"Invalid pump duty: {pump.duty}"
            )

        # Individual electrical context
        # for the rule engine.

        pump_configs_for_rules.append({
            "index": pump.index,

            "motor_kw": pump.motor_kw,

            "efficiency_class": (
                pump.efficiency_class
            ),

            "efficiency": (
                flc_result.efficiency_used
            ),

            "starter_type": starter_type,

            "duty": duty,

            "current_a": (
                flc_result.current_used_a
            ),

            "feeder_a": (
                feeder.selected_protection_a
            ),

            "minimum_feeder_a": (
                feeder.minimum_protection_a
            ),
        })

    # ----------------------------------------
    # 2. Panel-level calculations
    # ----------------------------------------

    panel_level = calculate_panel_level(
        duty_pump_currents_a=duty_currents,

        standby_pump_currents_a=standby_currents,

        max_simultaneous_pumps=(
            max_simultaneous_pumps
        ),

        safety_factor=defaults.safety_factor,
    )

    ip_rating = get_enclosure_ip(
        bom_input.panel_type
    )

    enclosure_count = (
        1 if len(bom_input.pumps) <= 3 else 2
    )

    panel_calc = PanelCalculation(
        total_operating_current_a=round(
            panel_level.total_operating_current_a,
            2,
        ),

        max_simultaneous_pumps=(
            panel_level.max_simultaneous_pumps
        ),

        main_incomer_rating_a=(
            panel_level.main_incomer_selected_a
        ),

        supply_voltage=bom_input.supply_voltage,

        panel_ip_rating=ip_rating,

        enclosure_count=enclosure_count,

        pumps=pump_calcs,

        assumptions=panel_level.assumptions + [
            "Enclosure count is based on the "
            "current preliminary project rule. "
            "Verify actual panel dimensions."
        ],

        warnings=(
            panel_level.warnings
            + calculation_warnings
        ),
    )

    # ----------------------------------------
    # 3. Prepare engineering rule context
    # ----------------------------------------

    panel_config = {
        "application_type": (
            bom_input.application_type
        ),

        "panel_type": bom_input.panel_type,

        "supply_voltage": (
            bom_input.supply_voltage
        ),

        "control_voltage": control_voltage,

        "power_factor": power_factor,

        "installation": _get_value(
            bom_input,
            "installation",
            "indoor",
        ),

        "pump_count": len(bom_input.pumps),

        "max_simultaneous_pumps": (
            panel_level.max_simultaneous_pumps
        ),

        "total_operating_current_a": (
            panel_level.total_operating_current_a
        ),

        "max_feeder_a": max(
            p["feeder_a"]
            for p in pump_configs_for_rules
        ),

        "main_incomer_a": (
            panel_level.main_incomer_selected_a
        ),

        "main_incomer_minimum_a": (
            panel_level.main_incomer_minimum_a
        ),

        "enclosure_ip": ip_rating,

        "enclosure_count": enclosure_count,
    }

    # ----------------------------------------
    # 4. Execute engineering rules
    # ----------------------------------------

    rule_result = run_rules(
        rule_profile,
        pump_configs_for_rules,
        panel_config,
        optional_component_ids=(bom_input.optional_component_ids if isinstance(bom_input, CustomBomInput) else None),
    )

    for error in rule_result.errors:

        unresolved.append({
            "type": "rule_error",
            **error,
        })

    panel_calc.warnings.extend(
        rule_result.warnings
    )

    logger.info(
        "BOM rules executed: %s pumps, "
        "%s requirements, %s errors",
        len(bom_input.pumps),
        len(rule_result.requirements),
        len(rule_result.errors),
    )

    return (
        panel_calc,
        rule_result.requirements,
        unresolved,
    )


def _get_category_name(
    requirement: ComponentRequirement,
    match: dict,
    category_names: Optional[dict] = None,
) -> str:

    category_names = category_names or {}

    if requirement.category_id in category_names:

        return category_names[
            requirement.category_id
        ]

    if match.get("category_name"):

        return match["category_name"]

    # Never derive a category from the
    # first word of the description.

    return requirement.category_id


def assemble_bom(
    requirements: list[ComponentRequirement],

    matched_products: list[dict],

    panel_calc: PanelCalculation,

    unresolved: list[dict],

    rule_profile: RuleProfile,

    ml_model_version: Optional[str] = None,

    category_names: Optional[dict] = None,

) -> tuple[list[BomLineItem], list[dict]]:

    line_items = []
    final_unresolved = list(unresolved)

    if len(matched_products) != len(requirements):

        raise ValueError(
            "ML matching results must contain "
            "one result per component requirement."
        )

    rule_notes = {rule.id: getattr(rule, "notes", None) for rule in rule_profile.component_rules}

    # ----------------------------------------
    # Assemble final BOM line items
    # ----------------------------------------

    for idx, req in enumerate(requirements):

        match = matched_products[idx] or {}

        compatibility = match.get(
            "compatibility_status"
        )

        has_product = bool(
            match.get("product_id")
        )

        # Explicitly incompatible products
        # must never be automatically selected.

        if compatibility == "incompatible":

            status = "missing"

        elif not has_product:

            status = "missing"

        elif (
            compatibility == "compatible"
            and match.get("specs_verified") is True
        ):

            status = "matched"

        else:

            # Includes incomplete specifications
            # and older ML responses that do not
            # provide a compatibility status.

            status = "unverified"

        if status == "missing":

            selected = {}

        else:

            selected = match

        # Missing or unverified mandatory
        # requirements need engineering review.

        if status != "matched" and req.is_mandatory:

            issue_type = (
                "missing_product"
                if status == "missing"
                else "unverified_product"
            )

            final_unresolved.append({
                "type": issue_type,

                "category_id": req.category_id,

                "description": req.description,

                "quantity": req.quantity,

                "required_specs": req.required_specs,

                "is_mandatory": True,

                "rule_id": req.rule_id,
                "pump_index": req.pump_index,
                "missing_specs": match.get("missing_specs") or [],
                "unverified_specs": match.get("unverified_specs") or [],
                "explanation": match.get("explanation"),
                "engineering_notes": rule_notes.get(req.rule_id),
            })

        line_item = BomLineItem(
            id=str(uuid.uuid4()),

            sr_no=idx + 1,

            category_id=req.category_id,

            category_name=_get_category_name(
                req,
                match,
                category_names,
            ),

            description=req.description,

            required_specs=req.required_specs,

            quantity=req.quantity,

            unit=selected.get("unit") or "EA",

            product_id=selected.get(
                "product_id"
            ),

            product_name=selected.get(
                "product_name"
            ),

            manufacturer_id=selected.get(
                "manufacturer_id"
            ),

            manufacturer_name=selected.get(
                "manufacturer_name"
            ),

            part_number=selected.get(
                "part_number"
            ),

            matched_specs=(
                selected.get("matched_specs")
                or {}
            ),

            recommendation_score=selected.get(
                "score"
            ),

            recommendation_explanation=match.get(
                "explanation"
            ),

            status=status,

            rule_id=req.rule_id,

            rule_name=req.rule_name,

            notes="; ".join(filter(None, [
                f"Pump index: {req.pump_index}" if req.pump_index is not None else None,
                rule_notes.get(req.rule_id),
                "Length is a preliminary estimate; verify layout before purchase."
                if selected.get("unit") == "MTR" else None,
            ])) or None,

            alternatives=(
                match.get("alternatives")
                or []
            ),
        )

        line_items.append(line_item)

    logger.info(
        "BOM assembled: total=%s, matched=%s, "
        "unverified=%s, missing=%s, model=%s",

        len(line_items),

        sum(
            item.status == "matched"
            for item in line_items
        ),

        sum(
            item.status == "unverified"
            for item in line_items
        ),

        sum(
            item.status == "missing"
            for item in line_items
        ),

        ml_model_version,
    )

    return line_items, final_unresolved
