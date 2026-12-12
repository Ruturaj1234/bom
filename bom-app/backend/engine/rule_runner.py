import logging
import copy
import json

from dataclasses import dataclass, field
from typing import Any, Optional, Union

from schemas.rules import (
    ComponentRule,
    ConditionGroup,
    ElectricalDefaults,
    NumericCondition,
    RuleProfile,
    StringCondition,
)

logger = logging.getLogger(__name__)


@dataclass
class ComponentRequirement:
    rule_id: str
    rule_name: str
    category_id: str
    description: str
    quantity: int
    required_specs: dict[str, Any]
    is_mandatory: bool
    pump_index: Optional[int] = None


@dataclass
class RuleEngineResult:
    requirements: list[ComponentRequirement] = field(
        default_factory=list
    )
    skipped_rules: list[dict] = field(default_factory=list)
    errors: list[dict] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


PER_PUMP_VARS = {
    "motor_kw",
    "efficiency_class",
    "starter_type",
    "duty",
    "pump_index",
    "current_a",
    "feeder_a",
    "feeder_protection_a",
}


def _evaluate_condition(
    condition: Union[
        NumericCondition,
        StringCondition,
        ConditionGroup,
    ],
    context: dict,
) -> bool:

    if condition is None:
        return True

    if condition.type == "group":
        results = [
            _evaluate_condition(c, context)
            for c in condition.conditions
        ]

        if condition.logic == "AND":
            return all(results)

        if condition.logic == "OR":
            return any(results)

        raise ValueError("Invalid condition group logic")

    if condition.variable not in context:
        raise ValueError(
            f"Unknown rule variable: {condition.variable}"
        )

    var_value = context[condition.variable]
    cv = condition.value
    op = condition.operator

    if condition.type == "numeric":
        value = float(var_value)

        operators = {
            "lt": lambda: value < cv,
            "lte": lambda: value <= cv,
            "gt": lambda: value > cv,
            "gte": lambda: value >= cv,
            "eq": lambda: value == cv,
            "neq": lambda: value != cv,
        }

    elif condition.type == "string":

        values = cv if isinstance(cv, list) else [cv]

        operators = {
            "eq": lambda: str(var_value) == str(cv),
            "neq": lambda: str(var_value) != str(cv),
            "in": lambda: str(var_value) in values,
            "not_in": lambda: str(var_value) not in values,
        }

    else:
        raise ValueError(
            f"Unsupported condition type: {condition.type}"
        )

    if op not in operators:
        raise ValueError(f"Unsupported operator: {op}")

    return operators[op]()


def _build_panel_context(
    pump_configs: list[dict],
    panel_config: dict,
    electrical_defaults: ElectricalDefaults,
) -> dict:

    duty_pumps = [
        p for p in pump_configs
        if p.get("duty") == "duty"
    ]

    standby_pumps = [
        p for p in pump_configs
        if p.get("duty") == "standby"
    ]

    return {
        **panel_config,

        "pump_count": len(pump_configs),

        "total_pump_count": len(pump_configs),

        "duty_pump_count": len(duty_pumps),

        "standby_pump_count": len(standby_pumps),

        "dol_pump_count": sum(
            p.get("starter_type") == "DOL"
            for p in pump_configs
        ),

        "star_delta_pump_count": sum(
            p.get("starter_type") == "STAR_DELTA"
            for p in pump_configs
        ),

        "vfd_pump_count": sum(
            p.get("starter_type") == "VFD"
            for p in pump_configs
        ),

        "max_motor_kw": max(
            (p.get("motor_kw", 0) for p in pump_configs),
            default=0,
        ),

        "min_motor_kw": min(
            (p.get("motor_kw", 0) for p in pump_configs),
            default=0,
        ),

        "application_type": panel_config.get(
            "application_type", ""
        ),

        "panel_type": panel_config.get(
            "panel_type", ""
        ),

        "supply_voltage": panel_config.get(
            "supply_voltage", 415
        ),

        "control_voltage": panel_config.get(
            "control_voltage",
            electrical_defaults.control_voltage,
        ),

        "installation": panel_config.get(
            "installation", "indoor"
        ),
    }


def _build_pump_context(pump: dict) -> dict:

    return {
        "motor_kw": pump.get("motor_kw", 0),

        "efficiency_class": pump.get(
            "efficiency_class", "IE3"
        ),

        "starter_type": pump.get(
            "starter_type", "auto"
        ),

        "duty": pump.get("duty", "duty"),

        "pump_index": pump.get("index", 0),

        "current_a": pump.get("current_a"),

        "feeder_a": pump.get("feeder_a"),

        "feeder_protection_a": pump.get("feeder_a"),
    }


def _uses_pump_var(condition) -> bool:

    if condition is None:
        return False

    if condition.type in ("numeric", "string"):
        return condition.variable in PER_PUMP_VARS

    if condition.type == "group":
        return any(
            _uses_pump_var(c)
            for c in condition.conditions
        )

    return False


