"""
ML-powered product recommendation.

Technical compatibility is checked before ML ranking.
Only verified catalogue specifications contribute
to technical verification.
"""

import logging
import math
import re

from typing import Any, Optional

from ml.embeddings import (
    embed_text,
    get_product_embedding,
    cosine_similarity_batch,
    refresh_catalogue_embeddings,
)

logger = logging.getLogger(__name__)


SCORE_DISCLAIMER = (
    "Recommendation score is a ranking indicator only. "
    "It is not an electrical safety or compliance rating."
)


# --------------------------------------------------
# Specification aliases
# --------------------------------------------------

SPEC_ALIASES = {
    "color": "colour",

    "no_of_poles": "poles",
    "pole_count": "poles",
    "number_of_poles": "poles",

    "coil_voltage_v": "coil_voltage",

    "rated_current_a": "current_a",
    "current_rating_a": "current_a",
    "current_rating": "current_a",
    "rated_current": "current_a",

    "voltage_v": "voltage",
    "voltage_rating": "voltage",
    "rated_voltage": "voltage",

    "breaking_capacity_ka": "breaking_capacity",

    "motor_power_kw": "motor_kw",
    "power_kw": "motor_kw",

    "wire_size_mm2": "wire_size",
    "cross_section_mm2": "wire_size",
    "conductor_size_sqmm": "wire_size",

    "min_current_a": "min_current",
    "max_current_a": "max_current",

    "current_range_min_a": "min_current",
    "current_range_max_a": "max_current",

    "output_signal_type": "output_signal",
}


MINIMUM_CAPACITY_FIELDS = {
    "breaking_capacity",
}


DEFAULT_UNITS = {
    "current_a": "a",
    "min_current": "a",
    "max_current": "a",
    "motor_current": "a",

    "voltage": "v",
    "coil_voltage": "v",

    "motor_kw": "kw",
    "rated_power_kw": "kw",
    "star_delta_motor_kw": "kw",

    "breaking_capacity": "ka",
    "wire_size": "mm2",

    "input_voltage_v": "v",
    "output_voltage_v": "v",
    "supply_voltage_v": "v",
    "supported_supply_voltage_v": "v",

    "motor_operating_voltage_v": "v",
    "control_voltage_v": "v",

    "rated_output_current_a": "a",
    "output_current_a": "a",

    "primary_current_a": "a",
    "secondary_current_a": "a",

    "frequency_hz": "hz",
    "burden_va": "va",
}


UNIT_CONVERSIONS = {
    "a": ("current", 1.0),
    "ma": ("current", 0.001),
    "ka": ("current", 1000.0),

    "v": ("voltage", 1.0),
    "kv": ("voltage", 1000.0),

    "vac": ("voltage", 1.0),
    "vdc": ("voltage", 1.0),
    "kvac": ("voltage", 1000.0),
    "kvdc": ("voltage", 1000.0),

    "w": ("power", 1.0),
    "kw": ("power", 1000.0),

    "mm": ("length", 1.0),
    "cm": ("length", 10.0),
    "m": ("length", 1000.0),

    "mm2": ("area", 1.0),
    "sqmm": ("area", 1.0),

    "hz": ("frequency", 1.0),
    "khz": ("frequency", 1000.0),

    "va": ("apparent_power", 1.0),
    "kva": ("apparent_power", 1000.0),

    "s": ("time", 1.0),
    "ms": ("time", 0.001),

    "°c": ("temperature", 1.0),
}


# --------------------------------------------------
# Normalization helpers
# --------------------------------------------------

def _normalize_key(key: str) -> str:

    key = (
        str(key)
        .strip()
        .lower()
        .replace("-", "_")
        .replace(" ", "_")
    )

    return SPEC_ALIASES.get(key, key)


