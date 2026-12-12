"""BOM generation, editing and review endpoints."""
from typing import Optional, Literal
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, ConfigDict
from firebase_init import get_db
from repositories.bom_repo import BomRepository
from services.auth_service import AuthenticatedUser, get_current_user
from services.bom_service import BomService
from ai.llm_adapter import parse_natural_language_requirements
from schemas.bom import BomGenerationResult, CustomBomInput, QuickBomInput

router = APIRouter(prefix='/bom', tags=['BOM'])

def _get_service():
    return BomService(get_db())

def _get_repo():
    return BomRepository(get_db())

class ReviewRow(BaseModel):
    model_config = ConfigDict(extra='forbid')
    id: Optional[str] = None
    category_id: str
    product_id: Optional[str] = None
    quantity: int = Field(gt=0, le=100000)
    description: Optional[str] = Field(default=None, max_length=500)
    notes: Optional[str] = Field(default=None, max_length=4000)
    verify: bool = False
    review_notes: Optional[str] = Field(default=None, max_length=4000)

class ReviewUpdate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    expected_revision: int = Field(ge=1)
    line_items: list[ReviewRow] = Field(min_length=1, max_length=500)
    notes: Optional[str] = Field(default=None, max_length=4000)

class ReviewTransition(BaseModel):
    model_config = ConfigDict(extra='forbid')
    expected_revision: int = Field(ge=1)
    new_status: Literal['under_review','approved','rejected','archived']
    notes: Optional[str] = Field(default=None, max_length=4000)

@router.post('/quick', response_model=BomGenerationResult, status_code=201)
async def generate_quick_bom(body: QuickBomInput, user: AuthenticatedUser = Depends(get_current_user)):
    try:
        return _get_service().generate_quick_bom(body, user.uid, user.display_name)
    except ValueError as exc:
        raise HTTPException(422, str(exc))

@router.post('/custom', response_model=BomGenerationResult, status_code=201)
async def generate_custom_bom(body: CustomBomInput, user: AuthenticatedUser = Depends(get_current_user)):
    try:
        return _get_service().generate_custom_bom(body, user.uid, user.display_name)
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    except PermissionError as exc:
        raise HTTPException(403, str(exc))

@router.get('/', response_model=list[dict])
async def list_boms(status: Optional[str] = Query(None), bom_type: Optional[str] = Query(None), limit: int = Query(20, ge=1, le=100), offset_doc_id: Optional[str] = Query(None), user: AuthenticatedUser = Depends(get_current_user)):
    return _get_repo().list_boms(owner_uid=None if user.is_admin else user.uid, status=status, bom_type=bom_type, limit=limit, offset_doc_id=offset_doc_id)

@router.get('/stats')
async def bom_stats(user: AuthenticatedUser = Depends(get_current_user)):
    repo = _get_repo()
    return repo.count_all_boms() if user.is_admin else repo.count_boms_for_user(user.uid)

@router.get('/{bom_id}')
async def get_bom(bom_id: str, user: AuthenticatedUser = Depends(get_current_user)):
    repo = _get_repo()
    bom = repo.get_bom_secure(bom_id, user.uid, user.role)
    if not bom:
        raise HTTPException(404, 'BOM not found.')
    bom['revisions'] = repo.list_revisions(bom_id)
    return bom

@router.get('/{bom_id}/revisions')
async def list_revisions(bom_id: str, user: AuthenticatedUser = Depends(get_current_user)):
    repo = _get_repo()
    if not repo.get_bom_secure(bom_id, user.uid, user.role):
        raise HTTPException(404, 'BOM not found.')
    return repo.list_revisions(bom_id)

@router.patch('/{bom_id}')
async def update_bom(bom_id: str, body: ReviewUpdate, user: AuthenticatedUser = Depends(get_current_user)):
    try:
        return _get_service().edit_bom(bom_id, user.uid, user.role, body.expected_revision, body.line_items, body.notes)
    except PermissionError as exc:
        raise HTTPException(403, str(exc))
    except ValueError as exc:
        raise HTTPException(422, str(exc))

@router.post('/{bom_id}/transition')
async def transition_status(bom_id: str, body: ReviewTransition, user: AuthenticatedUser = Depends(get_current_user)):
    try:
        return _get_service().transition_bom_status(bom_id, body.new_status, user.uid, user.role, body.notes, body.expected_revision)
    except PermissionError as exc:
        raise HTTPException(403, str(exc))
    except ValueError as exc:
        raise HTTPException(422, str(exc))

@router.post('/{bom_id}/ai-customize')
async def ai_customize(bom_id: str, instructions: str, user: AuthenticatedUser = Depends(get_current_user)):
    bom = _get_repo().get_bom_secure(bom_id, user.uid, user.role)
    if not bom:
        raise HTTPException(404, 'BOM not found.')
    from repositories.product_repo import ProductRepository
    categories = [c['name'] for c in ProductRepository(get_db()).get_all_categories()]
    config = bom.get('input_config', {})
    summary = f"Application: {config.get('application_type', 'N/A')}, Pumps: {len(config.get('pumps', []))}, Voltage: {config.get('supply_voltage', 415)}V"
    result = parse_natural_language_requirements(instructions, summary, categories)
    if result is None:
        return {'available': False, 'message': 'AI customization provider unavailable.'}
    return {'available': True, 'proposed_changes': result}
