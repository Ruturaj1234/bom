// ─── Auth ─────────────────────────────────────────────────────────────────────
export interface UserProfile {
  uid: string
  email: string
  display_name: string
  role: 'admin' | 'engineer'
  is_active: boolean
  department?: string
  employee_id?: string
  created_at?: string
  last_login?: string
}

// ─── Product Catalogue ────────────────────────────────────────────────────────
export interface Manufacturer {
  id: string
  name: string
  country?: string
  website?: string
  is_active: boolean
}

export interface Category {
  id: string
  name: string
  description?: string
  parent_id?: string
  is_active: boolean
}

export interface ProductSpec {
  key: string
  value: string | number
  unit?: string
  is_verified: boolean
}

export interface Product {
  id: string
  name: string
  normalized_name?: string
  category_id: string
  category_name?: string
  manufacturer_id: string
  manufacturer_name?: string
  part_number?: string
  description?: string
  unit: string
  specifications: ProductSpec[]
  spec_verification_status: 'unverified' | 'partial' | 'verified'
  is_active: boolean
  created_at?: string
  updated_at?: string
}

// ─── BOM ──────────────────────────────────────────────────────────────────────
export type ApplicationType = 'Drain' | 'Booster' | 'HVAC'
export type StarterType = 'auto' | 'DOL' | 'STAR_DELTA' | 'VFD'
export type EfficiencyClass = 'IE3' | 'IE5'
export type PanelType = 'STANDARD_IP54' | 'STANDARD_NO_IP' | 'NONSTD_IP65' | 'NONSTD_NO_IP'
export type BomStatus = 'draft' | 'under_review' | 'approved' | 'rejected' | 'archived'
export type BomType = 'quick' | 'custom'
export type LineItemStatus = 'matched' | 'missing' | 'incompatible' | 'unverified' | 'manual' | 'requires_review'

export interface PumpConfig {
  index: number
  motor_kw: number
  efficiency_class: EfficiencyClass
  efficiency_pct?: number
  starter_type: StarterType
  rated_current_a?: number
  duty: 'duty' | 'standby'
}

export interface QuickBomInput {
  project_name: string
  customer_name?: string
  application_type: ApplicationType
  pumps: PumpConfig[]
  supply_voltage: number
  panel_type: PanelType
  preferred_manufacturers: Record<string, string>
}

export interface CustomBomInput extends QuickBomInput {
  control_voltage: number
  power_factor: number
  installation: 'indoor' | 'outdoor'
  max_simultaneous_pumps?: number
  rule_profile_id?: string
  additional_requirements?: string
  spare_quantities: Record<string, number>
  optional_component_ids: string[]
  notes?: string
}

export interface PumpCalculation {
  pump_index: number
  motor_kw: number
  efficiency_used: number
  power_factor_used: number
  calculated_flc_a: number
  rated_current_a?: number
  current_used_a: number
  feeder_protection_a: number
  starter_type: string
  assumptions: string[]
}

export interface PanelCalculation {
  total_operating_current_a: number
  max_simultaneous_pumps: number
  main_incomer_rating_a: number
  supply_voltage: number
  panel_ip_rating: string
  enclosure_count: number
  pumps: PumpCalculation[]
  assumptions: string[]
  warnings: string[]
}

export interface BomLineItem {
  id: string
  sr_no: number
  category_id: string
  category_name: string
  description: string
  required_specs: Record<string, unknown>
  quantity: number
  unit: string
  product_id?: string
  product_name?: string
  manufacturer_id?: string
  manufacturer_name?: string
  part_number?: string
  matched_specs: Record<string, unknown>
  recommendation_score?: number
  recommendation_explanation?: string
  status: LineItemStatus
  rule_id?: string
  rule_name?: string
  is_manual_entry: boolean
  notes?: string
  alternatives: Array<{
    product_id: string
    product_name: string
    manufacturer_name: string
    score: number
  }>
}

export interface BomGenerationResult {
  bom_id: string
  calculation: PanelCalculation
  line_items: BomLineItem[]
  unresolved_requirements: unknown[]
  warnings: string[]
  ml_model_version?: string
  rule_profile_id: string
  rule_profile_version: number
}

export interface BomDocument {
  id: string
  project_name: string
  customer_name?: string
  application_type: string
  bom_type: BomType
  owner_uid: string
  owner_name?: string
  current_revision: number
  current_status: BomStatus
  created_at?: string
  updated_at?: string
  tags: string[]
}

// ─── Rules ────────────────────────────────────────────────────────────────────
export interface ElectricalDefaults {
  power_factor: number
  safety_factor: number
  control_voltage: number
  efficiency_ie3: number
  efficiency_ie5: number
  dol_max_kw: number
  star_delta_max_kw: number
}

export interface QuantityFormula {
  base_multiplier: number
  variable?: 'pump_count' | 'duty_pump_count' | 'standby_pump_count'
  constant: number
}

export interface ComponentRule {
  id: string
  name: string
  description: string
  category: string
  category_id: string
  is_mandatory: boolean
  is_enabled: boolean
  condition?: unknown
  quantity_formula: QuantityFormula
  required_specs: Record<string, unknown>
  notes?: string
}

export interface RuleProfile {
  id: string
  name: string
  description?: string
  is_global: boolean
  owner_uid?: string
  version: number
  status: 'draft' | 'approved' | 'archived'
  electrical_defaults: ElectricalDefaults
  component_rules: ComponentRule[]
  created_at?: string
  updated_at?: string
  published_at?: string
}
