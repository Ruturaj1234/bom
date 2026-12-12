"""
Tests for electrical calculation functions.
Run with: cd backend && pytest tests/test_calculations.py -v
"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent.parent))

import math
import pytest
from engine.calculations import (
    calculate_motor_flc,
    calculate_feeder_protection,
    calculate_panel_level,
    next_standard_rating,
    select_starter_type,
    get_enclosure_ip,
    apply_nameplate_current,
    STANDARD_RATINGS_A,
)


class TestFLCCalculation:
    def test_basic_flc_formula(self):
        """FLC = P / (√3 × V × PF × η)"""
        result = calculate_motor_flc(5.5, 415, "IE3", power_factor=0.85)
        expected = (5500) / (math.sqrt(3) * 415 * 0.85 * 0.90)
        assert abs(result.calculated_flc_a - expected) < 0.01

    def test_ie3_efficiency_default(self):
        result = calculate_motor_flc(7.5, 415, "IE3")
        assert result.efficiency_used == 0.90

    def test_ie5_efficiency_default(self):
        result = calculate_motor_flc(7.5, 415, "IE5")
        assert result.efficiency_used == 0.95

    def test_explicit_efficiency_overrides_class(self):
        result = calculate_motor_flc(11.0, 415, "IE3", efficiency_pct=93.0)
        assert result.efficiency_used == 0.93
        assert any("93.0%" in a for a in result.assumptions)

    def test_unknown_efficiency_class_falls_back(self):
        result = calculate_motor_flc(5.5, 415, "IE7")
        assert result.efficiency_used == 0.90
        assert len(result.warnings) > 0

    def test_negative_power_raises(self):
        with pytest.raises(ValueError, match="positive"):
            calculate_motor_flc(-1, 415, "IE3")

    def test_zero_voltage_raises(self):
        with pytest.raises(ValueError):
            calculate_motor_flc(5.5, 0, "IE3")

    def test_flc_increases_with_power(self):
        r1 = calculate_motor_flc(5.5, 415, "IE3")
        r2 = calculate_motor_flc(11.0, 415, "IE3")
        assert r2.calculated_flc_a > r1.calculated_flc_a

    def test_flc_decreases_with_voltage(self):
        r_415 = calculate_motor_flc(5.5, 415, "IE3")
        r_690 = calculate_motor_flc(5.5, 690, "IE3")
        assert r_690.calculated_flc_a < r_415.calculated_flc_a

    def test_nameplate_current_overrides_flc(self):
        result = calculate_motor_flc(5.5, 415, "IE3")
        result = apply_nameplate_current(result, 10.5)
        assert result.current_used_a == 10.5
        assert result.rated_current_a == 10.5


class TestStandardRating:
    def test_exact_match(self):
        assert next_standard_rating(16.0) == 16

    def test_rounds_up(self):
        assert next_standard_rating(17.0) == 20

    def test_above_minimum(self):
        assert next_standard_rating(18.5) == 20

    def test_all_values_valid(self):
        for v in [1.0, 5.0, 15.0, 100.0, 500.0]:
            r = next_standard_rating(v)
            assert r >= v
            assert r in STANDARD_RATINGS_A


class TestFeederProtection:
    def test_safety_factor_applied(self):
        result = calculate_feeder_protection(10.0, safety_factor=1.25)
        assert result.minimum_protection_a == pytest.approx(12.5)
        assert result.selected_protection_a >= 12.5

    def test_selects_standard_rating(self):
        result = calculate_feeder_protection(10.0)
        assert result.selected_protection_a in STANDARD_RATINGS_A

    def test_larger_motor_larger_protection(self):
        r1 = calculate_feeder_protection(8.0)
        r2 = calculate_feeder_protection(16.0)
        assert r2.selected_protection_a >= r1.selected_protection_a


class TestStarterSelection:
    def test_dol_small_motor(self):
        assert select_starter_type(5.5)  == "DOL"
        assert select_starter_type(7.5)  == "DOL"

    def test_star_delta_mid_motor(self):
        assert select_starter_type(11.0) == "STAR_DELTA"
        assert select_starter_type(37.0) == "STAR_DELTA"
        assert select_starter_type(55.0) == "STAR_DELTA"

    def test_vfd_large_motor(self):
        assert select_starter_type(75.0)  == "VFD"
        assert select_starter_type(110.0) == "VFD"

    def test_custom_thresholds(self):
        assert select_starter_type(5.5, dol_max_kw=4.0) == "STAR_DELTA"
        assert select_starter_type(5.5, dol_max_kw=10.0) == "DOL"


class TestPanelLevel:
    def test_all_duty_no_standby(self):
        result = calculate_panel_level([10.0, 10.0], [], None)
        assert result.total_operating_current_a == pytest.approx(20.0)

    def test_standby_excluded(self):
        result = calculate_panel_level([10.0], [10.0], None)
        assert result.total_operating_current_a == pytest.approx(10.0)

    def test_max_simultaneous_capped(self):
        result = calculate_panel_level([10.0, 8.0, 6.0], [], max_simultaneous_pumps=2)
        # Should use top 2: 10 + 8 = 18
        assert result.total_operating_current_a == pytest.approx(18.0)

    def test_incomer_exceeds_total(self):
        result = calculate_panel_level([10.0, 10.0], [], None, safety_factor=1.25)
        assert result.main_incomer_selected_a >= 25.0

    def test_incomer_is_standard_rating(self):
        result = calculate_panel_level([10.0, 10.0], [], None)
        assert result.main_incomer_selected_a in STANDARD_RATINGS_A

    def test_max_sim_clamped_to_duty_count(self):
        result = calculate_panel_level([10.0], [], max_simultaneous_pumps=5)
        assert result.max_simultaneous_pumps == 1
        assert len(result.warnings) > 0


class TestEnclosure:
    def test_ip54(self):
        assert get_enclosure_ip("STANDARD_IP54") == "IP54"

    def test_ip65(self):
        assert get_enclosure_ip("NONSTD_IP65") == "IP65"

    def test_no_ip(self):
        assert get_enclosure_ip("STANDARD_NO_IP") == "Open"
