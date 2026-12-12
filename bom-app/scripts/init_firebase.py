#!/usr/bin/env python3

"""
Firebase initialization and database seeding.

Usage:

Normal initialization:
    python ../scripts/init_firebase.py

Upload updated rules as a new draft:
    python ../scripts/init_firebase.py --update-rules
"""

import argparse
import hashlib
import json
import os
import sys

from pathlib import Path


BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
FIXTURES_DIR = Path(__file__).resolve().parent.parent / "fixtures"

sys.path.insert(0, str(BACKEND_DIR))


from dotenv import load_dotenv

load_dotenv(BACKEND_DIR / ".env")


import firebase_admin

from firebase_admin import (
    credentials,
    firestore,
    auth as firebase_auth,
)

from config import get_settings
from schemas.rules import RuleProfile


settings = get_settings()


# ─── Terminal colours ────────────────────────────────────

GREEN = "\033[92m"
YELLOW = "\033[93m"
RED = "\033[91m"
BLUE = "\033[94m"
RESET = "\033[0m"
BOLD = "\033[1m"


def ok(msg):
    print(f"  {GREEN}✔{RESET}  {msg}")


def skip(msg):
    print(f"  {YELLOW}↷{RESET}  {msg} (already exists)")


def err(msg):
    print(f"  {RED}✗{RESET}  {msg}")


def info(msg):
    print(f"  {BLUE}→{RESET}  {msg}")


def section(title):
    print(f"\n{BOLD}{title}{RESET}")


# ─── Read fixtures ───────────────────────────────────────

def read_fixture(filename):

    path = FIXTURES_DIR / filename

    if not path.exists():
        raise FileNotFoundError(
            f"Fixture not found: {path}"
        )

    return json.loads(
        path.read_text(encoding="utf-8")
    )


# ─── Firebase connection ─────────────────────────────────

def init_sdk():

    section("Connecting to Firebase")

    if settings.use_firebase_emulator:

        os.environ.setdefault(
            "FIRESTORE_EMULATOR_HOST",
            settings.firestore_emulator_host,
        )

        os.environ.setdefault(
            "FIREBASE_AUTH_EMULATOR_HOST",
            settings.firebase_auth_emulator_host,
        )

        info("Using Firebase emulators")

    else:

        os.environ.pop(
            "FIRESTORE_EMULATOR_HOST",
            None,
        )

        os.environ.pop(
            "FIREBASE_AUTH_EMULATOR_HOST",
            None,
        )

        info("Using Firebase Cloud")

    try:

        firebase_admin.get_app()
        ok("Firebase already initialized")
        return

    except ValueError:
        pass

    svc_path = Path(
        settings.firebase_service_account_path
    )

    if not svc_path.is_absolute():
        svc_path = BACKEND_DIR / svc_path

    if svc_path.exists():

        cred = credentials.Certificate(
            str(svc_path)
        )

        ok("Service account loaded")

    else:

        cred = credentials.ApplicationDefault()

        info("Using Application Default Credentials")

    opts = {}

    if settings.firebase_project_id:

        opts["projectId"] = (
            settings.firebase_project_id
        )

    firebase_admin.initialize_app(
        cred,
        opts,
    )

    ok(
        f"Firebase initialized: "
        f"{settings.firebase_project_id}"
    )


# ─── Manufacturers ───────────────────────────────────────

def seed_manufacturers(db):

    section("Seeding Manufacturers")

    data = read_fixture("manufacturers.json")

    col = db.collection("manufacturers")

    seeded = 0

    for mfg in data:

        ref = col.document(mfg["id"])

        if ref.get().exists:

            skip(mfg["name"])
            continue

        ref.set({
            "name": mfg["name"],
            "country": mfg.get("country"),
            "website": mfg.get("website"),
            "is_active": True,
            "created_at": firestore.SERVER_TIMESTAMP,
            "updated_at": firestore.SERVER_TIMESTAMP,
        })

        ok(mfg["name"])

        seeded += 1

    info(
        f"Manufacturers: {seeded} new, "
        f"{len(data) - seeded} existing"
    )

    return seeded


