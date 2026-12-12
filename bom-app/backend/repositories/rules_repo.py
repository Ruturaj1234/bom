"""Firestore repository for global and personal rule profiles."""
import logging
from typing import Optional

from firebase_admin import firestore
from repositories.base import doc_to_dict

logger = logging.getLogger(__name__)

GLOBAL_RULES = "globalRuleProfiles"
PERSONAL_RULES = "personalRuleProfiles"


class RulesRepository:
    def __init__(self, db):
        self.db = db

    # ─── Global profiles ─────────────────────────────────────────────────────

    def get_active_global_profile(self) -> Optional[dict]:
        """Return the currently active (approved, latest version) global profile."""
        docs = (
            self.db.collection(GLOBAL_RULES)
            .where("status", "==", "approved")
            .order_by("version", direction=firestore.Query.DESCENDING)
            .limit(1)
            .stream()
        )
        for doc in docs:
            return doc_to_dict(doc)
        return None

    def get_global_profile(self, profile_id: str) -> Optional[dict]:
        return doc_to_dict(
            self.db.collection(GLOBAL_RULES).document(profile_id).get()
        )

    def list_global_profiles(self, include_archived: bool = False) -> list[dict]:
        q = self.db.collection(GLOBAL_RULES)
        if not include_archived:
            q = q.where("status", "in", ["draft", "approved"])
        docs = q.order_by("version", direction=firestore.Query.DESCENDING).stream()
        return [doc_to_dict(d) for d in docs if d.exists]

    def create_global_profile(self, profile_id: str, data: dict) -> dict:
        ref = self.db.collection(GLOBAL_RULES).document(profile_id)
        ref.set({
            "is_global": True,
            "status": "draft",
            "created_at": firestore.SERVER_TIMESTAMP,
            "updated_at": firestore.SERVER_TIMESTAMP,
            **data,
        })
        return doc_to_dict(ref.get())

    def update_global_profile(self, profile_id: str, data: dict) -> Optional[dict]:
        ref = self.db.collection(GLOBAL_RULES).document(profile_id)
        if not ref.get().exists:
            return None
        ref.update({"updated_at": firestore.SERVER_TIMESTAMP, **data})
        return doc_to_dict(ref.get())

    def publish_global_profile(
        self, profile_id: str, published_by_uid: str, notes: Optional[str] = None
    ) -> Optional[dict]:
        ref = self.db.collection(GLOBAL_RULES).document(profile_id)
        doc = ref.get()
        if not doc.exists:
            return None
        update = {
            "status": "approved",
            "published_at": firestore.SERVER_TIMESTAMP,
            "published_by_uid": published_by_uid,
            "updated_at": firestore.SERVER_TIMESTAMP,
        }
        if notes:
            update["publish_notes"] = notes
        ref.update(update)
        return doc_to_dict(ref.get())

    def archive_global_profile(self, profile_id: str) -> bool:
        ref = self.db.collection(GLOBAL_RULES).document(profile_id)
        if not ref.get().exists:
            return False
        ref.update({"status": "archived", "updated_at": firestore.SERVER_TIMESTAMP})
        return True

    # ─── Personal profiles ───────────────────────────────────────────────────

    def get_personal_profiles(self, owner_uid: str) -> list[dict]:
        docs = (
            self.db.collection(PERSONAL_RULES)
            .where("owner_uid", "==", owner_uid)
            .order_by("updated_at", direction=firestore.Query.DESCENDING)
            .stream()
        )
        return [doc_to_dict(d) for d in docs if d.exists]

    def get_personal_profile(self, profile_id: str, owner_uid: str) -> Optional[dict]:
        doc = doc_to_dict(
            self.db.collection(PERSONAL_RULES).document(profile_id).get()
        )
        if doc and doc.get("owner_uid") != owner_uid:
            return None   # ownership check
        return doc

    def get_personal_profile_by_id(self, profile_id: str) -> Optional[dict]:
        """Admin use only — no ownership check."""
        return doc_to_dict(
            self.db.collection(PERSONAL_RULES).document(profile_id).get()
        )

    def create_personal_profile(self, profile_id: str, data: dict) -> dict:
        ref = self.db.collection(PERSONAL_RULES).document(profile_id)
        ref.set({
            "is_global": False,
            "status": "draft",
            "version": 1,
            "created_at": firestore.SERVER_TIMESTAMP,
            "updated_at": firestore.SERVER_TIMESTAMP,
            **data,
        })
        return doc_to_dict(ref.get())

    def update_personal_profile(
        self, profile_id: str, owner_uid: str, data: dict
    ) -> Optional[dict]:
        ref = self.db.collection(PERSONAL_RULES).document(profile_id)
        doc = ref.get()
        if not doc.exists:
            return None
        existing = doc.to_dict() or {}
        if existing.get("owner_uid") != owner_uid:
            return None   # ownership check
        ref.update({"updated_at": firestore.SERVER_TIMESTAMP, **data})
        return doc_to_dict(ref.get())

    def delete_personal_profile(self, profile_id: str, owner_uid: str) -> bool:
        ref = self.db.collection(PERSONAL_RULES).document(profile_id)
        doc = ref.get()
        if not doc.exists:
            return False
        if (doc.to_dict() or {}).get("owner_uid") != owner_uid:
            return False
        ref.delete()
        return True
