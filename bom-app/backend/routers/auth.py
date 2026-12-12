"""Authentication endpoints."""
from fastapi import APIRouter, Depends, HTTPException, status

from firebase_init import get_db
from repositories.user_repo import UserRepository
from services.auth_service import (
    AuthService,
    AuthenticatedUser,
    get_current_user,
    require_admin,
)
from schemas.user import CreateUserRequest, UpdateUserRequest, UserProfile

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.get("/me", response_model=UserProfile)
async def get_me(user: AuthenticatedUser = Depends(get_current_user)):
    db = get_db()
    repo = UserRepository(db)
    profile = repo.get_user(user.uid)
    if not profile:
        raise HTTPException(status_code=404, detail="Profile not found.")
    return profile


@router.post("/users", response_model=UserProfile, status_code=201)
async def create_user(
    body: CreateUserRequest,
    admin: AuthenticatedUser = Depends(require_admin),
):
    """Admin creates a new user account."""
    db = get_db()
    svc = AuthService(db)
    try:
        profile = svc.create_user_full(
            email=body.email,
            password=body.password,
            display_name=body.display_name,
            role=body.role,
            department=body.department,
            employee_id=body.employee_id,
        )
        return profile
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/users", response_model=list[UserProfile])
async def list_users(
    role: str = None,
    active_only: bool = False,
    admin: AuthenticatedUser = Depends(require_admin),
):
    db = get_db()
    repo = UserRepository(db)
    return repo.list_users(role=role, active_only=active_only)


@router.patch("/users/{uid}", response_model=UserProfile)
async def update_user(
    uid: str,
    body: UpdateUserRequest,
    admin: AuthenticatedUser = Depends(require_admin),
):
    db = get_db()
    repo = UserRepository(db)
    svc = AuthService(db)
    update_data = body.model_dump(exclude_none=True)

    if "is_active" in update_data:
        if update_data["is_active"]:
            svc.enable_firebase_user(uid)
        else:
            svc.disable_firebase_user(uid)

    result = repo.update_user(uid, update_data)
    if not result:
        raise HTTPException(status_code=404, detail="User not found.")
    return result
