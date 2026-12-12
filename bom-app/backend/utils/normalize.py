"""Text normalization utilities."""
import re


def normalize_product_name(name: str) -> str:
    """Lowercase, collapse whitespace, strip punctuation for search matching."""
    name = name.lower().strip()
    name = re.sub(r"[^\w\s]", " ", name)
    name = re.sub(r"\s+", " ", name).strip()
    return name


def extract_current_rating(text: str) -> float | None:
    """Extract the first numeric ampere rating from product name text."""
    patterns = [
        r"(\d+(?:\.\d+)?)\s*a\b",    # e.g. "16A", "40.5 A"
        r"(\d+(?:\.\d+)?)\s*amp",
    ]
    for p in patterns:
        m = re.search(p, text, re.IGNORECASE)
        if m:
            return float(m.group(1))
    return None


def extract_kw_rating(text: str) -> float | None:
    """Extract the first kW rating from product name text."""
    m = re.search(r"(\d+(?:\.\d+)?)\s*kw\b", text, re.IGNORECASE)
    return float(m.group(1)) if m else None