# ─── Categories ──────────────────────────────────────────

def seed_categories(db):

    section("Seeding Product Categories")

    data = read_fixture("categories.json")

    col = db.collection("categories")

    seeded = 0

    for cat in data:

        ref = col.document(cat["id"])

        if ref.get().exists:

            skip(cat["name"])
            continue

        ref.set({
            "name": cat["name"],
            "description": cat.get("description"),
            "parent_id": cat.get("parent_id"),
            "is_active": True,
            "created_at": firestore.SERVER_TIMESTAMP,
            "updated_at": firestore.SERVER_TIMESTAMP,
        })

        ok(cat["name"])

        seeded += 1

    info(
        f"Categories: {seeded} new, "
        f"{len(data) - seeded} existing"
    )

    return seeded


# ─── Products ────────────────────────────────────────────

def seed_products(db):

    section("Seeding Products")

    data = read_fixture("products.json")

    col = db.collection("products")

    seeded = 0

    for prod in data:

        ref = col.document(prod["id"])

        if ref.get().exists:

            skip(prod["name"])
            continue

        ref.set({
            "name": prod["name"],

            "normalized_name": prod.get(
                "normalized_name",
                prod["name"].lower(),
            ),

            "category_id": prod["category_id"],

            "manufacturer_id": prod["manufacturer_id"],

            "part_number": prod.get("part_number"),

            "description": prod.get("description"),

            "unit": prod.get("unit", "EA"),

            "specifications": prod.get(
                "specifications",
                [],
            ),

            "spec_verification_status": "partial",

            "is_active": True,

            "source": "seed",

            "created_at": firestore.SERVER_TIMESTAMP,

            "updated_at": firestore.SERVER_TIMESTAMP,
        })

        ok(prod["name"])

        seeded += 1

    info(
        f"Products: {seeded} new, "
        f"{len(data) - seeded} existing"
    )

    return seeded


# ─── Update catalogue only ────────────────────────────────

def update_products(db, dry_run=True):
    """Insert new products and append missing specification keys only.

    Existing values, active flags and administrator edits are preserved.
    Conflicting values are reported rather than overwritten.
    """
    section("Updating Products (dry run)" if dry_run else "Updating Products")
    products = read_fixture("products.json")
    ids = [p["id"] for p in products]
    if len(ids) != len(set(ids)):
        raise ValueError("Duplicate product IDs in fixture")
    # Validate all records before any write.
    for prod in products:
        specs = prod.get("specifications", [])
        keys = [sp["key"] for sp in specs]
        if len(keys) != len(set(keys)):
            raise ValueError(f"Duplicate specification keys: {prod['id']}")
        for sp in specs:
            if "value" not in sp or type(sp.get("is_verified")) is not bool:
                raise ValueError(f"Invalid specification: {prod['id']} / {sp['key']}")
        for collection, field in (("categories", "category_id"), ("manufacturers", "manufacturer_id")):
            snap = db.collection(collection).document(prod[field]).get()
            if not snap.exists or not (snap.to_dict() or {}).get("is_active", True):
                raise ValueError(f"Missing/inactive {collection}: {prod[field]}")

    def plan(prod, snapshot):
        if not snapshot.exists:
            payload = {k: prod.get(k) for k in ("name", "category_id", "manufacturer_id", "part_number", "description")}
            payload.update(normalized_name=prod.get("normalized_name", prod["name"].lower()),
                           unit=prod.get("unit", "EA"), specifications=prod.get("specifications", []),
                           spec_verification_status="partial", is_active=True, source="seed",
                           created_at=firestore.SERVER_TIMESTAMP, updated_at=firestore.SERVER_TIMESTAMP)
            return "new", payload, []
        existing = snapshot.to_dict() or {}
        if any(existing.get(k) != prod.get(k) for k in ("category_id", "manufacturer_id", "part_number")):
            return "conflict", {}, ["product identity differs"]
        if not existing.get("is_active", True):
            return "unchanged", {}, ["inactive product preserved"]
        old = existing.get("specifications") or []
        by_key = {sp["key"]: sp for sp in old}
        additions, conflicts = [], []
        for sp in prod.get("specifications", []):
            prior = by_key.get(sp["key"])
            if prior is None:
                additions.append(sp)
            elif any(prior.get(k) != sp.get(k) for k in ("value", "unit", "is_verified")):
                conflicts.append(sp["key"])
        if not additions:
            return "unchanged", {}, conflicts
        return "updated", {"specifications": old + additions,
                           "spec_verification_status": "partial",
                           "updated_at": firestore.SERVER_TIMESTAMP}, conflicts

    @firestore.transactional
    def apply(transaction, ref, prod):
        action, payload, conflicts = plan(prod, ref.get(transaction=transaction))
        if action == "new":
            transaction.create(ref, payload)
        elif action == "updated":
            transaction.update(ref, payload)
        return action, payload, conflicts

    counts = {"new": 0, "updated": 0, "unchanged": 0, "conflict": 0}
    for prod in products:
        ref = db.collection("products").document(prod["id"])
        if dry_run:
            action, payload, conflicts = plan(prod, ref.get())
        else:
            action, payload, conflicts = apply(db.transaction(), ref, prod)
        counts[action] += 1
        if action in ("new", "updated"):
            info(f"{action}: {prod['name']}")
        if conflicts:
            info(f"Preserved {prod['name']}: {', '.join(conflicts)}")
    info(str(counts))
    if dry_run:
        info("No writes performed. Add --apply to commit.")
    return counts