def _normalize_text(value: Any) -> str:

    text = str(value).strip().casefold()

    text = (
        text.replace("–", "-")
        .replace("—", "-")
        .replace("−", "-")
    )

    text = re.sub(r"\s+", " ", text)

    return text


def _normalize_unit(unit: Any) -> str:

    return (
        str(unit or "")
        .strip()
        .lower()
        .replace(" ", "")
        .replace("²", "2")
        .replace(".", "")
    )


def _number(value: Any) -> Optional[float]:

    if isinstance(value, bool):
        return None

    try:

        result = float(value)

        if math.isfinite(result):
            return result

    except (ValueError, TypeError):
        pass

    return None


def _is_verified(spec: dict) -> bool:

    return spec.get("is_verified") is True


def _voltage_type(unit: str) -> Optional[str]:

    if unit in ("vac", "kvac"):
        return "ac"

    if unit in ("vdc", "kvdc"):
        return "dc"

    return None


def _normalize_signal(value: Any) -> str:

    return _normalize_text(value).replace(" ", "")


# --------------------------------------------------
# Unit-aware numeric comparison
# --------------------------------------------------

def _convert_values(
    product_value,
    required_value,
    product_unit,
    required_unit,
):

    pv = _number(product_value)
    rv = _number(required_value)

    if pv is None or rv is None:
        return None

    pu = _normalize_unit(product_unit)
    ru = _normalize_unit(required_unit)

    if pu == ru:
        return pv, rv

    if not pu or not ru:
        return None

    p_info = UNIT_CONVERSIONS.get(pu)
    r_info = UNIT_CONVERSIONS.get(ru)

    if not p_info or not r_info:
        return None

    if p_info[0] != r_info[0]:
        return None

    if p_info[0] == "voltage":

        product_type = _voltage_type(pu)
        required_type = _voltage_type(ru)

        if required_type:

            if product_type != required_type:
                return None

    return (
        pv * p_info[1],
        rv * r_info[1],
    )


def _compare_numeric(
    product_value,
    required_value,
    product_unit,
    required_unit,
    operator,
):

    pu = _normalize_unit(product_unit)
    ru = _normalize_unit(required_unit)

    product_type = _voltage_type(pu)
    required_type = _voltage_type(ru)

    # Explicit AC/DC mismatch.

    if (
        product_type
        and required_type
        and product_type != required_type
    ):

        return False

    values = _convert_values(
        product_value,
        required_value,
        product_unit,
        required_unit,
    )

    if values is None:
        return None

    pv, rv = values

    if operator == "eq":

        return math.isclose(
            pv,
            rv,
            rel_tol=1e-9,
            abs_tol=1e-9,
        )

    if operator == "gte":
        return pv >= rv

    if operator == "lte":
        return pv <= rv

    if operator == "gt":
        return pv > rv

    if operator == "lt":
        return pv < rv

    return None


# --------------------------------------------------
# Product specification mapping
# --------------------------------------------------

def _build_spec_map(
    product_specs: list[dict],
) -> dict:

    result = {}

    for spec in product_specs or []:

        if not isinstance(spec, dict):
            continue

        key = spec.get("key")

        if not key:
            continue

        normalized_key = _normalize_key(key)

        if normalized_key in result:

            previous = result[normalized_key]

            # Conflicting duplicate values cannot
            # establish verified compatibility.

            if (
                previous.get("value")
                != spec.get("value")
                or _normalize_unit(previous.get("unit"))
                != _normalize_unit(spec.get("unit"))
            ):

                result[normalized_key] = {
                    "key": normalized_key,
                    "value": None,
                    "is_verified": False,
                }

                continue

            if not (
                _is_verified(previous)
                and _is_verified(spec)
            ):

                result[normalized_key] = {
                    **spec,
                    "is_verified": False,
                }

                continue

        result[normalized_key] = spec

    return result


# --------------------------------------------------
# Adjustable current range check
# --------------------------------------------------

