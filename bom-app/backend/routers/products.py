"""Product catalogue endpoints."""
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status

from firebase_init import get_db
from repositories.product_repo import ProductRepository
from services.auth_service import AuthenticatedUser, get_current_user, require_admin
from schemas.product import (
    CategoryCreate,
    CategoryResponse,
    ManufacturerCreate,
    ManufacturerResponse,
    ProductCreate,
    ProductRequestCreate,
    ProductRequestResponse,
    ProductResponse,
    ProductSearchRequest,
)
from ml.recommender import rank_products
from ml.embeddings import embed_text

router = APIRouter(prefix="/catalogue", tags=["Product Catalogue"])


def _get_repo():
    return ProductRepository(get_db())


# ─── Manufacturers ─────────────────────────────────────────────────────────

@router.get("/manufacturers", response_model=list[ManufacturerResponse])
async def list_manufacturers(user: AuthenticatedUser = Depends(get_current_user)):
    return _get_repo().get_all_manufacturers()


@router.post("/manufacturers", response_model=ManufacturerResponse, status_code=201)
async def create_manufacturer(
    body: ManufacturerCreate,
    admin: AuthenticatedUser = Depends(require_admin),
):
    repo = _get_repo()
    mfg_id = str(uuid.uuid4())
    return repo.upsert_manufacturer(mfg_id, body.model_dump())


# ─── Categories ────────────────────────────────────────────────────────────

@router.get("/categories", response_model=list[CategoryResponse])
async def list_categories(user: AuthenticatedUser = Depends(get_current_user)):
    return _get_repo().get_all_categories()


@router.post("/categories", response_model=CategoryResponse, status_code=201)
async def create_category(
    body: CategoryCreate,
    admin: AuthenticatedUser = Depends(require_admin),
):
    cat_id = str(uuid.uuid4())
    return _get_repo().upsert_category(cat_id, body.model_dump())


# ─── Products ──────────────────────────────────────────────────────────────

@router.get("/products", response_model=list[ProductResponse])
async def list_products(
    q: str = Query(default=""),
    category_id: str = Query(default=None),
    manufacturer_id: str = Query(default=None),
    semantic: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user: AuthenticatedUser = Depends(get_current_user),
):
    repo = _get_repo()

    if semantic and q:
        # Semantic search: embed query, rank all products
        all_products = repo.search_products(
            category_id=category_id,
            manufacturer_id=manufacturer_id,
            limit=500,
        )
        ranked = rank_products(
            candidate_products=all_products,
            requirement_description=q,
            required_specs={},
            top_k=page_size,
        )
        product_ids_ranked = [r["product_id"] for r in ranked]
        products = [p for pid in product_ids_ranked for p in all_products if p["id"] == pid]
    else:
        products = repo.search_products(
            name_query=q or None,
            category_id=category_id,
            manufacturer_id=manufacturer_id,
            limit=page_size * page,
        )
        offset = (page - 1) * page_size
        products = products[offset: offset + page_size]

    # Enrich with manufacturer and category names
    manufacturers = {m["id"]: m["name"] for m in repo.get_all_manufacturers()}
    categories = {c["id"]: c["name"] for c in repo.get_all_categories()}
    for p in products:
        p["manufacturer_name"] = manufacturers.get(p.get("manufacturer_id", ""), "")
        p["category_name"] = categories.get(p.get("category_id", ""), "")

    return products


@router.get("/products/{product_id}", response_model=ProductResponse)
async def get_product(
    product_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
):
    repo = _get_repo()
    product = repo.get_product(product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found.")
    manufacturers = {m["id"]: m["name"] for m in repo.get_all_manufacturers()}
    categories = {c["id"]: c["name"] for c in repo.get_all_categories()}
    product["manufacturer_name"] = manufacturers.get(product.get("manufacturer_id", ""), "")
    product["category_name"] = categories.get(product.get("category_id", ""), "")
    return product


@router.post("/products", response_model=ProductResponse, status_code=201)
async def create_product(
    body: ProductCreate,
    admin: AuthenticatedUser = Depends(require_admin),
):
    product_id = str(uuid.uuid4())
    data = body.model_dump()
    data["normalized_name"] = body.name.lower().strip()
    data["spec_verification_status"] = (
        "verified" if data.get("specifications") and all(s.get("is_verified") for s in data["specifications"])
        else "partial" if data.get("specifications") and any(s.get("is_verified") for s in data["specifications"])
        else "unverified"
    )
    data["source"] = "manual"
    repo = _get_repo()
    result = repo.create_product(product_id, data)

    # Refresh embedding
    try:
        from ml.embeddings import refresh_catalogue_embeddings
        manufacturers = {m["id"]: m["name"] for m in repo.get_all_manufacturers()}
        categories    = {c["id"]: c["name"] for c in repo.get_all_categories()}
        result["manufacturer_name"] = manufacturers.get(result.get("manufacturer_id", ""), "")
        result["category_name"]     = categories.get(result.get("category_id", ""), "")
        refresh_catalogue_embeddings([result], force=True)
    except Exception:
        pass  # non-fatal

    return result


@router.patch("/products/{product_id}")
async def update_product(
    product_id: str,
    body: dict,
    admin: AuthenticatedUser = Depends(require_admin),
):
    """Update any subset of product fields. Triggers embedding refresh."""
    repo = _get_repo()
    result = repo.update_product(product_id, body)
    if not result:
        raise HTTPException(status_code=404, detail="Product not found.")

    # Refresh embedding for this product
    try:
        from ml.embeddings import refresh_catalogue_embeddings
        manufacturers = {m["id"]: m["name"] for m in repo.get_all_manufacturers()}
        categories    = {c["id"]: c["name"] for c in repo.get_all_categories()}
        result["manufacturer_name"] = manufacturers.get(result.get("manufacturer_id", ""), "")
        result["category_name"]     = categories.get(result.get("category_id", ""), "")
        refresh_catalogue_embeddings([result], force=True)
    except Exception:
        pass  # non-fatal

    return result


@router.delete("/products/{product_id}", status_code=204)
async def deactivate_product(
    product_id: str,
    admin: AuthenticatedUser = Depends(require_admin),
):
    if not _get_repo().deactivate_product(product_id):
        raise HTTPException(status_code=404, detail="Product not found.")


# ─── Product Requests ──────────────────────────────────────────────────────

@router.post("/product-requests", response_model=ProductRequestResponse, status_code=201)
async def create_product_request(
    body: ProductRequestCreate,
    user: AuthenticatedUser = Depends(get_current_user),
):
    repo = _get_repo()
    request_id = str(uuid.uuid4())
    data = body.model_dump()
    data["requester_uid"] = user.uid
    data["requester_name"] = user.display_name
    return repo.create_product_request(request_id, data)


@router.get("/product-requests", response_model=list[ProductRequestResponse])
async def list_product_requests(
    status: str = None,
    user: AuthenticatedUser = Depends(get_current_user),
):
    repo = _get_repo()
    if user.is_admin:
        return repo.get_product_requests(status=status)
    return repo.get_product_requests(requester_uid=user.uid, status=status)


@router.patch("/product-requests/{request_id}")
async def review_product_request(
    request_id: str,
    new_status: str,
    notes: str = None,
    admin: AuthenticatedUser = Depends(require_admin),
):
    repo = _get_repo()
    result = repo.update_product_request_status(
        request_id, new_status, admin.uid, notes
    )
    if not result:
        raise HTTPException(status_code=404, detail="Request not found.")
    return result