# ─── Validate engineering rule profile ──────────────────

def validate_rule_profile(db, data):

    profile = RuleProfile.model_validate(data)

    if not profile.is_global:

        raise ValueError(
            "Fixture must contain a global rule profile"
        )

    if not profile.component_rules:

        raise ValueError(
            "Rule profile must contain component rules"
        )

    defaults = profile.electrical_defaults

    if defaults.star_delta_max_kw < defaults.dol_max_kw:

        raise ValueError(
            "Invalid starter selection thresholds"
        )

    rule_ids = [
        rule.id
        for rule in profile.component_rules
    ]

    if len(rule_ids) != len(set(rule_ids)):

        raise ValueError(
            "Duplicate component rule IDs detected"
        )

    category_ids = {
        rule.category_id
        for rule in profile.component_rules
    }

    invalid_categories = []

    for category_id in category_ids:

        snapshot = (
            db.collection("categories")
            .document(category_id)
            .get()
        )

        if not snapshot.exists:

            invalid_categories.append(category_id)
            continue

        category = snapshot.to_dict() or {}

        if not category.get("is_active", True):

            invalid_categories.append(category_id)

    if invalid_categories:

        raise ValueError(
            "Missing or inactive rule categories: "
            + ", ".join(sorted(invalid_categories))
        )

    return profile


# ─── Initial global rule profile ─────────────────────────

def seed_global_rule_profile(db):

    section("Seeding Default Global Rule Profile")

    data = read_fixture(
        "default_rule_profile.json"
    )

    col = db.collection("globalRuleProfiles")

    if list(col.limit(1).stream()):
        info("Global profiles already exist; use --update-rules for changes.")
        return 0

    ref = col.document(data["id"])

    if ref.get().exists:

        skip(data["name"])
        return 0

    profile = validate_rule_profile(db, data)

    payload = profile.model_dump()

    payload["created_at"] = (
        firestore.SERVER_TIMESTAMP
    )

    payload["updated_at"] = (
        firestore.SERVER_TIMESTAMP
    )

    if profile.status == "approved":

        payload["published_at"] = (
            firestore.SERVER_TIMESTAMP
        )

    ref.create(payload)

    ok(
        f"Rule profile '{profile.name}' "
        f"v{profile.version} created"
    )

    return 1


# ─── Rule version fingerprint ────────────────────────────