def _check_current_range(
    spec_map,
    required_value,
    required_unit,
):

    min_spec = spec_map.get("min_current")
    max_spec = spec_map.get("max_current")

    if not min_spec or not max_spec:
        return None, None, False

    lower_result = _compare_numeric(
        min_spec.get("value"),
        required_value,
        min_spec.get("unit"),
        required_unit,
        "lte",
    )

    upper_result = _compare_numeric(
        max_spec.get("value"),
        required_value,
        max_spec.get("unit"),
        required_unit,
        "gte",
    )

    if lower_result is False or upper_result is False:
        return False, None, False

    if lower_result is None or upper_result is None:
        return None, None, False

    verified = (
        _is_verified(min_spec)
        and _is_verified(max_spec)
    )

    return (
        True,
        {
            "min": min_spec.get("value"),
            "max": max_spec.get("value"),
            "min_unit": min_spec.get("unit"),
            "max_unit": max_spec.get("unit"),
        },
        verified,
    )


# Explicit voltage ranges, not inferred from descriptions or model names.
VOLTAGE_RANGE_FIELDS = {
    "coil_voltage": ("coil_voltage_min_v", "coil_voltage_max_v"),
    "control_voltage_v": ("control_voltage_min_v", "control_voltage_max_v"),
    "supported_supply_voltage_v": ("supply_voltage_min_v", "supply_voltage_max_v"),
}


def _check_voltage_range(spec_map, key, value, unit):
    lower_key, upper_key = VOLTAGE_RANGE_FIELDS[key]
    lower, upper = spec_map.get(lower_key), spec_map.get(upper_key)
    if not lower or not upper:
        return None, None, False
    # A generic voltage range cannot verify an explicit AC/DC requirement.
    lo = _compare_numeric(lower.get("value"), value, lower.get("unit"), unit, "lte")
    hi = _compare_numeric(upper.get("value"), value, upper.get("unit"), unit, "gte")
    ordered = _compare_numeric(lower.get("value"), upper.get("value"), lower.get("unit"), upper.get("unit"), "lte")
    if ordered is not True:
        return None, None, False
    if lo is False or hi is False:
        return False, None, False
    if lo is None or hi is None:
        return None, None, False
    return True, {"min": lower["value"], "max": upper["value"],
                  "min_unit": lower.get("unit"), "max_unit": upper.get("unit")}, (
        _is_verified(lower) and _is_verified(upper)
    )


# --------------------------------------------------
# Technical compatibility
# --------------------------------------------------

