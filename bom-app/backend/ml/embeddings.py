
"""
Sentence Transformer embedding management.

Loads the model once and caches product embeddings.
Recomputes embeddings when catalogue content changes.
"""

import hashlib
import logging
import time
from threading import RLock
from typing import Optional

import numpy as np

logger = logging.getLogger(__name__)

_model = None
_model_name = ""

_catalogue_embeddings: dict = {}
_catalogue_version_hash: Optional[str] = None

_lock = RLock()


def load_model(model_name: str) -> None:

    global _model, _model_name

    with _lock:

        if _model is not None:
            return

        try:
            from sentence_transformers import SentenceTransformer

            logger.info(
                "Loading embedding model: %s",
                model_name,
            )

            start = time.time()

            _model = SentenceTransformer(model_name)
            _model_name = model_name

            logger.info(
                "Embedding model loaded in %.2fs",
                time.time() - start,
            )

        except Exception as exc:

            logger.error(
                "Model loading failed: %s",
                exc,
            )

            _model = None
            _model_name = ""


def get_model():
    return _model


def embed_text(text: str) -> Optional[np.ndarray]:

    if _model is None:
        return None

    try:

        with _lock:

            return _model.encode(
                str(text or ""),
                convert_to_numpy=True,
                normalize_embeddings=True,
            )

    except Exception:

        logger.exception("Text embedding failed")
        return None


def embed_batch(
    texts: list[str],
) -> Optional[np.ndarray]:

    if _model is None:
        return None

    if not texts:
        return np.array([])

    try:

        with _lock:

            return _model.encode(
                texts,
                convert_to_numpy=True,
                normalize_embeddings=True,
                batch_size=64,
            )

    except Exception:

        logger.exception("Batch embedding failed")
        return None


def build_product_text(product: dict) -> str:

    parts = []

    for field in (
        "name",
        "category_name",
        "manufacturer_name",
        "description",
        "part_number",
    ):

        value = product.get(field)

        if value:
            parts.append(str(value))

    specs = product.get("specifications") or []

    for spec in specs:

        if not isinstance(spec, dict):
            continue

        key = spec.get("key")
        value = spec.get("value")
        unit = spec.get("unit") or ""

        if key and value is not None:

            parts.append(
                f"{key}: {value} {unit}".strip()
            )

    return " | ".join(parts)


def _product_hash(product: dict) -> str:

    content = (
        str(product.get("id", ""))
        + "|"
        + build_product_text(product)
        + "|"
        + str(product.get("updated_at", ""))
        + "|"
        + _model_name
    )

    return hashlib.sha256(
        content.encode("utf-8")
    ).hexdigest()


def refresh_catalogue_embeddings(
    products: list[dict],
    force: bool = False,
) -> None:

    global _catalogue_embeddings
    global _catalogue_version_hash

    if _model is None:

        logger.warning(
            "ML model unavailable. "
            "Using structured ranking fallback."
        )

        return

    with _lock:

        products = [
            p for p in products
            if p.get("id")
            and p.get("is_active", True)
        ]

        product_hashes = {
            p["id"]: _product_hash(p)
            for p in products
        }

        version_input = "|".join(
            sorted(product_hashes.values())
        )

        new_hash = hashlib.sha256(
            version_input.encode("utf-8")
        ).hexdigest()

        if (
            not force
            and new_hash == _catalogue_version_hash
        ):
            return

        new_embeddings = {}

        texts = []
        pending = []

        for product in products:

            pid = product["id"]
            phash = product_hashes[pid]

            cached = _catalogue_embeddings.get(pid)

            if (
                not force
                and cached
                and cached["hash"] == phash
            ):

                new_embeddings[pid] = cached

            else:

                texts.append(
                    build_product_text(product)
                )

                pending.append((pid, phash))

        if texts:

            vectors = embed_batch(texts)

            if vectors is None:

                logger.warning(
                    "Embedding refresh failed."
                )

                return

            for i, (pid, phash) in enumerate(pending):

                new_embeddings[pid] = {
                    "vector": vectors[i],
                    "hash": phash,
                }

        _catalogue_embeddings = new_embeddings
        _catalogue_version_hash = new_hash

        logger.info(
            "Catalogue cache updated: "
            "%s products, %s recomputed",
            len(new_embeddings),
            len(pending),
        )


def get_product_embedding(
    product_id: str,
) -> Optional[np.ndarray]:

    with _lock:

        entry = _catalogue_embeddings.get(product_id)

        if entry is None:
            return None

        return entry["vector"]


def cosine_similarity_batch(
    query_vec: np.ndarray,
    product_ids: list[str],
) -> np.ndarray:

    result = np.zeros(
        len(product_ids),
        dtype=float,
    )

    for index, pid in enumerate(product_ids):

        vector = get_product_embedding(pid)

        if vector is None:
            continue

        denominator = (
            np.linalg.norm(vector)
            * np.linalg.norm(query_vec)
        )

        if denominator <= 0:
            continue

        similarity = float(
            np.dot(vector, query_vec)
            / denominator
        )

        # Negative similarity receives zero ranking credit.
        result[index] = np.clip(
            similarity,
            0.0,
            1.0,
        )

    return result


def model_version() -> str:

    return _model_name or "none"


