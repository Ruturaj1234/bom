"""Firestore BOM documents and immutable revision snapshots."""
from typing import Optional
from firebase_admin import firestore
from repositories.base import doc_to_dict

BOMS = 'boms'
REVISIONS_SUB = 'revisions'

class BomRepository:
    def __init__(self, db):
        self.db = db

    def _ref(self, bom_id):
        return self.db.collection(BOMS).document(bom_id)

    def create_bom(self, bom_id: str, data: dict) -> dict:
        ref = self._ref(bom_id)
        ref.set({'created_at': firestore.SERVER_TIMESTAMP, 'updated_at': firestore.SERVER_TIMESTAMP, **data})
        return doc_to_dict(ref.get())

    def get_bom(self, bom_id: str) -> Optional[dict]:
        return doc_to_dict(self._ref(bom_id).get())

    def get_bom_secure(self, bom_id: str, owner_uid: str, role: str) -> Optional[dict]:
        doc = self.get_bom(bom_id)
        return doc if doc and (role == 'admin' or doc.get('owner_uid') == owner_uid) else None

    def list_boms(self, owner_uid=None, status=None, bom_type=None, limit=50, offset_doc_id=None):
        q = self.db.collection(BOMS)
        for field, value in [('owner_uid', owner_uid), ('current_status', status), ('bom_type', bom_type)]:
            if value:
                q = q.where(field, '==', value)
        q = q.order_by('updated_at', direction=firestore.Query.DESCENDING)
        if offset_doc_id:
            snap = self._ref(offset_doc_id).get()
            if snap.exists:
                q = q.start_after(snap)
        return [doc_to_dict(d) for d in q.limit(limit).stream() if d.exists]

    def update_bom(self, bom_id, data):
        ref = self._ref(bom_id)
        if not ref.get().exists:
            return None
        ref.update({'updated_at': firestore.SERVER_TIMESTAMP, **data})
        return doc_to_dict(ref.get())

    def add_revision(self, bom_id, revision_number, data):
        ref = self._ref(bom_id).collection(REVISIONS_SUB).document(str(revision_number))
        ref.create({'created_at': firestore.SERVER_TIMESTAMP, 'revision': revision_number, **data})
        return doc_to_dict(ref.get())

    def get_revision(self, bom_id, revision_number):
        return doc_to_dict(self._ref(bom_id).collection(REVISIONS_SUB).document(str(revision_number)).get())

    def list_revisions(self, bom_id):
        docs = self._ref(bom_id).collection(REVISIONS_SUB).order_by('revision', direction=firestore.Query.DESCENDING).stream()
        return [doc_to_dict(d) for d in docs if d.exists]

    def commit_review(self, bom_id, expected_revision, uid, role, transform):
        """Atomically check permissions/version, append snapshot and update parent."""
        ref = self._ref(bom_id)
        @firestore.transactional
        def commit(tx):
            doc = ref.get(transaction=tx)
            if not doc.exists:
                raise ValueError('BOM not found.')
            bom = doc.to_dict()
            if role != 'admin' and (role != 'engineer' or bom.get('owner_uid') != uid):
                raise PermissionError('Access denied.')
            current = bom.get('current_revision', 1)
            if expected_revision != current:
                raise ValueError('BOM changed. Reload and retry.')
            old_ref = ref.collection(REVISIONS_SUB).document(str(current))
            old_doc = old_ref.get(transaction=tx)
            if not old_doc.exists:
                raise ValueError('Current revision not found.')
            old = old_doc.to_dict()
            if not old.get('calculation_snapshot'):
                raise ValueError('Calculation snapshot missing; regenerate BOM before review.')
            patch, snapshot = transform(bom, old)
            next_rev = current + 1
            new_ref = ref.collection(REVISIONS_SUB).document(str(next_rev))
            tx.create(new_ref, {**snapshot, 'revision': next_rev, 'created_by_uid': uid, 'created_at': firestore.SERVER_TIMESTAMP})
            tx.update(ref, {**patch, 'current_revision': next_rev, 'updated_at': firestore.SERVER_TIMESTAMP})
        commit(self.db.transaction())
        return self.get_bom(bom_id)

    def _counts(self, boms):
        counts = dict.fromkeys(['draft','under_review','approved','rejected','archived','quick','custom'], 0)
        counts['total'] = len(boms)
        for b in boms:
            for key in ('current_status','bom_type'):
                value = b.get(key)
                if value in counts:
                    counts[value] += 1
        return counts

    def count_boms_for_user(self, owner_uid):
        return self._counts(self.list_boms(owner_uid=owner_uid, limit=1000))

    def count_all_boms(self):
        return self._counts(self.list_boms(limit=10000))