def _evaluate_compatibility(
    product_specs: list[dict],
    required_specs: dict[str, Any],
) -> dict:

    spec_map = _build_spec_map(product_specs)

    matched = {}
    missing = []
    mismatched = []
    unverified = []

    required_specs = required_specs or {}

    for original_key, requirement in required_specs.items():

        key = _normalize_key(original_key)

        if isinstance(requirement, dict):

            required_value = requirement.get("value")

            operator = requirement.get(
                "operator",
                "eq",
            )

            required_unit = requirement.get(
                "unit",
                DEFAULT_UNITS.get(key, ""),
            )

        else:

            required_value = requirement

            operator = (
                "gte"
                if key in MINIMUM_CAPACITY_FIELDS
                else "eq"
            )

            required_unit = DEFAULT_UNITS.get(
                key,
                "",
            )

        if required_value is None:

            missing.append(original_key)
            continue

        if (
            isinstance(required_value, str)
            and required_value.startswith("$")
        ):

            missing.append(original_key)
            continue

        # For supported voltages, a complete explicit range is stronger
        # evidence than a single nominal voltage. Never infer a range.
        if key in VOLTAGE_RANGE_FIELDS and operator in ("eq", "range_contains"):
            bounds = VOLTAGE_RANGE_FIELDS[key]
            if all(bound in spec_map for bound in bounds) or operator == "range_contains":
                valid, value, verified = _check_voltage_range(
                    spec_map, key, required_value, required_unit
                )
                if valid is False:
                    mismatched.append(original_key)
                elif valid is None:
                    missing.append(original_key)
                elif not verified:
                    unverified.append(original_key)
                else:
                    matched[original_key] = value
                continue

        # MPCB / adjustable current range.

        if operator == "range_contains":

            if key not in (
                "motor_current",
                "current_a",
                "motor_current_a",
            ):

                missing.append(original_key)
                continue

            valid, value, verified = (
                _check_current_range(
                    spec_map,
                    required_value,
                    required_unit or "a",
                )
            )

            if valid is False:

                mismatched.append(original_key)

            elif valid is None:

                missing.append(original_key)

            elif not verified:

                unverified.append(original_key)

            else:

                matched[original_key] = value

            continue

        product_spec = spec_map.get(key)

        if not product_spec:

            missing.append(original_key)
            continue

        product_value = product_spec.get("value")

        if (
            product_value is None
            or product_value == ""
        ):

            missing.append(original_key)
            continue

        product_unit = product_spec.get("unit") or ""

        valid = None

        # Boolean comparison.

        if isinstance(required_value, bool):

            if (
                operator == "eq"
                and isinstance(product_value, bool)
            ):

                valid = (
                    product_value == required_value
                )

        # Numeric comparison.

        elif _number(required_value) is not None:

            valid = _compare_numeric(
                product_value,
                required_value,
                product_unit,
                required_unit,
                operator,
            )

        # String comparison.

        elif isinstance(required_value, str):

            if (
                operator == "eq"
                and isinstance(product_value, str)
            ):

                if key == "output_signal":

                    valid = (
                        _normalize_signal(product_value)
                        == _normalize_signal(required_value)
                    )

                else:

                    valid = (
                        _normalize_text(product_value)
                        == _normalize_text(required_value)
                    )

        # Known mismatches are always rejected,
        # regardless of ML similarity.

        if valid is False:

            mismatched.append(original_key)
            continue

        if valid is None:

            missing.append(original_key)
            continue

        # Matching but unverified data must not
        # be considered technically verified.

        if not _is_verified(product_spec):

            unverified.append(original_key)
            continue

        matched[original_key] = product_value

    total = len(required_specs)

    coverage = (
        len(matched) / total
        if total
        else 0.0
    )

    if mismatched:

        status = "incompatible"

    elif (
        missing
        or unverified
        or not required_specs
    ):

        status = "unverified"

    else:

        status = "compatible"

    return {
        "status": status,

        "spec_score": coverage,

        "matched_specs": matched,

        "missing_specs": missing,

        "unverified_specs": unverified,

        "mismatched_specs": mismatched,

        "specs_verified": status == "compatible",
    }


def _spec_compatibility_score(
    product_specs: list[dict],
    required_specs: dict[str, Any],
):

    result = _evaluate_compatibility(
        product_specs,
        required_specs,
    )

    return (
        result["spec_score"],
        result["matched_specs"],
        result["mismatched_specs"],
    )


def _is_hard_incompatible(
    product_specs: list[dict],
    required_specs: dict[str, Any],
) -> bool:

    result = _evaluate_compatibility(
        product_specs,
        required_specs,
    )

    return result["status"] == "incompatible"


# --------------------------------------------------
# Semantic query generation
# --------------------------------------------------

def _build_requirement_text(
    description: str,
    required_specs: dict,
) -> str:

    parts = [str(description or "")]

    for key, spec in (required_specs or {}).items():

        if isinstance(spec, dict):

            value = spec.get("value")
            unit = spec.get("unit") or ""
            operator = spec.get("operator", "eq")

            parts.append(
                f"{key} {operator} {value} {unit}"
            )

        else:

            parts.append(
                f"{key}: {spec}"
            )

    return " | ".join(parts)


# --------------------------------------------------
# Product ranking
# --------------------------------------------------

