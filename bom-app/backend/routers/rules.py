"""Rule profile management and custom BOM configuration helpers."""
import uuid
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from firebase_init import get_db
from repositories.rules_repo import RulesRepository
from repositories.product_repo import ProductRepository
from services.auth_service import AuthenticatedUser, get_current_user, require_admin
from schemas.rules import PublishRuleRequest, RuleProfile, RuleProfileCreate, RuleProfileUpdate
from ai.llm_adapter import parse_natural_language_requirements

router = APIRouter(prefix="/rules", tags=["Rules"])

def _get_repo():
    return RulesRepository(get_db())

@router.get('/global', response_model=list[dict])
async def list_global_profiles(include_archived: bool = False, user: AuthenticatedUser = Depends(get_current_user)):
    return _get_repo().list_global_profiles(include_archived=include_archived)

@router.get('/global/active', response_model=dict)
async def get_active_global_profile(user: AuthenticatedUser = Depends(get_current_user)):
    profile = _get_repo().get_active_global_profile()
    if not profile: raise HTTPException(404, 'No active global rule profile found.')
    return profile

@router.get('/global/{profile_id}', response_model=dict)
async def get_global_profile(profile_id: str, user: AuthenticatedUser = Depends(get_current_user)):
    profile = _get_repo().get_global_profile(profile_id)
    if not profile: raise HTTPException(404, 'Profile not found.')
    return profile

@router.post('/global', response_model=dict, status_code=201)
async def create_global_profile(body: RuleProfileCreate, admin: AuthenticatedUser = Depends(require_admin)):
    repo = _get_repo()
    version = max((p.get('version', 1) for p in repo.list_global_profiles(include_archived=True)), default=0) + 1
    return repo.create_global_profile(str(uuid.uuid4()), {**body.model_dump(), 'version': version, 'is_global': True, 'owner_uid': None, 'component_rules': [], 'electrical_defaults': {}})

@router.patch('/global/{profile_id}', response_model=dict)
async def update_global_profile(profile_id: str, body: RuleProfileUpdate, admin: AuthenticatedUser = Depends(require_admin)):
    repo = _get_repo()
    profile = repo.get_global_profile(profile_id)
    if not profile: raise HTTPException(404, 'Profile not found.')
    if profile.get('status') == 'approved': raise HTTPException(422, 'Published profiles are immutable. Create a new version.')
    result = repo.update_global_profile(profile_id, body.model_dump(exclude_none=True))
    if not result: raise HTTPException(404, 'Profile not found.')
    return result

@router.post('/global/{profile_id}/publish', response_model=dict)
async def publish_global_profile(profile_id: str, body: PublishRuleRequest, admin: AuthenticatedUser = Depends(require_admin)):
    result = _get_repo().publish_global_profile(profile_id, admin.uid, body.notes)
    if not result: raise HTTPException(404, 'Profile not found.')
    return result

@router.get('/custom/catalogue', response_model=dict)
async def custom_catalogue(user: AuthenticatedUser = Depends(get_current_user)):
    repo = ProductRepository(get_db())
    return {'categories': repo.get_all_categories(), 'manufacturers': repo.get_all_manufacturers()}

class ProposalInput(BaseModel):
    instructions: str = Field(min_length=1, max_length=2000)
    pump_count: int = Field(ge=1, le=8)
    application_type: str

@router.post('/custom/propose', response_model=dict)
def propose_custom_changes(body: ProposalInput, user: AuthenticatedUser = Depends(get_current_user)):
    # Advisory only: no database writes and no automatic application.
    repo = ProductRepository(get_db())
    categories = [c['name'] for c in repo.get_all_categories()]
    result = parse_natural_language_requirements(body.instructions, f'Application: {body.application_type}; pumps: {body.pump_count}', categories)
    if not isinstance(result, dict):
        return {'available': False, 'message': 'AI provider is unavailable or returned invalid data.'}
    return {'available': True, 'proposed_changes': result}

@router.get('/personal', response_model=list[dict])
async def list_personal_profiles(user: AuthenticatedUser = Depends(get_current_user)):
    return _get_repo().get_personal_profiles(user.uid)

@router.get('/personal/{profile_id}', response_model=dict)
async def get_personal_profile(profile_id: str, user: AuthenticatedUser = Depends(get_current_user)):
    profile = _get_repo().get_personal_profile(profile_id, user.uid)
    if not profile: raise HTTPException(404, 'Profile not found.')
    return profile

@router.post('/personal', response_model=dict, status_code=201)
async def create_personal_profile(body: RuleProfileCreate, user: AuthenticatedUser = Depends(get_current_user)):
    repo = _get_repo()
    base = repo.get_global_profile(body.base_profile_id) if body.base_profile_id else repo.get_active_global_profile()
    if not base or base.get('status') != 'approved':
        raise HTTPException(422, 'Select an approved global profile as the base.')
    return repo.create_personal_profile(str(uuid.uuid4()), {**body.model_dump(), 'base_profile_id': base['id'], 'owner_uid': user.uid, 'is_global': False, 'version': 1, 'component_rules': base.get('component_rules', []), 'electrical_defaults': base.get('electrical_defaults', {})})

@router.patch('/personal/{profile_id}', response_model=dict)
async def update_personal_profile(profile_id: str, body: RuleProfileUpdate, user: AuthenticatedUser = Depends(get_current_user)):
    repo = _get_repo()
    current = repo.get_personal_profile(profile_id, user.uid)
    if not current: raise HTTPException(404, 'Profile not found or access denied.')
    changes = body.model_dump(exclude_none=True)
    try:
        profile = RuleProfile.model_validate({**current, **changes})
        rules = profile.component_rules
        if not rules or len({r.id for r in rules}) != len(rules): raise ValueError('Rules must be nonempty with unique IDs.')
        active = {c['id'] for c in ProductRepository(get_db()).get_all_categories()}
        if any(r.category_id not in active for r in rules): raise ValueError('Unknown or inactive component category.')
        base = repo.get_global_profile(profile.base_profile_id) if profile.base_profile_id else None
        base = base or repo.get_active_global_profile()
        mandatory = {r['id'] for r in (base or {}).get('component_rules', []) if r.get('is_mandatory') and r.get('is_enabled')}
        if mandatory - {r.id for r in rules if r.is_mandatory and r.is_enabled}: raise ValueError('Mandatory base rules cannot be removed or disabled.')
        for r in rules:
            q = r.quantity_formula
            if r.is_mandatory and (not r.is_enabled or (q.constant <= 0 and (not q.variable or q.base_multiplier == 0))): raise ValueError(f'Invalid mandatory rule: {r.name}')
        if profile.electrical_defaults.star_delta_max_kw < profile.electrical_defaults.dol_max_kw: raise ValueError('Invalid starter thresholds.')
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    changes['version'] = current.get('version', 1) + 1
    result = repo.update_personal_profile(profile_id, user.uid, changes)
    if not result: raise HTTPException(404, 'Profile not found or access denied.')
    return result

@router.delete('/personal/{profile_id}', status_code=204)
async def delete_personal_profile(profile_id: str, user: AuthenticatedUser = Depends(get_current_user)):
    if not _get_repo().delete_personal_profile(profile_id, user.uid): raise HTTPException(404, 'Profile not found or access denied.')