def rule_fingerprint(profile):

    if not isinstance(profile, RuleProfile):

        profile = RuleProfile.model_validate(
            profile
        )

    content = {
        "electrical_defaults": (
            profile.electrical_defaults.model_dump(
                mode="json"
            )
        ),

        "component_rules": [
            rule.model_dump(mode="json")
            for rule in profile.component_rules
        ],
    }

    serialized = json.dumps(
        content,
        sort_keys=True,
        separators=(",", ":"),
    )

    return hashlib.sha256(
        serialized.encode("utf-8")
    ).hexdigest()


# ─── Upload updated global rules ─────────────────────────

def update_global_rules(db):

    section("Uploading Updated Global Engineering Rules")

    data = read_fixture(
        "default_rule_profile.json"
    )

    profile = validate_rule_profile(db, data)

    col = db.collection("globalRuleProfiles")

    fingerprint = rule_fingerprint(profile)

    transaction = db.transaction()

    @firestore.transactional
    def create_version(transaction):

        snapshots = list(
            col.stream(transaction=transaction)
        )

        existing_profiles = []

        for snapshot in snapshots:

            existing_data = snapshot.to_dict() or {}

            existing_data["id"] = snapshot.id

            existing_profile = (
                RuleProfile.model_validate(
                    existing_data
                )
            )

            existing_profiles.append(
                existing_profile
            )

            if (
                existing_profile.status
                in ("approved", "draft")
                and rule_fingerprint(existing_profile)
                == fingerprint
            ):

                return {
                    "created": False,
                    "id": snapshot.id,
                    "version": existing_profile.version,
                    "status": existing_profile.status,
                }

        latest_version = max(
            (
                item.version
                for item in existing_profiles
            ),
            default=0,
        )

        next_version = latest_version + 1

        approved_profiles = [
            item
            for item in existing_profiles
            if item.status == "approved"
        ]

        active_profile = max(
            approved_profiles,
            key=lambda item: item.version,
            default=None,
        )

        new_ref = col.document()

        payload = profile.model_dump()

        payload.update({
            "id": new_ref.id,

            "version": next_version,

            "status": "draft",

            "is_global": True,

            "owner_uid": None,

            "base_profile_id": (
                active_profile.id
                if active_profile
                else None
            ),

            "created_at": (
                firestore.SERVER_TIMESTAMP
            ),

            "updated_at": (
                firestore.SERVER_TIMESTAMP
            ),

            "published_at": None,

            "published_by_uid": None,
        })

        transaction.create(
            new_ref,
            payload,
        )

        return {
            "created": True,
            "id": new_ref.id,
            "version": next_version,
            "status": "draft",
        }

    result = create_version(transaction)

    if not result["created"]:

        skip(
            f"Identical rules already available "
            f"in version {result['version']} "
            f"({result['status']})"
        )

        return 0

    ok(
        f"New rule version {result['version']} "
        "created successfully"
    )

    info(
        f"Profile ID: {result['id']}"
    )

    info("Status: draft")

    info(
        "Review and publish this version "
        "from Admin Rule Management."
    )

    info(
        "Existing approved rules remain active."
    )

    return 1


# ─── Application settings ────────────────────────────────

def seed_app_settings(db):

    section("Seeding Application Settings")

    ref = db.collection(
        "settings"
    ).document("global")

    if ref.get().exists:

        skip("Global settings")
        return

    ref.set({
        "app_name": (
            "Electrical Panel BOM Generator"
        ),

        "organization": "Wilo — VIT Pune",

        "default_voltage": 415,

        "default_power_factor": 0.85,

        "bom_approval_required": False,

        "ml_recommendations_enabled": True,

        "ai_customization_enabled": True,

        "created_at": firestore.SERVER_TIMESTAMP,

        "updated_at": firestore.SERVER_TIMESTAMP,
    })

    ok("Global settings created")


# ─── Administrator ───────────────────────────────────────