def rank_products(
    candidate_products: list[dict],
    requirement_description: str,
    required_specs: dict[str, Any],
    preferred_manufacturer_id: Optional[str] = None,
    top_k: int = 5,
    strict_manufacturer: bool = False,
) -> list[dict]:

    if not candidate_products or top_k <= 0:
        return []

    eligible = []

    # STEP 1: Technical compatibility filtering.

    for product in candidate_products:

        if not product.get("id"):
            continue

        if not product.get("is_active", True):
            continue

        if (
            strict_manufacturer
            and preferred_manufacturer_id
            and product.get("manufacturer_id")
                != preferred_manufacturer_id
        ):

            continue

        compatibility = _evaluate_compatibility(
            product.get("specifications") or [],
            required_specs,
        )

        if compatibility["status"] == "incompatible":

            logger.debug(
                "Rejected product %s: %s",
                product.get("name"),
                compatibility["mismatched_specs"],
            )

            continue

        eligible.append(
            (product, compatibility)
        )

    if not eligible:
        return []

    # STEP 2: Semantic similarity using ML.

    query_text = _build_requirement_text(
        requirement_description,
        required_specs,
    )

    query_vec = embed_text(query_text)

    product_ids = [
        product["id"]
        for product, _ in eligible
    ]

    ml_available = (
        query_vec is not None
        and all(
            get_product_embedding(pid) is not None
            for pid in product_ids
        )
    )

    semantic_scores = [0.0] * len(eligible)

    if ml_available:

        try:

            semantic_scores = cosine_similarity_batch(
                query_vec,
                product_ids,
            )

            if len(semantic_scores) != len(eligible):

                raise ValueError(
                    "Invalid similarity result length"
                )

            if not all(
                math.isfinite(float(score))
                for score in semantic_scores
            ):

                raise ValueError(
                    "Invalid semantic score"
                )

        except Exception:

            logger.exception(
                "ML similarity failed. "
                "Using structured fallback."
            )

            ml_available = False

            semantic_scores = [0.0] * len(eligible)

    # STEP 3: Calculate combined score.

    results = []

    for index, (product, compatibility) in enumerate(
        eligible
    ):

        semantic_score = max(
            0.0,
            min(
                1.0,
                float(semantic_scores[index]),
            ),
        )

        spec_score = compatibility["spec_score"]

        manufacturer_score = (
            1.0
            if (
                preferred_manufacturer_id
                and product.get("manufacturer_id")
                    == preferred_manufacturer_id
            )
            else 0.0
        )

        if ml_available:

            combined = (
                0.40 * semantic_score
                + 0.50 * spec_score
                + 0.10 * manufacturer_score
            )

            ranking_mode = "ml"

        else:

            combined = (
                0.90 * spec_score
                + 0.10 * manufacturer_score
            )

            ranking_mode = "structured_fallback"

        combined = max(
            0.0,
            min(1.0, combined),
        )

        # STEP 4: Generate ranking explanation.

        explanation = []

        if ml_available:

            explanation.append(
                f"Semantic similarity: "
                f"{semantic_score:.0%}"
            )

        else:

            explanation.append(
                "ML unavailable; structured ranking used"
            )

        explanation.append(
            f"Verified technical spec coverage: "
            f"{spec_score:.0%}"
        )

        if compatibility["specs_verified"]:

            explanation.append(
                "All declared specifications "
                "matched and verified"
            )

        else:

            missing_specs = compatibility[
                "missing_specs"
            ]

            unverified_specs = compatibility[
                "unverified_specs"
            ]

            if missing_specs:

                explanation.append(
                    "Missing or incomparable specs: "
                    + ", ".join(missing_specs)
                )

            if unverified_specs:

                explanation.append(
                    "Catalogue verification required: "
                    + ", ".join(unverified_specs)
                )

            if not required_specs:

                explanation.append(
                    "No technical requirements declared"
                )

        if manufacturer_score:

            explanation.append(
                "Preferred manufacturer"
            )

        results.append({
            "product_id": product["id"],

            "product_name": product.get("name"),

            "manufacturer_id": product.get(
                "manufacturer_id"
            ),

            "manufacturer_name": product.get(
                "manufacturer_name"
            ),

            "part_number": product.get("part_number"),
            "unit": product.get("unit") or "EA",

            "category_id": product.get("category_id"),

            "category_name": (
                product.get("category_name") or ""
            ),

            "score": round(combined, 3),

            "semantic_score": (
                round(semantic_score, 3)
                if ml_available
                else None
            ),

            "spec_score": round(spec_score, 3),

            "manufacturer_score": manufacturer_score,

            "compatibility_status": compatibility[
                "status"
            ],

            "specs_verified": compatibility[
                "specs_verified"
            ],

            "matched_specs": compatibility[
                "matched_specs"
            ],

            "missing_specs": compatibility[
                "missing_specs"
            ],

            "unverified_specs": compatibility[
                "unverified_specs"
            ],

            "mismatched_specs": compatibility[
                "mismatched_specs"
            ],

            "ranking_mode": ranking_mode,

            "explanation": "; ".join(explanation),

            "disclaimer": SCORE_DISCLAIMER,
        })

    # STEP 5: Verified products always rank first.

    results.sort(
        key=lambda product: (
            product["compatibility_status"]
                == "compatible",
            product["spec_score"],
            product["score"],
        ),
        reverse=True,
    )

    return results[:top_k]


