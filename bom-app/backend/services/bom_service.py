
"""
BOM generation and management service.
Orchestrates: rule loading → calculations → product matching
→ BOM assembly → persistence.
"""

import logging
import copy
import json
import uuid
from datetime import datetime, timezone
from typing import Optional

from engine.bom_generator import assemble_bom, run_calculations
from ml.recommender import match_requirements_to_products, _evaluate_compatibility
from ml.embeddings import refresh_catalogue_embeddings, model_version

from repositories.bom_repo import BomRepository
from repositories.product_repo import ProductRepository
from repositories.rules_repo import RulesRepository
from repositories.user_repo import UserRepository

from schemas.bom import (
    BomGenerationResult,
    CustomBomInput,
    QuickBomInput,
)

from schemas.rules import RuleProfile

logger = logging.getLogger(__name__)


class BomService:

    def __init__(self, db):
        self.db = db
        self.bom_repo = BomRepository(db)
        self.product_repo = ProductRepository(db)
        self.rules_repo = RulesRepository(db)
        self.user_repo = UserRepository(db)

    # ─── Rule Profiles ─────────────────────────────────────

    def _load_global_rule_profile(self) -> RuleProfile:

        profile_dict = self.rules_repo.get_active_global_profile()

        if not profile_dict:
            raise ValueError(
                "No active global rule profile found. "
                "An administrator must publish a rule profile "
                "before Quick BOM generation."
            )

        return RuleProfile(**profile_dict)

    def _load_personal_rule_profile(
        self,
        profile_id: str,
        owner_uid: str,
    ) -> RuleProfile:

        profile_dict = self.rules_repo.get_personal_profile(
            profile_id,
            owner_uid,
        )

        if not profile_dict:
            raise ValueError(
                f"Personal rule profile '{profile_id}' "
                "not found or not owned by this user."
            )

        return RuleProfile(**profile_dict)

    # ─── Category Mapping ──────────────────────────────────

    def _load_category_names(self) -> dict[str, str]:
        """
        Load category names independently of product availability.

        This ensures missing products also display readable
        category names instead of Firestore document IDs.
        """

        categories = self.product_repo.get_all_categories(
            active_only=False
        )

        return {
            category["id"]: category["name"]
            for category in categories
            if category.get("id") and category.get("name")
        }

    # ─── Product Catalogue ─────────────────────────────────

    def _prefetch_products(
        self,
        requirements: list,
        category_names: Optional[dict[str, str]] = None,
    ) -> dict[str, list[dict]]:

        category_ids = sorted({
            req.category_id
            for req in requirements
        })

        raw = self.product_repo.get_products_by_categories(
            category_ids
        )

        manufacturers = {
            m["id"]: m["name"]
            for m in self.product_repo.get_all_manufacturers()
            if m.get("id") and m.get("name")
        }

        if category_names is None:
            category_names = self._load_category_names()

        enriched: dict[str, list[dict]] = {}

        for cid in category_ids:

            enriched[cid] = []

            for product in raw.get(cid, []):

                product = dict(product)

                product["manufacturer_name"] = manufacturers.get(
                    product.get("manufacturer_id", ""),
                    "",
                )

                product["category_name"] = category_names.get(
                    cid,
                    cid,
                )

                enriched[cid].append(product)

        all_products = [
            product
            for products in enriched.values()
            for product in products
        ]

        refresh_catalogue_embeddings(all_products)

        logger.info(
            "Loaded %s products across %s required categories.",
            len(all_products),
            len(category_ids),
        )

        return enriched

    # ─── Quick BOM ─────────────────────────────────────────

    def generate_quick_bom(
        self,
        bom_input: QuickBomInput,
        owner_uid: str,
        owner_name: str,
    ) -> BomGenerationResult:

        rule_profile = self._load_global_rule_profile()

        return self._generate_bom(
            bom_input=bom_input,
            rule_profile=rule_profile,
            owner_uid=owner_uid,
            owner_name=owner_name,
            bom_type="quick",
        )

    # ─── Custom BOM ────────────────────────────────────────

    def generate_custom_bom(
        self,
        bom_input: CustomBomInput,
        owner_uid: str,
        owner_name: str,
    ) -> BomGenerationResult:

        if bom_input.rule_profile_id:

            rule_profile = self._load_personal_rule_profile(
                bom_input.rule_profile_id,
                owner_uid,
            )

        else:

            rule_profile = self._load_global_rule_profile()

        if rule_profile.status == "archived" or not rule_profile.component_rules:
            raise ValueError("Select a non-archived profile containing rules.")
        if bom_input.additional_requirements and bom_input.additional_requirements.strip():
            raise ValueError("Review AI proposals and apply them to structured fields before generating.")
        if bom_input.control_voltage <= 0 or bom_input.supply_voltage <= 0:
            raise ValueError("Voltages must be positive.")
        simultaneous = bom_input.max_simultaneous_pumps
        if simultaneous is not None and not 1 <= simultaneous <= len(bom_input.pumps):
            raise ValueError("Invalid maximum simultaneous pump count.")
        if rule_profile.electrical_defaults.star_delta_max_kw < rule_profile.electrical_defaults.dol_max_kw:
            raise ValueError("Invalid starter thresholds.")
        ids = [r.id for r in rule_profile.component_rules]
        if len(ids) != len(set(ids)):
            raise ValueError("Duplicate rule IDs.")
        if any(r.is_mandatory and not r.is_enabled for r in rule_profile.component_rules):
            raise ValueError("Mandatory rules must remain enabled.")
        if not rule_profile.is_global:
            base = self.rules_repo.get_global_profile(rule_profile.base_profile_id) if rule_profile.base_profile_id else None
            base = base or self.rules_repo.get_active_global_profile()
            if base:
                required = {r["id"] for r in base.get("component_rules", []) if r.get("is_mandatory") and r.get("is_enabled")}
                actual = {r.id for r in rule_profile.component_rules if r.is_mandatory and r.is_enabled}
                if required - actual:
                    raise ValueError("Personal profile removes mandatory base rules.")
        return self._generate_bom(
            bom_input=bom_input, rule_profile=rule_profile,
            owner_uid=owner_uid, owner_name=owner_name, bom_type="custom",
        )

    # ─── Shared BOM Generation Pipeline ────────────────────

    def _generate_bom(
        self,
        bom_input: QuickBomInput | CustomBomInput,
        rule_profile: RuleProfile,
        owner_uid: str,
        owner_name: str,
        bom_type: str,
    ) -> BomGenerationResult:

        logger.info(
            "Generating %s BOM using rule profile %s v%s",
            bom_type,
            rule_profile.id,
            rule_profile.version,
        )

        # Step 1: Run electrical calculations and rules

        panel_calc, requirements, unresolved = run_calculations(
            bom_input,
            rule_profile,
        )

        if isinstance(bom_input, CustomBomInput):
            if unresolved:
                raise ValueError("Invalid custom engineering rules: " + "; ".join(str(x.get("error", x)) for x in unresolved))
            if not requirements:
                raise ValueError("No component requirements generated.")
            active_categories = {c["id"] for c in self.product_repo.get_all_categories()}
            active_manufacturers = {m["id"] for m in self.product_repo.get_all_manufacturers()}
            for category, manufacturer in bom_input.preferred_manufacturers.items():
                if category not in active_categories or manufacturer not in active_manufacturers:
                    raise ValueError("Unknown or inactive manufacturer preference.")
            for category, quantity in bom_input.spare_quantities.items():
                if not 1 <= quantity <= 1000:
                    raise ValueError("Spare quantities must be between 1 and 1000.")
                candidates = [r for r in requirements if r.category_id == category]
                if not candidates:
                    raise ValueError(f"No generated requirement for spare category {category}.")
                signatures = {json.dumps(r.required_specs, sort_keys=True) for r in candidates}
                if len(signatures) != 1 or not candidates[0].required_specs:
                    raise ValueError(f"Ambiguous or unspecified spare category {category}; use a specific personal rule instead.")
                spare = copy.deepcopy(candidates[0])
                spare.quantity = quantity
                spare.description = "Spare — " + spare.description
                spare.is_mandatory = True
                requirements.append(spare)
            panel_calc.warnings.append("Custom parameters and personal engineering rules require qualified engineering review.")

        # Step 2: Load category names independently

        category_names = self._load_category_names()

        # Step 3: Fetch latest active products from Firebase

        catalogue = self._prefetch_products(
            requirements=requirements,
            category_names=category_names,
        )

        # Step 4: Prepare requirements for product matching

        req_dicts = [
            {
                "category_id": requirement.category_id,
                "description": requirement.description,
                "required_specs": requirement.required_specs,
            }
            for requirement in requirements
        ]

        # Step 5: Match requirements against catalogue

        matched = match_requirements_to_products(
            requirements=req_dicts,
            catalogue_by_category=catalogue,
            manufacturer_preferences=(
                bom_input.preferred_manufacturers
            ),
        )

        # Step 6: Assemble BOM

        current_model_version = model_version()

        line_items, final_unresolved = assemble_bom(
            requirements=requirements,
            matched_products=matched,
            panel_calc=panel_calc,
            unresolved=unresolved,
            rule_profile=rule_profile,
            ml_model_version=current_model_version,
            category_names=category_names,
        )

        # Step 7: Apply actual category names to every BOM row

        for line_item in line_items:

            line_item.category_name = category_names.get(
                line_item.category_id,
                line_item.category_name or line_item.category_id,
            )

        # Step 8: Enrich unresolved requirements

        enriched_unresolved = []

        for requirement in final_unresolved:

            requirement = dict(requirement)

            category_id = requirement.get("category_id")

            if category_id:

                requirement["category_name"] = category_names.get(
                    category_id,
                    requirement.get("category_name") or category_id,
                )

            enriched_unresolved.append(requirement)

        # Step 9: Log matching statistics

        matched_count = sum(
            item.status == "matched"
            for item in line_items
        )

        missing_count = sum(
            item.status == "missing"
            for item in line_items
        )

        unverified_count = sum(
            item.status == "unverified"
            for item in line_items
        )

        incompatible_count = sum(
            item.status == "incompatible"
            for item in line_items
        )

        logger.info(
            "BOM result: total=%s, matched=%s, missing=%s, "
            "unverified=%s, incompatible=%s",
            len(line_items),
            matched_count,
            missing_count,
            unverified_count,
            incompatible_count,
        )

        # Step 10: Create BOM document

        bom_id = str(uuid.uuid4())

        bom_data = {
            "project_name": bom_input.project_name,
            "customer_name": bom_input.customer_name,
            "application_type": bom_input.application_type,
            "bom_type": bom_type,
            "owner_uid": owner_uid,
            "owner_name": owner_name,
            "current_revision": 1,
            "current_status": "draft",
            "input_config": bom_input.model_dump(),
        }

        self.bom_repo.create_bom(
            bom_id,
            bom_data,
        )

        # Step 11: Save initial revision

        revision_data = {
            "status": "draft",
            "created_by_uid": owner_uid,
            "calculation_snapshot": panel_calc.model_dump(),
            "line_items_snapshot": [
                item.model_dump()
                for item in line_items
            ],
            "rule_profile_id": rule_profile.id,
            "rule_profile_version": rule_profile.version,
            "notes": getattr(bom_input, "notes", None),
        }

        self.bom_repo.add_revision(
            bom_id,
            1,
            revision_data,
        )

        logger.info(
            "BOM %s generated successfully.",
            bom_id,
        )

        # Step 12: Return generation result

        return BomGenerationResult(
            bom_id=bom_id,
            calculation=panel_calc,
            line_items=line_items,
            unresolved_requirements=enriched_unresolved,
            warnings=panel_calc.warnings,
            ml_model_version=current_model_version,
            rule_profile_id=rule_profile.id,
            rule_profile_version=rule_profile.version,
        )

    # ─── BOM review and status management ──────────────────
    def edit_bom(self, bom_id, requester_uid, requester_role, expected_revision, rows, notes=None):
        """Preserve generated requirements; catalogue identity is resolved server-side."""
        bom = self.bom_repo.get_bom_secure(bom_id, requester_uid, requester_role)
        if not bom:
            raise PermissionError('BOM not found or access denied.')
        if requester_role == 'admin':
            allowed = bom.get('current_status') == 'under_review'
        else:
            allowed = requester_role == 'engineer' and bom.get('current_status') in ('draft', 'rejected')
        if not allowed:
            raise PermissionError('BOM is not editable in this status.')
        previous = self.bom_repo.get_revision(bom_id, expected_revision)
        if not previous or bom.get('current_revision') != expected_revision:
            raise ValueError('BOM changed. Reload and retry.')
        originals = {r['id']: r for r in previous.get('line_items_snapshot', [])}
        ids = [r.id for r in rows if r.id]
        if len(ids) != len(set(ids)) or any(i not in originals for i in ids):
            raise ValueError('Invalid or duplicate line IDs.')
        # Existing generated rows are protected, including previously selected optional rows.
        if any(i not in ids for i, r in originals.items() if not r.get('is_manual_entry')):
            raise ValueError('Generated requirements cannot be removed. Regenerate to change engineering rules.')
        result = []
        for index, row in enumerate(rows, 1):
            old = originals.get(row.id, {})
            category_id = old.get('category_id') or row.category_id
            if not category_id or (row.category_id and category_id != row.category_id):
                raise ValueError('Cannot change generated category.')
            if old and not old.get('is_manual_entry') and row.quantity < old.get('generated_min_quantity', old['quantity']):
                raise ValueError('Generated quantities cannot be reduced in review; regenerate instead.')
            category = self.product_repo.get_category(category_id)
            if not category or not category.get('is_active', True):
                raise ValueError('Invalid component category.')
            product = self.product_repo.get_product(row.product_id) if row.product_id else None
            if row.product_id and (not product or not product.get('is_active') or product.get('category_id') != category_id):
                raise ValueError('Select an active product in the correct category.')
            manufacturer = self.product_repo.get_manufacturer(product['manufacturer_id']) if product else None
            product_specs = product.get('specifications', []) if product else []
            compatibility = _evaluate_compatibility(product_specs, old.get('required_specs', {})) if product else None
            specs = compatibility['matched_specs'] if compatibility else {}
            changed = not old or old.get('product_id') != row.product_id or old.get('quantity') != row.quantity
            if old and product and old.get('product_id') == row.product_id:
                changed = changed or any(old.get(k) != product.get(v) for k, v in [('product_name','name'),('part_number','part_number'),('manufacturer_id','manufacturer_id'),('unit','unit')])
                if 'catalogue_specs_snapshot' in old:
                    changed = changed or old['catalogue_specs_snapshot'] != product_specs
                if old.get('status') == 'matched' and compatibility['status'] != 'compatible':
                    changed = True
            item = dict(old)
            item.update(id=row.id or str(uuid.uuid4()), sr_no=index, category_id=category_id,
                        category_name=category['name'], description=old.get('description') or row.description or category['name'],
                        required_specs=old.get('required_specs', {}), quantity=row.quantity,
                        unit=product.get('unit', 'EA') if product else old.get('unit', 'EA'),
                        product_id=row.product_id, product_name=product.get('name') if product else None,
                        manufacturer_id=product.get('manufacturer_id') if product else None,
                        manufacturer_name=manufacturer.get('name') if manufacturer else None,
                        part_number=product.get('part_number') if product else None,
                        is_manual_entry=old.get('is_manual_entry', not bool(old)), notes=row.notes,
                        catalogue_specs_snapshot=product_specs)
            if old and not old.get('is_manual_entry'):
                item['generated_min_quantity'] = old.get('generated_min_quantity', old['quantity'])
            if changed:
                item.update(status=('incompatible' if compatibility['status'] == 'incompatible' else 'requires_review') if product else 'missing', matched_specs=specs,
                            recommendation_score=None, recommendation_explanation=None, alternatives=[],
                            reviewed_by_uid=None, review_notes=None, reviewed_at=None)
            if compatibility and compatibility['status'] == 'incompatible':
                item.update(status='incompatible', matched_specs=specs, reviewed_by_uid=None, review_notes=None, reviewed_at=None)
            if row.verify:
                if requester_role != 'admin':
                    raise PermissionError('Only administrators can verify components.')
                if not product or not row.review_notes or not row.review_notes.strip():
                    raise ValueError('Verification requires a catalogue product and technical evidence/remarks.')
                if compatibility['status'] == 'incompatible':
                    raise ValueError('Known incompatible product cannot be verified. Select a compatible replacement.')
                # A human review is distinct from an automated ML match.
                item.update(reviewed_by_uid=requester_uid, review_notes=row.review_notes.strip(),
                            reviewed_at=datetime.now(timezone.utc),
                            matched_specs=specs, status='manual')
            result.append(item)
        if not result:
            raise ValueError('BOM must contain components.')
        def transform(parent, snapshot):
            state = parent.get('current_status')
            if not ((requester_role == 'admin' and state == 'under_review') or (requester_role == 'engineer' and state in ('draft','rejected'))):
                raise PermissionError('BOM is no longer editable.')
            return {}, {**snapshot, 'line_items_snapshot': result, 'status': state, 'notes': notes if notes is not None else snapshot.get('notes')}
        return self.bom_repo.commit_review(bom_id, expected_revision, requester_uid, requester_role, transform)

    def transition_bom_status(self, bom_id, new_status, requester_uid, requester_role, notes=None, expected_revision=None):
        bom = self.bom_repo.get_bom_secure(bom_id, requester_uid, requester_role)
        if not bom:
            raise PermissionError('BOM not found or access denied.')
        expected = expected_revision if expected_revision is not None else bom.get('current_revision', 1)
        def transform(parent, snapshot):
            current = parent.get('current_status')
            owner = parent.get('owner_uid') == requester_uid
            admin = requester_role == 'admin'
            if new_status == 'under_review':
                allowed = current in ('draft','rejected') and owner and requester_role in ('engineer','admin')
            elif new_status in ('approved','rejected'):
                allowed = admin and current == 'under_review'
            elif new_status == 'archived':
                allowed = (admin and current == 'approved') or (owner and current in ('draft','rejected'))
            else:
                allowed = False
            if not allowed:
                raise PermissionError('Transition not allowed for this role/status.')
            remark = (notes or '').strip()
            if new_status == 'rejected' and not remark:
                raise ValueError('Rejection reason is required.')
            approval_details = {}
            if new_status == 'approved':
                rows = snapshot.get('line_items_snapshot', [])
                if not rows:
                    raise ValueError('Cannot approve an empty BOM.')
                pending = [r for r in rows if not r.get('product_id') or r.get('status') not in ('matched', 'manual') or (r.get('status') == 'manual' and not (r.get('reviewed_by_uid') and r.get('review_notes')))]
                missing = [r for r in rows if not r.get('product_id') or r.get('status') == 'missing']
                incompatible = [r for r in rows if r.get('status') == 'incompatible']
                # Workflow acceptance is not individual technical verification.
                # Preserve all component statuses and record the exceptions accepted.
                approval_details = {
                    'approved_by_uid': requester_uid,
                    'approved_at': datetime.now(timezone.utc),
                    'approval_unverified_count': len(pending),
                    'approval_unverified_line_ids': [r['id'] for r in pending],
                    'approval_missing_count': len(missing),
                    'approval_incompatible_count': len(incompatible),
                    'approval_exception_line_ids': [r['id'] for r in pending],
                    'approval_scope': 'administrative_only',
                }
                remark = remark or 'Administrator accepted the BOM as a whole for workflow purposes only; component verification statuses are unchanged. Not electrical safety or procurement clearance.'
            patch = {'current_status': new_status, 'status_notes': remark or None, 'last_status_changed_by': requester_uid, **approval_details}
            if new_status == 'rejected':
                patch['rejection_reason'] = remark
            return patch, {**snapshot, 'status': new_status, 'review_action': new_status, 'review_action_notes': remark, **approval_details}
        return self.bom_repo.commit_review(bom_id, expected, requester_uid, requester_role, transform)
