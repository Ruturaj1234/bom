"""Firebase Admin SDK initialization — called once at startup."""
import os
import logging
import firebase_admin
from firebase_admin import credentials, firestore, auth
from config import get_settings

logger = logging.getLogger(__name__)
_db: firestore.client = None


def initialize_firebase() -> None:
    """Initialize Firebase Admin SDK and configure emulators if needed."""
    settings = get_settings()

    if settings.use_firebase_emulator:
        os.environ.setdefault(
            "FIREBASE_AUTH_EMULATOR_HOST", settings.firebase_auth_emulator_host
        )
        os.environ.setdefault(
            "FIRESTORE_EMULATOR_HOST", settings.firestore_emulator_host
        )
        logger.info("Firebase emulators configured: auth=%s firestore=%s",
                    settings.firebase_auth_emulator_host,
                    settings.firestore_emulator_host)

    if firebase_admin._apps:
        logger.debug("Firebase already initialized, skipping.")
        return

    service_account_path = settings.firebase_service_account_path
    if os.path.exists(service_account_path):
        cred = credentials.Certificate(service_account_path)
        logger.info("Firebase initialized from service account: %s", service_account_path)
    else:
        # Fall back to Application Default Credentials (useful in CI/Cloud Run)
        cred = credentials.ApplicationDefault()
        logger.info("Firebase initialized using Application Default Credentials")

    app_options = {}
    if settings.firebase_project_id:
        app_options["projectId"] = settings.firebase_project_id

    firebase_admin.initialize_app(cred, app_options)
    logger.info("Firebase Admin SDK initialized for project: %s",
                settings.firebase_project_id or "(from credentials)")


def get_db() -> firestore.client:
    """Return the Firestore client, initializing if necessary."""
    global _db
    if _db is None:
        if not firebase_admin._apps:
            initialize_firebase()
        _db = firestore.client()
    return _db


def get_auth_client():
    """Return the Firebase Auth client."""
    if not firebase_admin._apps:
        initialize_firebase()
    return auth
