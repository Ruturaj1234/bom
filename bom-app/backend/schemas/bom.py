"""BOM generation and management schemas."""
from datetime import datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


# ─── Input configurations ─────────────────────────────────────────────────────

class PumpConfig(BaseModel):
    index: int = Field(ge=0)
    motor_kw: float = Field(gt=0, le=1000)
    efficiency_class: Literal["IE3", "IE5"] = "IE3"
    efficiency_pct: Optional[float] = Field(default=None, ge=50, le=99)
    starter_type: Literal["auto", "DOL", "STAR_DELTA", "VFD"] = "auto"
    rated_current_a: Optional[float] = Field(default=None, gt=0)
    duty: Literal["duty", "standby"] = "duty"


class QuickBomInput(BaseModel):
    project_name: str = Field(min_length=1, max_length=200)
    customer_name: Optional[str] = None
    application_type: Literal["Drain", "Booster", "HVAC"]
    pumps: list[PumpConfig] = Field(min_length=1, max_length=8)
    supply_voltage: int = 415
    panel_type: Literal["STANDARD_IP54", "STANDARD_NO_IP", "NONSTD_IP65", "NONSTD_NO_IP"] = "STANDARD_IP54"
    preferred_manufacturers: dict[str, str] = {}  # category_id -> manufacturer_id


class CustomBomInput(QuickBomInput):
    control_voltage: int = 230
    power_factor: float = Field(default=0.85, ge=0.5, le=1.0)
    installation: Literal["indoor", "outdoor"] = "indoor"
    max_simultaneous_pumps: Optional[int] = None
    rule_profile_id: Optional[str] = None
    additional_requirements: Optional[str] = None  # natural language AI input
    spare_quantities: dict[str, int] = {}           # category_id -> extra qty
    optional_component_ids: list[str] = []          # rule IDs to include
    notes: Optional[str] = None


# ─── Calculation results ──────────────────────────────────────────────────────

class PumpCalculation(BaseModel):
    pump_index: int
    motor_kw: float
    efficiency_used: float
    power_factor_used: float
    calculated_flc_a: float
    rated_current_a: Optional[float]
    current_used_a: float            # whichever was actually used
    feeder_protection_a: float
    starter_type: str
    assumptions: list[str] = []


class PanelCalculation(BaseModel):
    total_operating_current_a: float
    max_simultaneous_pumps: int
    main_incomer_rating_a: float
    supply_voltage: int
    panel_ip_rating: str
    enclosure_count: int
    pumps: list[PumpCalculation]
    assumptions: list[str] = []
    warnings: list[str] = []


# ─── BOM line items ───────────────────────────────────────────────────────────

class BomLineItem(BaseModel):
    id: str
    sr_no: int
    category_id: str
    category_name: str
    description: str
    required_specs: dict[str, Any] = {}
    quantity: int
    unit: str = "EA"
    product_id: Optional[str] = None
    product_name: Optional[str] = None
    manufacturer_id: Optional[str] = None
    manufacturer_name: Optional[str] = None
    part_number: Optional[str] = None
    matched_specs: dict[str, Any] = {}
    recommendation_score: Optional[float] = None
    recommendation_explanation: Optional[str] = None
    status: Literal["matched", "missing", "incompatible", "unverified", "manual", "requires_review"] = "missing"
    rule_id: Optional[str] = None
    rule_name: Optional[str] = None
    is_manual_entry: bool = False
    notes: Optional[str] = None
    alternatives: list[dict] = []


# ─── BOM document ─────────────────────────────────────────────────────────────

class BomCreate(BaseModel):
    input_config: QuickBomInput | CustomBomInput
    bom_type: Literal["quick", "custom"] = "quick"
    template_id: Optional[str] = None


class BomRevision(BaseModel):
    revision: int
    status: Literal["draft", "under_review", "approved", "rejected", "archived"]
    created_at: datetime
    created_by_uid: str
    notes: Optional[str] = None
    calculation_snapshot: Optional[PanelCalculation] = None
    line_items_snapshot: list[BomLineItem] = []
    rule_profile_id: Optional[str] = None
    rule_profile_version: Optional[int] = None


class BomDocument(BaseModel):
    id: str
    project_name: str
    customer_name: Optional[str]
    application_type: str
    bom_type: Literal["quick", "custom"]
    owner_uid: str
    owner_name: Optional[str]
    current_revision: int
    current_status: Literal["draft", "under_review", "approved", "rejected", "archived"]
    revisions: list[BomRevision] = []
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    tags: list[str] = []


class BomUpdateRequest(BaseModel):
    line_items: Optional[list[BomLineItem]] = None
    notes: Optional[str] = None
    status: Optional[Literal["draft", "under_review"]] = None


class BomStatusTransition(BaseModel):
    new_status: Literal["under_review", "approved", "rejected", "archived"]
    notes: Optional[str] = None


class BomGenerationResult(BaseModel):
    bom_id: str
    calculation: PanelCalculation
    line_items: list[BomLineItem]
    unresolved_requirements: list[dict] = []
    warnings: list[str] = []
    ml_model_version: Optional[str] = None
    rule_profile_id: str
    rule_profile_version: int