def create_admin_user(db):

    section("Creating Initial Administrator")

    email = settings.admin_email

    password = settings.admin_password

    display_name = settings.admin_display_name

    if not email or not password:

        info(
            "Admin credentials not configured. "
            "Skipping admin creation."
        )

        return

    users = (
        db.collection("users")
        .where("email", "==", email)
        .limit(1)
        .stream()
    )

    for _ in users:

        skip(f"Admin user {email}")
        return

    try:

        try:

            fb_user = (
                firebase_auth.get_user_by_email(
                    email
                )
            )

            uid = fb_user.uid

            info("Firebase Auth user already exists")

        except firebase_auth.UserNotFoundError:

            fb_user = firebase_auth.create_user(
                email=email,
                password=password,
                display_name=display_name,
                email_verified=True,
            )

            uid = fb_user.uid

            ok("Firebase Auth user created")

        claims = dict(
            fb_user.custom_claims or {}
        )

        claims["role"] = "admin"

        firebase_auth.set_custom_user_claims(
            uid,
            claims,
        )

        ok("Admin role assigned")

        db.collection("users").document(uid).set({
            "uid": uid,
            "email": email,
            "display_name": display_name,
            "role": "admin",
            "is_active": True,
            "created_at": firestore.SERVER_TIMESTAMP,
            "updated_at": firestore.SERVER_TIMESTAMP,
        })

        ok("Firestore admin profile created")

        db.collection("auditLogs").add({
            "action": "admin_created",

            "actor_uid": uid,

            "details": {
                "email": email,
                "method": "init_script",
            },

            "created_at": firestore.SERVER_TIMESTAMP,
        })

    except Exception as exc:

        err(f"Admin creation failed: {exc}")
        raise


# ─── Connectivity ────────────────────────────────────────

def verify_connectivity(db):

    section("Verifying Database Connectivity")

    list(
        db.collection("products")
        .limit(1)
        .stream()
    )

    ok("Firestore read successful")


# ─── Summary ─────────────────────────────────────────────

def print_summary(counts):

    section("=" * 50)

    print(f"{BOLD}Initialization Complete{RESET}\n")

    for label, count in counts.items():

        ok(f"{label}: {count}")

    print()

    info(
        "Start backend: "
        "python -m uvicorn main:app --reload"
    )

    info("API docs: http://localhost:8000/docs")

    info("Health: http://localhost:8000/health")


# ─── Main ────────────────────────────────────────────────

def main():

    parser = argparse.ArgumentParser(
        description="Firebase initialization"
    )

    parser.add_argument(
        "--update-rules",
        action="store_true",
        help="Upload updated global rules as a new draft",
    )

    parser.add_argument("--update-products", action="store_true",
                        help="Preview catalogue-only additions and missing specs")
    parser.add_argument("--apply", action="store_true", help="Commit product updates")
    args = parser.parse_args()
    if args.update_products and args.update_rules:
        parser.error("Choose only one update mode")
    if args.apply and not args.update_products:
        parser.error("--apply requires --update-products")

    print(f"\n{BOLD}{'=' * 50}")

    print("  Electrical Panel BOM Generator")

    print("  Firebase Initialization Script")

    print(f"{'=' * 50}{RESET}")

    init_sdk()

    db = firestore.client()

    verify_connectivity(db)

    # Only update global rules.
    # Do not touch products, users, personal rules
    # or existing BOM documents.

    if args.update_products:
        update_products(db, dry_run=not args.apply)
        return

    if args.update_rules:

        update_global_rules(db)
        return

    # Normal database initialization.

    counts = {
        "Manufacturers seeded": (
            seed_manufacturers(db)
        ),

        "Categories seeded": (
            seed_categories(db)
        ),

        "Products seeded": (
            seed_products(db)
        ),

        "Rule profiles seeded": (
            seed_global_rule_profile(db)
        ),
    }

    seed_app_settings(db)

    create_admin_user(db)

    print_summary(counts)


if __name__ == "__main__":

    try:

        main()

    except Exception as exc:

        err(str(exc))

        sys.exit(1)