# --------------------------------------------------
# Match complete BOM
# --------------------------------------------------

def match_requirements_to_products(
    requirements: list[dict],
    catalogue_by_category: dict[str, list[dict]],
    manufacturer_preferences: dict[str, str],
    strict_manufacturer: bool = False,
) -> list[dict]:

    matched = []

    products = {}

    # Collect active catalogue products.

    for category_products in (
        catalogue_by_category.values()
    ):

        for product in category_products:

            if (
                product.get("id")
                and product.get("is_active", True)
            ):

                products[product["id"]] = product

    # Update cached embeddings after catalogue changes.

    try:

        refresh_catalogue_embeddings(
            list(products.values())
        )

    except Exception:

        logger.exception(
            "Catalogue embedding refresh failed"
        )

    for req in requirements:

        cat_id = req.get("category_id", "")

        candidates = [
            product
            for product in catalogue_by_category.get(
                cat_id,
                [],
            )
            if (
                product.get("category_id") == cat_id
                and product.get("is_active", True)
            )
        ]

        preferred_manufacturer = (
            manufacturer_preferences or {}
        ).get(cat_id)

        ranked = rank_products(
            candidate_products=candidates,

            requirement_description=req.get(
                "description",
                "",
            ),

            required_specs=req.get(
                "required_specs",
                {},
            ) or {},

            preferred_manufacturer_id=(
                preferred_manufacturer
            ),

            strict_manufacturer=strict_manufacturer,
        )

        if not ranked:

            reason = (
                "No active products available in category"
                if not candidates
                else "No eligible product satisfies "
                     "the declared requirements"
            )

            matched.append({
                "product_id": None,

                "compatibility_status": "incompatible",

                "specs_verified": False,

                "explanation": reason,

                "alternatives": [],
            })

            continue

        best = dict(ranked[0])

        best["alternatives"] = [
            dict(product)
            for product in ranked[1:]
        ]

        matched.append(best)

    logger.info(
        "Product matching complete: "
        "%s requirements, %s verified, "
        "%s unverified, %s missing",

        len(requirements),

        sum(
            item.get("compatibility_status")
                == "compatible"
            for item in matched
        ),

        sum(
            item.get("compatibility_status")
                == "unverified"
            for item in matched
        ),

        sum(
            not item.get("product_id")
            for item in matched
        ),
    )

    return matched

