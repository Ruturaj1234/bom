"""Firestore repository for user profiles."""
import logging
from typing import Optional

from firebase_admin import firestore
from repositories.base import doc_to_dict

logger = logging.getLogger(__name__)

USERS = "users"
AUDIT_LOGS = "auditLogs"


class UserRepository:
    def __init__(self, db):
        self.db = db

    def get_user(self, uid: str) -> Optional[dict]:
        return doc_to_dict(self.db.collection(USERS).document(uid).get())

    def create_user(self, uid: str, data: dict) -> dict:
        ref = self.db.collection(USERS).document(uid)
        ref.set({
            "created_at": firestore.SERVER_TIMESTAMP,
            "updated_at": firestore.SERVER_TIMESTAMP,
            "is_active": True,
            **data,
        })
        return doc_to_dict(ref.get())

    def update_user(self, uid: str, data: dict) -> Optional[dict]:
        ref = self.db.collection(USERS).document(uid)
        if not ref.get().exists:
            return None
        ref.update({"updated_at": firestore.SERVER_TIMESTAMP, **data})
        return doc_to_dict(ref.get())

    def list_users(
        self,
        role: Optional[str] = None,
        active_only: bool = False,
        limit: int = 100,
    ) -> list[dict]:
        q = self.db.collection(USERS)
        if role:
            q = q.where("role", "==", role)
        if active_only:
            q = q.where("is_active", "==", True)
        return [doc_to_dict(d) for d in q.limit(limit).stream() if d.exists]

    def set_user_active(self, uid: str, is_active: bool) -> bool:
        ref = self.db.collection(USERS).document(uid)
        if not ref.get().exists:
            return False
        ref.update({"is_active": is_active, "updated_at": firestore.SERVER_TIMESTAMP})
        return True

    # ─── Audit log ────────────────────────────────────────────────────────────

    def write_audit_log(self, data: dict) -> None:
        try:
            self.db.collection(AUDIT_LOGS).add({
                "created_at": firestore.SERVER_TIMESTAMP,
                **data,
            })
        except Exception as exc:
            logger.error("Failed to write audit log: %s", exc)
