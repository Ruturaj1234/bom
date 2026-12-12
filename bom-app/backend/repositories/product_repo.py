"""Firestore repository for manufacturers, categories, and products."""
import logging
from datetime import datetime, timezone
from typing import Optional

from firebase_admin import firestore
from repositories.base import doc_to_dict, now_utc

logger = logging.getLogger(__name__)

MANUFACTURERS = "manufacturers"
CATEGORIES = "categories"
PRODUCTS = "products"
PRODUCT_REQUESTS = "productRequests"


class ProductRepository:
    def __init__(self, db):
        self.db = db

    # ─── Manufacturers ────────────────────────────────────────────────────────

    def get_all_manufacturers(self, active_only: bool = True) -> list[dict]:
        q = self.db.collection(MANUFACTURERS)
        if active_only:
            q = q.where("is_active", "==", True)
        return [doc_to_dict(d) for d in q.stream() if d.exists]

    def get_manufacturer(self, manufacturer_id: str) -> Optional[dict]:
        return doc_to_dict(self.db.collection(MANUFACTURERS).document(manufacturer_id).get())

    def upsert_manufacturer(self, manufacturer_id: str, data: dict) -> dict:
        ref = self.db.collection(MANUFACTURERS).document(manufacturer_id)
        existing = ref.get()
        if existing.exists:
            ref.update({"updated_at": firestore.SERVER_TIMESTAMP, **data})
        else:
            ref.set({
                "is_active": True,
                "created_at": firestore.SERVER_TIMESTAMP,
                "updated_at": firestore.SERVER_TIMESTAMP,
                **data,
            })
        return doc_to_dict(ref.get())

    # ─── Categories ───────────────────────────────────────────────────────────

    def get_all_categories(self, active_only: bool = True) -> list[dict]:
        q = self.db.collection(CATEGORIES)
        if active_only:
            q = q.where("is_active", "==", True)
        return [doc_to_dict(d) for d in q.stream() if d.exists]

    def get_category(self, category_id: str) -> Optional[dict]:
        return doc_to_dict(self.db.collection(CATEGORIES).document(category_id).get())

    def get_category_by_name(self, name: str) -> Optional[dict]:
        docs = (
            self.db.collection(CATEGORIES)
            .where("name", "==", name)
            .limit(1)
            .stream()
        )
        for doc in docs:
            return doc_to_dict(doc)
        return None

    def upsert_category(self, category_id: str, data: dict) -> dict:
        ref = self.db.collection(CATEGORIES).document(category_id)
        existing = ref.get()
        if existing.exists:
            ref.update({"updated_at": firestore.SERVER_TIMESTAMP, **data})
        else:
            ref.set({
                "is_active": True,
                "created_at": firestore.SERVER_TIMESTAMP,
                "updated_at": firestore.SERVER_TIMESTAMP,
                **data,
            })
        return doc_to_dict(ref.get())

    # ─── Products ─────────────────────────────────────────────────────────────

    def get_product(self, product_id: str) -> Optional[dict]:
        return doc_to_dict(self.db.collection(PRODUCTS).document(product_id).get())

    def get_products_by_category(
        self,
        category_id: str,
        active_only: bool = True,
        manufacturer_id: Optional[str] = None,
    ) -> list[dict]:
        q = self.db.collection(PRODUCTS).where("category_id", "==", category_id)
        if active_only:
            q = q.where("is_active", "==", True)
        if manufacturer_id:
            q = q.where("manufacturer_id", "==", manufacturer_id)
        return [doc_to_dict(d) for d in q.stream() if d.exists]

    def get_products_by_categories(
        self,
        category_ids: list[str],
        active_only: bool = True,
    ) -> dict[str, list[dict]]:
        """Batch-fetch products for multiple categories, grouped by category_id."""
        result: dict[str, list[dict]] = {cid: [] for cid in category_ids}
        for cid in category_ids:
            result[cid] = self.get_products_by_category(cid, active_only=active_only)
        return result

    def get_all_products(self, active_only: bool = True) -> list[dict]:
        q = self.db.collection(PRODUCTS)
        if active_only:
            q = q.where("is_active", "==", True)
        return [doc_to_dict(d) for d in q.stream() if d.exists]

    def search_products(
        self,
        name_query: Optional[str] = None,
        category_id: Optional[str] = None,
        manufacturer_id: Optional[str] = None,
        active_only: bool = True,
        limit: int = 50,
    ) -> list[dict]:
        q = self.db.collection(PRODUCTS)
        if active_only:
            q = q.where("is_active", "==", True)
        if category_id:
            q = q.where("category_id", "==", category_id)
        if manufacturer_id:
            q = q.where("manufacturer_id", "==", manufacturer_id)
        docs = [doc_to_dict(d) for d in q.limit(limit * 3).stream() if d.exists]

        # Simple substring filter on normalized name (Firestore doesn't support full-text)
        if name_query:
            q_lower = name_query.lower()
            docs = [
                d for d in docs
                if q_lower in (d.get("normalized_name") or d.get("name", "")).lower()
            ]
        return docs[:limit]

    def create_product(self, product_id: str, data: dict) -> dict:
        ref = self.db.collection(PRODUCTS).document(product_id)
        ref.set({
            "is_active": True,
            "created_at": firestore.SERVER_TIMESTAMP,
            "updated_at": firestore.SERVER_TIMESTAMP,
            **data,
        })
        return doc_to_dict(ref.get())

    def update_product(self, product_id: str, data: dict) -> Optional[dict]:
        ref = self.db.collection(PRODUCTS).document(product_id)
        if not ref.get().exists:
            return None
        ref.update({"updated_at": firestore.SERVER_TIMESTAMP, **data})
        return doc_to_dict(ref.get())

    def deactivate_product(self, product_id: str) -> bool:
        ref = self.db.collection(PRODUCTS).document(product_id)
        if not ref.get().exists:
            return False
        ref.update({"is_active": False, "updated_at": firestore.SERVER_TIMESTAMP})
        return True

    # ─── Product Requests ─────────────────────────────────────────────────────

    def create_product_request(self, request_id: str, data: dict) -> dict:
        ref = self.db.collection(PRODUCT_REQUESTS).document(request_id)
        ref.set({
            "status": "pending",
            "created_at": firestore.SERVER_TIMESTAMP,
            **data,
        })
        return doc_to_dict(ref.get())

    def get_product_requests(
        self,
        requester_uid: Optional[str] = None,
        status: Optional[str] = None,
        limit: int = 50,
    ) -> list[dict]:
        q = self.db.collection(PRODUCT_REQUESTS)
        if requester_uid:
            q = q.where("requester_uid", "==", requester_uid)
        if status:
            q = q.where("status", "==", status)
        return [doc_to_dict(d) for d in q.limit(limit).stream() if d.exists]

    def update_product_request_status(
        self, request_id: str, status: str, reviewer_uid: str, notes: Optional[str] = None
    ) -> Optional[dict]:
        ref = self.db.collection(PRODUCT_REQUESTS).document(request_id)
        if not ref.get().exists:
            return None
        update_data = {
            "status": status,
            "reviewer_uid": reviewer_uid,
            "reviewed_at": firestore.SERVER_TIMESTAMP,
        }
        if notes:
            update_data["reviewer_notes"] = notes
        ref.update(update_data)
        return doc_to_dict(ref.get())
