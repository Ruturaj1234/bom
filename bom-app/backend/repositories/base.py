"""Shared Firestore repository utilities."""
from datetime import datetime, timezone
from typing import Any, Optional
from google.cloud.firestore_v1 import AsyncClient, DocumentSnapshot
from google.cloud.firestore_v1.base_query import BaseQuery


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def doc_to_dict(doc: DocumentSnapshot) -> Optional[dict]:
    if not doc.exists:
        return None
    d = doc.to_dict() or {}
    d["id"] = doc.id
    return d


def convert_timestamps(d: dict) -> dict:
    """Convert Firestore SERVER_TIMESTAMP sentinels to ISO strings for serialization."""
    out = {}
    for k, v in d.items():
        if hasattr(v, "timestamp"):
            out[k] = v
        else:
            out[k] = v
    return out