def _spec_uses_pump_var(value) -> bool:
    if isinstance(value, dict):
        return any(_spec_uses_pump_var(v) for v in value.values())
    if isinstance(value, list):
        return any(_spec_uses_pump_var(v) for v in value)
    return isinstance(value, str) and value.startswith("$") and value[1:] in PER_PUMP_VARS


def _resolve_specs(value, context):

    if isinstance(value, dict):
        return {
            key: _resolve_specs(val, context)
            for key, val in value.items()
        }

    if isinstance(value, list):
        return [
            _resolve_specs(val, context)
            for val in value
        ]

    if isinstance(value, str) and value.startswith("$"):
        variable = value[1:]

        if variable not in context:
            raise ValueError(
                f"Unknown specification variable: {variable}"
            )

        if context[variable] is None:
            raise ValueError(f"Missing value for specification variable: {variable}")

        return copy.deepcopy(context[variable])

    return copy.deepcopy(value)


def _create_requirement(
    rule: ComponentRule,
    context: dict,
    pump_index: Optional[int] = None,
):

    quantity = rule.quantity_formula.evaluate(context)

    if quantity < 0:
        raise ValueError("Quantity cannot be negative")

    if quantity == 0:
        return None

    if int(quantity) != quantity:
        raise ValueError("Quantity must be a whole number")

    specs = _resolve_specs(
        rule.required_specs,
        context,
    )

    return ComponentRequirement(
        rule_id=rule.id,
        rule_name=rule.name,
        category_id=rule.category_id,
        description=rule.description,
        quantity=int(quantity),
        required_specs=specs,
        is_mandatory=rule.is_mandatory,
        pump_index=pump_index,
    )


def run_rules(
    profile: RuleProfile,
    pump_configs: list[dict],
    panel_config: dict,
    optional_component_ids: Optional[list[str]] = None,
) -> RuleEngineResult:

    result = RuleEngineResult()

    panel_ctx = _build_panel_context(
        pump_configs,
        panel_config,
        profile.electrical_defaults,
    )

    selected = None if optional_component_ids is None else set(optional_component_ids)
    if selected is not None:
        allowed = {r.id for r in profile.component_rules if r.is_enabled and not r.is_mandatory}
        if selected - allowed:
            raise ValueError("Unknown, disabled or mandatory optional rule IDs: " + ", ".join(sorted(selected - allowed)))

    for rule in profile.component_rules:

        if selected is not None and not rule.is_mandatory and rule.id not in selected:
            result.skipped_rules.append({"rule_id": rule.id, "reason": "optional_not_selected"})
            continue

        if not rule.is_enabled:
            result.skipped_rules.append({
                "rule_id": rule.id,
                "reason": "disabled",
            })
            continue

        pending = []

        try:

            explicit_scope = getattr(rule, "scope", None)

            if explicit_scope in ("pump", "per_pump"):
                is_per_pump = True

            elif explicit_scope == "panel":
                is_per_pump = False

            else:
                is_per_pump = _uses_pump_var(
                    rule.condition
                ) or _spec_uses_pump_var(rule.required_specs)

            if is_per_pump:

                for pump in pump_configs:

                    pump_ctx = _build_pump_context(pump)

                    merged_ctx = {
                        **panel_ctx,
                        **pump_ctx,

                        # Legacy per-pump quantity formulas
                        # must count one pump per execution.
                        "pump_count": 1,
                    }

                    if not _evaluate_condition(
                        rule.condition,
                        merged_ctx,
                    ):
                        continue

                    requirement = _create_requirement(
                        rule,
                        merged_ctx,
                        pump.get("index"),
                    )

                    if requirement is not None:
                        pending.append(requirement)

            else:

                if _evaluate_condition(
                    rule.condition,
                    panel_ctx,
                ):

                    requirement = _create_requirement(
                        rule,
                        panel_ctx,
                    )

                    if requirement is not None:
                        pending.append(requirement)

            if pending:
                result.requirements.extend(pending)

            else:
                result.skipped_rules.append({
                    "rule_id": rule.id,
                    "reason": "condition_not_met_or_zero_quantity",
                })

        except Exception as exc:

            logger.exception(
                "Error evaluating rule %s",
                rule.id,
            )

            result.errors.append({
                "rule_id": rule.id,
                "rule_name": rule.name,
                "error": str(exc),
            })

    result.requirements = _consolidate(
        result.requirements
    )

    return result


def _consolidate(
    requirements: list[ComponentRequirement],
) -> list[ComponentRequirement]:

    seen = {}

    for req in requirements:

        specs_key = json.dumps(
            req.required_specs,
            sort_keys=True,
        )

        key = (
            req.rule_id,
            req.category_id,
            req.description,
            specs_key,
            req.is_mandatory,
        )

        if key in seen:

            existing = seen[key]
            existing.quantity += req.quantity

            if existing.pump_index != req.pump_index:
                existing.pump_index = None

        else:
            seen[key] = copy.deepcopy(req)

    return list(seen.values())
