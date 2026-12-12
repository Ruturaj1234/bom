"""
Tests for the rule engine condition evaluator and requirement generator.
Run with: cd backend && pytest tests/test_rule_engine.py -v
"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent.parent))

import pytest
from engine.rule_runner import _evaluate_condition, _consolidate, ComponentRequirement
from schemas.rules import NumericCondition, StringCondition, ConditionGroup, QuantityFormula


class TestConditionEvaluation:
    def test_numeric_gt_true(self):
        cond = NumericCondition(variable="motor_kw", operator="gt", value=7.5)
        assert _evaluate_condition(cond, {"motor_kw": 11.0}) is True

    def test_numeric_gt_false(self):
        cond = NumericCondition(variable="motor_kw", operator="gt", value=7.5)
        assert _evaluate_condition(cond, {"motor_kw": 5.5}) is False

    def test_numeric_lte(self):
        cond = NumericCondition(variable="motor_kw", operator="lte", value=7.5)
        assert _evaluate_condition(cond, {"motor_kw": 7.5}) is True

    def test_string_eq(self):
        cond = StringCondition(variable="application_type", operator="eq", value="Booster")
        assert _evaluate_condition(cond, {"application_type": "Booster"}) is True
        assert _evaluate_condition(cond, {"application_type": "Drain"}) is False

    def test_string_in(self):
        cond = StringCondition(variable="starter_type", operator="in", value=["DOL", "STAR_DELTA"])
        assert _evaluate_condition(cond, {"starter_type": "DOL"}) is True
        assert _evaluate_condition(cond, {"starter_type": "VFD"}) is False

    def test_missing_variable_returns_false(self):
        cond = NumericCondition(variable="nonexistent", operator="gt", value=0)
        assert _evaluate_condition(cond, {}) is False

    def test_and_group_all_true(self):
        group = ConditionGroup(type="group", logic="AND", conditions=[
            NumericCondition(variable="motor_kw", operator="gt", value=7.5),
            NumericCondition(variable="motor_kw", operator="lte", value=55.0),
        ])
        assert _evaluate_condition(group, {"motor_kw": 11.0}) is True

    def test_and_group_one_false(self):
        group = ConditionGroup(type="group", logic="AND", conditions=[
            NumericCondition(variable="motor_kw", operator="gt", value=7.5),
            NumericCondition(variable="motor_kw", operator="lte", value=55.0),
        ])
        assert _evaluate_condition(group, {"motor_kw": 75.0}) is False

    def test_or_group(self):
        group = ConditionGroup(type="group", logic="OR", conditions=[
            StringCondition(variable="app", operator="eq", value="Booster"),
            StringCondition(variable="app", operator="eq", value="Drain"),
        ])
        assert _evaluate_condition(group, {"app": "Drain"}) is True
        assert _evaluate_condition(group, {"app": "HVAC"}) is False

    def test_nested_group(self):
        inner = ConditionGroup(type="group", logic="AND", conditions=[
            NumericCondition(variable="motor_kw", operator="gt", value=7.5),
        ])
        outer = ConditionGroup(type="group", logic="OR", conditions=[
            StringCondition(variable="app", operator="eq", value="Booster"),
            inner,
        ])
        assert _evaluate_condition(outer, {"app": "Drain", "motor_kw": 11.0}) is True


class TestQuantityFormula:
    def test_fixed_quantity(self):
        f = QuantityFormula(base_multiplier=0, variable=None, constant=1)
        assert f.evaluate({"pump_count": 3}) == 1

    def test_pump_count_multiplied(self):
        f = QuantityFormula(base_multiplier=20, variable="pump_count", constant=20)
        assert f.evaluate({"pump_count": 2}) == 60   # 20*2 + 20

    def test_negative_clamped_to_zero(self):
        f = QuantityFormula(base_multiplier=-5, variable="pump_count", constant=0)
        assert f.evaluate({"pump_count": 2}) == 0

    def test_missing_variable(self):
        f = QuantityFormula(base_multiplier=1, variable="pump_count", constant=5)
        assert f.evaluate({}) == 5   # 1*0 + 5


class TestConsolidation:
    def test_merges_identical_requirements(self):
        reqs = [
            ComponentRequirement("r1", "R1", "cat-mcb", "MCB 6A", 2, {}, True),
            ComponentRequirement("r1", "R1", "cat-mcb", "MCB 6A", 3, {}, True),
        ]
        result = _consolidate(reqs)
        assert len(result) == 1
        assert result[0].quantity == 5

    def test_keeps_different_descriptions_separate(self):
        reqs = [
            ComponentRequirement("r1", "R1", "cat-mcb", "MCB 6A", 2, {}, True),
            ComponentRequirement("r2", "R2", "cat-mcb", "MCB 16A", 1, {}, True),
        ]
        result = _consolidate(reqs)
        assert len(result) == 2
