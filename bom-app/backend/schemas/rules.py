
"""Rule engine schemas — global and personal rule profiles."""

import math

from datetime import datetime
from typing import Any, Literal, Optional, Union

from pydantic import BaseModel, Field


# ─── Condition expressions ──────────────────────────────

class NumericCondition(BaseModel):
    type: Literal["numeric"] = "numeric"
    variable: str
    operator: Literal[
        "lt", "lte", "gt", "gte", "eq", "neq"
    ]
    value: float


class StringCondition(BaseModel):
    type: Literal["string"] = "string"
    variable: str
    operator: Literal["eq", "neq", "in", "not_in"]
    value: Union[str, list[str]]


class ConditionGroup(BaseModel):
    type: Literal["group"] = "group"
    logic: Literal["AND", "OR"] = "AND"

    conditions: list[
        Union[
            "NumericCondition",
            "StringCondition",
            "ConditionGroup",
        ]
    ]


ConditionGroup.model_rebuild()


# ─── Quantity formula ────────────────────────────────────

class QuantityFormula(BaseModel):
    """
    Quantity = base_multiplier * variable + constant.

    For fixed quantities, set variable=None
    and provide the quantity in constant.
    """

    base_multiplier: float = Field(
        default=1.0,
        ge=0,
    )

    variable: Optional[
        Literal[
            "pump_count",
            "total_pump_count",
            "duty_pump_count",
            "standby_pump_count",
            "dol_pump_count",
            "star_delta_pump_count",
            "vfd_pump_count",
            "enclosure_count",
            "max_simultaneous_pumps",
        ]
    ] = None

    constant: int = 0

    def evaluate(self, context: dict) -> int:

        if self.variable is None:

            result = self.constant

        else:

            if self.variable not in context:
                raise ValueError(
                    f"Unknown quantity variable: {self.variable}"
                )

            variable_value = context[self.variable]

            result = (
                self.base_multiplier * variable_value
                + self.constant
            )

        if not math.isfinite(result):
            raise ValueError("Invalid quantity result")

        if result < 0:
            raise ValueError(
                "Component quantity cannot be negative"
            )

        if not math.isclose(
            result,
            round(result),
            rel_tol=0,
            abs_tol=1e-9,
        ):
            raise ValueError(
                "Component quantity must be a whole number"
            )

        return int(round(result))


# ─── Component requirement rule ──────────────────────────

class ComponentRule(BaseModel):

    id: str
    name: str
    description: str

    category: str
    category_id: str

    # None preserves legacy scope detection.
    # pump: execute once per applicable pump.
    # panel: execute once for the entire panel.

    scope: Optional[
        Literal["pump", "panel"]
    ] = None

    is_mandatory: bool = True
    is_enabled: bool = True

    condition: Optional[
        Union[
            NumericCondition,
            StringCondition,
            ConditionGroup,
        ]
    ] = None

    quantity_formula: QuantityFormula

    required_specs: dict[str, Any] = Field(
        default_factory=dict
    )

    notes: Optional[str] = None


# ─── Electrical parameter defaults ───────────────────────

class ElectricalDefaults(BaseModel):

    power_factor: float = Field(
        default=0.85,
        ge=0.5,
        le=1.0,
    )

    safety_factor: float = Field(
        default=1.25,
        ge=1.0,
        le=2.0,
    )

    control_voltage: int = Field(
        default=230,
        gt=0,
    )

    efficiency_ie3: float = Field(
        default=0.90,
        gt=0,
        le=1.0,
    )

    efficiency_ie5: float = Field(
        default=0.95,
        gt=0,
        le=1.0,
    )

    dol_max_kw: float = Field(
        default=7.5,
        gt=0,
    )

    star_delta_max_kw: float = Field(
        default=55.0,
        gt=0,
    )


# ─── Rule profile ────────────────────────────────────────

class RuleProfile(BaseModel):

    id: str
    name: str

    description: Optional[str] = None

    is_global: bool

    owner_uid: Optional[str] = None

    version: int = Field(
        default=1,
        ge=1,
    )

    status: Literal[
        "draft",
        "approved",
        "archived",
    ] = "draft"

    electrical_defaults: ElectricalDefaults = Field(
        default_factory=ElectricalDefaults
    )

    component_rules: list[ComponentRule] = Field(
        default_factory=list
    )

    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    published_at: Optional[datetime] = None

    published_by_uid: Optional[str] = None
    base_profile_id: Optional[str] = None


# ─── Create rule profile ─────────────────────────────────

class RuleProfileCreate(BaseModel):

    name: str = Field(
        min_length=2,
        max_length=120,
    )

    description: Optional[str] = None
    base_profile_id: Optional[str] = None


# ─── Update rule profile ─────────────────────────────────

class RuleProfileUpdate(BaseModel):

    name: Optional[str] = Field(
        default=None,
        min_length=2,
        max_length=120,
    )

    description: Optional[str] = None

    electrical_defaults: Optional[
        ElectricalDefaults
    ] = None

    component_rules: Optional[
        list[ComponentRule]
    ] = None


# ─── Publish rule profile ────────────────────────────────

class PublishRuleRequest(BaseModel):

    notes: Optional[str] = None
