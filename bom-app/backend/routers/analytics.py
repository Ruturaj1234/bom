"""Analytics and dashboard data endpoints."""
from fastapi import APIRouter, Depends

from firebase_init import get_db
from repositories.bom_repo import BomRepository
from repositories.user_repo import UserRepository
from repositories.product_repo import ProductRepository
from services.auth_service import AuthenticatedUser, get_current_user, require_admin

router = APIRouter(prefix="/analytics", tags=["Analytics"])


@router.get("/dashboard/engineer")
async def engineer_dashboard(user: AuthenticatedUser = Depends(get_current_user)):
    db = get_db()
    bom_repo = BomRepository(db)
    counts = bom_repo.count_boms_for_user(user.uid)
    recent_boms = bom_repo.list_boms(owner_uid=user.uid, limit=5)
    return {
        "bom_counts": counts,
        "recent_boms": recent_boms,
    }


@router.get("/dashboard/admin")
async def admin_dashboard(admin: AuthenticatedUser = Depends(require_admin)):
    db = get_db()
    bom_repo = BomRepository(db)
    user_repo = UserRepository(db)
    prod_repo = ProductRepository(db)

    bom_counts = bom_repo.count_all_boms()
    all_users = user_repo.list_users(limit=1000)
    all_products = prod_repo.get_all_products()
    manufacturers = prod_repo.get_all_manufacturers()
    categories = prod_repo.get_all_categories()
    pending_requests = prod_repo.get_product_requests(status="pending")

    return {
        "bom_counts": bom_counts,
        "user_counts": {
            "total": len(all_users),
            "engineers": sum(1 for u in all_users if u.get("role") == "engineer"),
            "admins": sum(1 for u in all_users if u.get("role") == "admin"),
            "active": sum(1 for u in all_users if u.get("is_active")),
        },
        "catalogue_counts": {
            "products": len(all_products),
            "manufacturers": len(manufacturers),
            "categories": len(categories),
        },
        "pending_product_requests": len(pending_requests),
    }
