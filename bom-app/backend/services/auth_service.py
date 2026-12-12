"""
Authentication and authorization service.

Firebase ID tokens are verified on every protected request.
Roles are stored in Firestore user profiles and in Firebase custom claims.
Custom claims are the authoritative source; Firestore is the display layer.
"""
import logging
from typing import Optional

import httpx
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from firebase_admin import auth as firebase_auth
from firebase_init import get_auth_client, get_db
from repositories.user_repo import UserRepository
from config import get_settings

logger = logging.getLogger(__name__)
_bearer = HTTPBearer(auto_error=False)


class AuthenticatedUser:
    def __init__(self, uid: str, email: str, role: str, display_name: str, is_active: bool):
        self.uid = uid
        self.email = email
        self.role = role
        self.display_name = display_name
        self.is_active = is_active

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"

    @property
    def is_engineer(self) -> bool:
        return self.role == "engineer"


def _verify_token(id_token: str) -> dict:
    """Verify Firebase ID token and return decoded claims."""
    try:
        decoded = firebase_auth.verify_id_token(id_token, check_revoked=True)
        return decoded
    except firebase_auth.RevokedIdTokenError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token revoked.")
    except firebase_auth.ExpiredIdTokenError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token expired.")
    except Exception as exc:
        logger.warning("Token verification failed: %s", exc)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token.")


async def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
) -> AuthenticatedUser:
    if not credentials:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authorization header missing.")

    decoded = _verify_token(credentials.credentials)
    uid = decoded.get("uid") or decoded.get("sub")
    if not uid:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="UID not found in token.")

    # Role from custom claims (authoritative)
    role = decoded.get("role") or decoded.get("custom_claims", {}).get("role")

    # Fallback: check Firestore profile (handles first login before claims propagate)
    db = get_db()
    user_repo = UserRepository(db)
    profile = user_repo.get_user(uid)

    if profile is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User profile not found. Contact an administrator.",
        )

    if not profile.get("is_active", False):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated.",
        )

    if not role:
        role = profile.get("role", "engineer")

    return AuthenticatedUser(
        uid=uid,
        email=decoded.get("email", ""),
        role=role,
        display_name=profile.get("display_name", decoded.get("name", "")),
        is_active=profile.get("is_active", True),
    )


async def require_admin(user: AuthenticatedUser = Depends(get_current_user)) -> AuthenticatedUser:
    if not user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator privileges required.",
        )
    return user


async def require_engineer(user: AuthenticatedUser = Depends(get_current_user)) -> AuthenticatedUser:
    if not user.is_engineer and not user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Engineer or administrator role required.",
        )
    return user


class AuthService:
    def __init__(self, db):
        self.db = db
        self.auth = get_auth_client()
        self.user_repo = UserRepository(db)

    def set_role_claim(self, uid: str, role: str) -> None:
        """Set the role custom claim on a Firebase user."""
        self.auth.set_custom_user_claims(uid, {"role": role})

    def create_firebase_user(self, email: str, password: str, display_name: str) -> str:
        """Create a Firebase Auth user and return the UID."""
        user = self.auth.create_user(
            email=email,
            password=password,
            display_name=display_name,
            email_verified=False,
        )
        return user.uid

    def disable_firebase_user(self, uid: str) -> None:
        self.auth.update_user(uid, disabled=True)

    def enable_firebase_user(self, uid: str) -> None:
        self.auth.update_user(uid, disabled=False)

    def delete_firebase_user(self, uid: str) -> None:
        self.auth.delete_user(uid)

    def get_firebase_user(self, uid: str):
        return self.auth.get_user(uid)

    def create_user_full(
        self,
        email: str,
        password: str,
        display_name: str,
        role: str,
        department: Optional[str] = None,
        employee_id: Optional[str] = None,
    ) -> dict:
        """Create Firebase Auth user + set custom claims + create Firestore profile."""
        uid = self.create_firebase_user(email, password, display_name)
        self.set_role_claim(uid, role)

        profile_data = {
            "uid": uid,
            "email": email,
            "display_name": display_name,
            "role": role,
            "is_active": True,
        }
        if department:
            profile_data["department"] = department
        if employee_id:
            profile_data["employee_id"] = employee_id

        return self.user_repo.create_user(uid, profile_data)
