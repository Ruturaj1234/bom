
import { useEffect, useState } from 'react'
import {
  useQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'

import {
  Plus,
  BookOpen,
  Info,
  Save,
  Pencil,
  X,
  ChevronDown,
  ChevronUp,
  Trash2,
  AlertTriangle,
} from 'lucide-react'

import { toast } from 'sonner'
import { rulesService } from '@/services/rulesService'

import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { StatusBadge } from '@/components/ui/Badge'
import { PageLoader } from '@/components/ui/LoadingSpinner'
import { EmptyState } from '@/components/ui/EmptyState'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { formatDate } from '@/lib/utils'

import type {
  RuleProfile,
  ComponentRule,
  ElectricalDefaults,
} from '@/types'


// ─── Quantity variables ────────────────────────────────

const QUANTITY_VARIABLES = [
  { value: '', label: 'Fixed Quantity' },
  { value: 'pump_count', label: 'Pump Count' },
  { value: 'total_pump_count', label: 'Total Pump Count' },
  { value: 'duty_pump_count', label: 'Duty Pumps' },
  { value: 'standby_pump_count', label: 'Standby Pumps' },
  { value: 'dol_pump_count', label: 'DOL Pumps' },
  { value: 'star_delta_pump_count', label: 'Star-Delta Pumps' },
  { value: 'vfd_pump_count', label: 'VFD Pumps' },
  { value: 'enclosure_count', label: 'Enclosure Count' },
  {
    value: 'max_simultaneous_pumps',
    label: 'Maximum Simultaneous Pumps',
  },
]


type EditableRule = Omit<ComponentRule, 'quantity_formula'> & {
  scope?: 'pump' | 'panel' | null

  quantity_formula: {
    base_multiplier: number
    variable?: string | null
    constant: number
  }
}


type EditableProfile = {
  name: string
  description: string
  electrical_defaults: ElectricalDefaults
  component_rules: EditableRule[]
}


const DEFAULT_ELECTRICAL: ElectricalDefaults = {
  power_factor: 0.85,
  safety_factor: 1.25,
  control_voltage: 230,
  efficiency_ie3: 0.90,
  efficiency_ie5: 0.95,
  dol_max_kw: 7.5,
  star_delta_max_kw: 55,
}


function cloneProfile(profile: RuleProfile): EditableProfile {
  return {
    name: profile.name,
    description: profile.description ?? '',

    electrical_defaults: {
      ...DEFAULT_ELECTRICAL,
      ...profile.electrical_defaults,
    },

    component_rules: JSON.parse(
      JSON.stringify(profile.component_rules ?? [])
    ),
  }
}


// ─── Rule Card ─────────────────────────────────────────

function RuleCard({
  rule,
  editing,
  onChange,
  onRemove,
}: {
  rule: EditableRule
  editing: boolean
  onChange: (rule: EditableRule) => void
  onRemove: () => void
}) {

  const [expanded, setExpanded] = useState(false)

  const [specText, setSpecText] = useState(
    JSON.stringify(rule.required_specs ?? {}, null, 2)
  )

  const [specError, setSpecError] = useState('')


  useEffect(() => {
    setSpecText(
      JSON.stringify(rule.required_specs ?? {}, null, 2)
    )

    setSpecError('')
  }, [rule.required_specs, editing])


  const updateFormula = (
    update: Partial<EditableRule['quantity_formula']>
  ) => {
    onChange({
      ...rule,
      quantity_formula: {
        ...rule.quantity_formula,
        ...update,
      },
    })
  }


  const updateSpecifications = () => {

    try {

      const parsed = JSON.parse(specText)

      if (
        parsed === null ||
        typeof parsed !== 'object' ||
        Array.isArray(parsed)
      ) {
        throw new Error(
          'Specifications must be a JSON object.'
        )
      }

      onChange({
        ...rule,
        required_specs: parsed,
      })

      setSpecError('')

      toast.success('Specifications updated in draft')

    } catch {

      setSpecError(
        'Invalid JSON. Correct the specifications before applying.'
      )
    }
  }


  return (

    <div className="border border-slate-200 rounded-md p-4">

      <div className="flex items-start justify-between gap-3">

        <div className="min-w-0 flex-1">

          <div className="flex items-center flex-wrap gap-2 mb-1">

            <span className="text-sm font-medium text-slate-800">
              {rule.name}
            </span>

            {rule.is_mandatory ? (

              <span className="badge badge-blue text-xs">
                Mandatory
              </span>

            ) : (

              <span className="badge badge-slate text-xs">
                Optional
              </span>

            )}

            <span
              className={`text-xs ${
                rule.is_enabled
                  ? 'text-green-600'
                  : 'text-slate-400'
              }`}
            >
              {rule.is_enabled ? 'Enabled' : 'Disabled'}
            </span>

          </div>

          <p className="text-xs text-slate-500 mb-2">
            {rule.description}
          </p>

          <div className="flex flex-wrap gap-2 text-xs">

            <span className="font-mono bg-slate-100 px-2 py-1 rounded text-slate-600">

              Qty = {
                rule.quantity_formula.variable

                  ? `${rule.quantity_formula.base_multiplier} × ${rule.quantity_formula.variable} + ${rule.quantity_formula.constant}`

                  : rule.quantity_formula.constant
              }

            </span>

            <span className="text-slate-400">
              {rule.category}
            </span>

            {rule.scope && (
              <span className="text-slate-400">
                Scope: {rule.scope}
              </span>
            )}

          </div>

        </div>

        <button
          type="button"
          onClick={() => setExpanded(previous => !previous)}
          className="btn-icon"
          aria-label="Expand component rule"
        >

          {expanded
            ? <ChevronUp className="h-4 w-4" />
            : <ChevronDown className="h-4 w-4" />}

        </button>

      </div>


      {expanded && (

        <div className="mt-4 pt-4 border-t border-slate-100 space-y-4">

          {editing ? (

            <>

              <Input
                label="Rule Name"
                value={rule.name}
                onChange={event =>
                  onChange({
                    ...rule,
                    name: event.target.value,
                  })
                }
              />

              <Input
                label="Description"
                value={rule.description}
                onChange={event =>
                  onChange({
                    ...rule,
                    description: event.target.value,
                  })
                }
              />


              {/* Enable and mandatory options */}

              <div className="flex flex-wrap gap-5">

                <label className="flex items-center gap-2 text-sm">

                  <input
                    type="checkbox"
                    checked={rule.is_enabled}
                    disabled={rule.is_mandatory}
                    onChange={event =>
                      onChange({
                        ...rule,
                        is_enabled: event.target.checked,
                      })
                    }
                  />

                  Enable Rule

                </label>

                <label className="flex items-center gap-2 text-sm">

                  <input
                    type="checkbox"
                    checked={rule.is_mandatory}
                    disabled
                    readOnly
                  />

                  Mandatory Component

                </label>

              </div>


              {/* Rule scope */}

              <div>

                <label className="field-label">
                  Execution Scope
                </label>

                <select
                  className="field-input"
                  value={rule.scope ?? ''}
                  onChange={event => {

                    const value = event.target.value

                    onChange({
                      ...rule,
                      scope: value
                        ? value as 'pump' | 'panel'
                        : null,
                    })
                  }}
                >

                  <option value="">
                    Automatic
                  </option>

                  <option value="pump">
                    Per Pump
                  </option>

                  <option value="panel">
                    Entire Panel
                  </option>

                </select>

              </div>


              {/* Quantity formula */}

              <div className="p-3 rounded-md bg-slate-50 space-y-3">

                <p className="text-xs font-semibold text-slate-600 uppercase">
                  Quantity Formula
                </p>

                <div>

                  <label className="field-label">
                    Quantity Based On
                  </label>

                  <select
                    className="field-input"
                    value={rule.quantity_formula.variable ?? ''}
                    onChange={event => {

                      const variable =
                        event.target.value || null

                      updateFormula({
                        variable,
                        base_multiplier: variable
                          ? rule.quantity_formula.base_multiplier || 1
                          : 0,
                      })
                    }}
                  >

                    {QUANTITY_VARIABLES.map(option => (

                      <option
                        key={option.value}
                        value={option.value}
                      >
                        {option.label}
                      </option>

                    ))}

                  </select>

                </div>

                <div className="grid grid-cols-2 gap-3">

                  <Input
                    label="Multiplier"
                    type="number"
                    min={0}
                    step={1}
                    disabled={!rule.quantity_formula.variable}
                    value={rule.quantity_formula.base_multiplier}
                    onChange={event =>
                      updateFormula({
                        base_multiplier: Number(event.target.value),
                      })
                    }
                  />

                  <Input
                    label="Fixed / Extra Quantity"
                    type="number"
                    min={rule.is_mandatory ? 1 : 0}
                    step={1}
                    value={rule.quantity_formula.constant}
                    onChange={event =>
                      updateFormula({
                        constant: Number(event.target.value),
                      })
                    }
                  />

                </div>

              </div>


              {/* Specifications */}

              <div className="space-y-2">

                <label className="field-label">
                  Required Technical Specifications
                </label>

                <textarea
                  className="field-input min-h-[150px] font-mono text-xs"
                  value={specText}
                  onChange={event => {

                    setSpecText(event.target.value)

                    setSpecError(
                      'Click Apply Specifications to save this edit.'
                    )
                  }}
                />

                {specError && (

                  <p className="text-xs text-amber-700">
                    {specError}
                  </p>

                )}

                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={updateSpecifications}
                >
                  Apply Specifications
                </Button>

              </div>


              <div>

                <label className="field-label">
                  Engineering Notes
                </label>

                <textarea
                  className="field-input h-20 resize-none"
                  value={rule.notes ?? ''}
                  onChange={event =>
                    onChange({
                      ...rule,
                      notes: event.target.value,
                    })
                  }
                />

              </div>


              {!rule.is_mandatory && (

                <div className="flex justify-end">

                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    onClick={onRemove}
                  >

                    <Trash2 className="h-3.5 w-3.5" />
                    Remove Rule

                  </Button>

                </div>

              )}

            </>

          ) : (

            <>

              <div>

                <p className="text-xs font-semibold text-slate-600 mb-2">
                  Technical Specifications
                </p>

                <pre className="bg-slate-50 rounded-md p-3 text-xs overflow-auto">

                  {JSON.stringify(
                    rule.required_specs ?? {},
                    null,
                    2
                  )}

                </pre>

              </div>

              {rule.condition && (

                <div>

                  <p className="text-xs font-semibold text-slate-600 mb-2">
                    Rule Condition
                  </p>

                  <pre className="bg-slate-50 rounded-md p-3 text-xs overflow-auto">

                    {JSON.stringify(rule.condition, null, 2)}

                  </pre>

                </div>

              )}

              {rule.notes && (

                <p className="text-xs text-slate-500">
                  {rule.notes}
                </p>

              )}

            </>

          )}

        </div>

      )}

    </div>

  )
}


// ─── Main Rules Page ───────────────────────────────────

export default function RulesPage() {

  const qc = useQueryClient()

  const [createOpen, setCreateOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [newDesc, setNewDesc] = useState('')

  const [selectedId, setSelectedId] = useState<string>()

  const [editing, setEditing] = useState(false)

  const [draft, setDraft] =
    useState<EditableProfile | null>(null)

  const [search, setSearch] = useState('')
  const [optionalOpen, setOptionalOpen] = useState(false)
  const [optionalTemplate, setOptionalTemplate] = useState('')
  const [optionalName, setOptionalName] = useState('')
  const [optionalDescription, setOptionalDescription] = useState('')
  const [optionalQuantity, setOptionalQuantity] = useState('1')


  // ─── Load profiles ───────────────────────────────────

  const {
    data: profiles,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['personal-rules'],
    queryFn: rulesService.personalProfiles,
  })


  const {
    data: globalProfile,
    isLoading: globalLoading,
  } = useQuery({
    queryKey: ['global-rule-active'],
    queryFn: rulesService.activeGlobal,
  })


  const selectedProfile = profiles?.find(
    profile => profile.id === selectedId
  )


  // ─── Create profile ──────────────────────────────────

  const createMutation = useMutation({

    mutationFn: () => {

      if (!globalProfile?.id) {
        throw new Error(
          'No approved global rule profile is available.'
        )
      }

      return rulesService.createPersonal({
        name: newName.trim(),
        description: newDesc.trim(),
        base_profile_id: globalProfile.id,
      })
    },

    onSuccess: profile => {

      toast.success('Personal rule profile created')

      qc.invalidateQueries({
        queryKey: ['personal-rules'],
      })

      setCreateOpen(false)
      setSelectedId(profile.id)

      setNewName('')
      setNewDesc('')

      setEditing(false)
      setDraft(null)
    },

    onError: (error: Error) =>
      toast.error(error.message),
  })


  // ─── Update profile ──────────────────────────────────

  const updateMutation = useMutation({

    mutationFn: ({
      id,
      data,
    }: {
      id: string
      data: EditableProfile
    }) => rulesService.updatePersonal(id, data),

    onSuccess: () => {

      toast.success('Engineering rules saved')

      qc.invalidateQueries({
        queryKey: ['personal-rules'],
      })

      setEditing(false)
      setDraft(null)
    },

    onError: (error: Error) =>
      toast.error(error.message),
  })


  // ─── Delete profile ──────────────────────────────────

  const deleteMutation = useMutation({

    mutationFn: (id: string) =>
      rulesService.deletePersonal(id),

    onSuccess: () => {

      toast.success('Profile deleted')

      setSelectedId(undefined)
      setEditing(false)
      setDraft(null)

      qc.invalidateQueries({
        queryKey: ['personal-rules'],
      })
    },

    onError: (error: Error) =>
      toast.error(error.message),
  })


  // ─── Edit profile ────────────────────────────────────

  const startEditing = () => {

    if (!selectedProfile) return

    setDraft(cloneProfile(selectedProfile))
    setEditing(true)
  }


  const cancelEditing = () => {
    setOptionalOpen(false)

    setDraft(null)
    setEditing(false)
  }


  const selectProfile = (id: string) => {

    if (
      editing &&
      !window.confirm('Discard unsaved changes?')
    ) {
      return
    }

    setOptionalOpen(false)
    setSelectedId(id)
    setEditing(false)
    setDraft(null)
    setSearch('')
  }


  const updateElectricalDefault = (
    key: keyof ElectricalDefaults,
    value: number,
  ) => {

    setDraft(previous => {

      if (!previous) return previous

      return {
        ...previous,
        electrical_defaults: {
          ...previous.electrical_defaults,
          [key]: value,
        },
      }
    })
  }


  const updateRule = (
    index: number,
    rule: EditableRule,
  ) => {

    setDraft(previous => {

      if (!previous) return previous

      return {
        ...previous,
        component_rules: previous.component_rules.map(
          (item, itemIndex) =>
            index === itemIndex ? rule : item
        ),
      }
    })
  }


  const removeRule = (index: number) => {

    if (!draft) return

    if (draft.component_rules[index]?.is_mandatory) {

      toast.error('Mandatory rules cannot be removed.')
      return
    }

    setDraft(previous => {

      if (!previous) return previous

      return {
        ...previous,
        component_rules: previous.component_rules.filter(
          (_, itemIndex) => itemIndex !== index
        ),
      }
    })
  }


  // ─── Add optional rule ───────────────────────────────

  // Clone technical specifications from a known engineering rule.
  // The new rule is independent and never changes the source rule.
  const optionalTemplates = (globalProfile?.component_rules ?? []).filter(
    rule => rule.is_enabled && rule.category_id === 'cat-pilot-light' &&
      Object.keys(rule.required_specs ?? {}).length > 0
  )

  const addOptionalRule = () => {
    if (!draft || !editing) return
    setOptionalTemplate('')
    setOptionalName('')
    setOptionalDescription('')
    setOptionalQuantity('1')
    setOptionalOpen(true)
  }

  const createOptionalRule = () => {
    if (!draft || !editing) return
    const template = optionalTemplates.find(rule => rule.id === optionalTemplate)
    const quantity = Number(optionalQuantity)
    const name = optionalName.trim()
    const description = optionalDescription.trim()
    if (!template || !name || !description || !Number.isInteger(quantity) || quantity < 1 || quantity > 1000) {
      toast.error('Select a template and enter a name, description and quantity (1–1000).')
      return
    }
    const rule: EditableRule = {
      id: `optional-${crypto.randomUUID()}`,
      name,
      description,
      category: template.category,
      category_id: template.category_id,
      scope: 'panel',
      is_mandatory: false,
      is_enabled: true,
      quantity_formula: { base_multiplier: 0, variable: null, constant: quantity },
      required_specs: JSON.parse(JSON.stringify(template.required_specs)),
      notes: 'Additional customer-selected indicator; verify wiring and application before construction.',
    }
    setDraft(previous => previous ? {
      ...previous,
      component_rules: [rule, ...previous.component_rules],
    } : previous)
    setSearch('')
    setOptionalOpen(false)
    toast.success('Optional rule added to draft. Click Save Changes to persist it.')
  }


  // ─── Validate and save ───────────────────────────────

  const saveProfile = () => {

    if (!draft || !selectedId) return

    if (draft.name.trim().length < 2) {

      toast.error(
        'Profile name must contain at least two characters.'
      )

      return
    }

    const defaults = draft.electrical_defaults

    if (
      !Number.isFinite(defaults.power_factor) ||
      defaults.power_factor < 0.5 ||
      defaults.power_factor > 1
    ) {

      toast.error('Power factor must be between 0.5 and 1.')
      return
    }

    if (
      !Number.isFinite(defaults.safety_factor) ||
      defaults.safety_factor < 1 ||
      defaults.safety_factor > 2
    ) {

      toast.error('Safety factor must be between 1 and 2.')
      return
    }

    if (
      !Number.isInteger(defaults.control_voltage) ||
      defaults.control_voltage <= 0
    ) {

      toast.error('Enter a valid control voltage.')
      return
    }

    for (const efficiency of [
      defaults.efficiency_ie3,
      defaults.efficiency_ie5,
    ]) {

      if (
        !Number.isFinite(efficiency) ||
        efficiency <= 0 ||
        efficiency > 1
      ) {

        toast.error('Motor efficiency must be between 0 and 1.')
        return
      }
    }

    if (
      !Number.isFinite(defaults.dol_max_kw) ||
      !Number.isFinite(defaults.star_delta_max_kw) ||
      defaults.dol_max_kw <= 0 ||
      defaults.star_delta_max_kw < defaults.dol_max_kw
    ) {

      toast.error('Invalid starter selection thresholds.')
      return
    }


    for (const rule of draft.component_rules) {

      const formula = rule.quantity_formula

      if (!rule.name.trim() || !rule.category_id) {

        toast.error('Every rule must have a name and category.')
        return
      }

      if (
        !Number.isInteger(formula.base_multiplier) ||
        formula.base_multiplier < 0 ||
        !Number.isInteger(formula.constant) ||
        formula.constant < 0
      ) {

        toast.error(
          `Invalid quantity formula: ${rule.name}`
        )

        return
      }

      if (
        rule.is_mandatory &&
        (
          !rule.is_enabled ||
          (
            formula.constant === 0 &&
            (
              !formula.variable ||
              formula.base_multiplier === 0
            )
          )
        )
      ) {

        toast.error(
          `Mandatory rule cannot be disabled or have zero quantity: ${rule.name}`
        )

        return
      }
    }


    updateMutation.mutate({
      id: selectedId,

      data: {
        ...draft,
        name: draft.name.trim(),
        description: draft.description.trim(),
      },
    })
  }


  if (isLoading) return <PageLoader />


  const currentProfile = editing && draft
    ? draft
    : selectedProfile


  const visibleRules: EditableRule[] =
    currentProfile?.component_rules ?? []


  const electricalFields: Array<{
    key: keyof ElectricalDefaults
    label: string
    step: number
  }> = [

    {
      key: 'power_factor',
      label: 'Power Factor',
      step: 0.01,
    },

    {
      key: 'safety_factor',
      label: 'Safety Factor',
      step: 0.01,
    },

    {
      key: 'control_voltage',
      label: 'Control Voltage (V)',
      step: 1,
    },

    {
      key: 'efficiency_ie3',
      label: 'IE3 Efficiency',
      step: 0.01,
    },

    {
      key: 'efficiency_ie5',
      label: 'IE5 Efficiency',
      step: 0.01,
    },

    {
      key: 'dol_max_kw',
      label: 'DOL Maximum kW',
      step: 0.1,
    },

    {
      key: 'star_delta_max_kw',
      label: 'Star-Delta Maximum kW',
      step: 0.1,
    },
  ]


  return (

    <div className="space-y-5 max-w-6xl">

      {/* Page Header */}

      <div className="section-header">

        <div>

          <h1 className="flex items-center gap-2">

            <BookOpen className="h-5 w-5 text-primary-600" />

            My Engineering Rules

          </h1>

          <p className="text-sm text-slate-500 mt-1">

            Create and customize personal engineering
            profiles for Custom BOM generation.

          </p>

        </div>

        <Button
          onClick={() => setCreateOpen(true)}
          disabled={editing || globalLoading || !globalProfile}
        >

          <Plus className="h-4 w-4" />
          New Profile

        </Button>

      </div>


      {isError && (

        <p className="text-sm text-red-600">
          Personal rule profiles could not be loaded.
        </p>

      )}


      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">

        {/* Profile List */}

        <div className="lg:col-span-4 space-y-2">

          {!profiles?.length ? (

            <EmptyState
              icon={BookOpen}
              title="No rule profiles"
              description="Create a personal profile based on approved global rules."
              action={
                <Button
                  disabled={!globalProfile}
                  onClick={() => setCreateOpen(true)}
                >
                  <Plus className="h-4 w-4" />
                  New Profile
                </Button>
              }
            />

          ) : (

            profiles.map(profile => (

              <button
                key={profile.id}
                onClick={() => selectProfile(profile.id)}
                className={`w-full text-left p-3 rounded-md border transition-colors ${
                  selectedId === profile.id
                    ? 'border-primary-400 bg-primary-50'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >

                <div className="flex items-start justify-between gap-2">

                  <p className="text-sm font-medium text-slate-800">
                    {profile.name}
                  </p>

                  <StatusBadge status={profile.status} />

                </div>

                <p className="text-xs text-slate-500 mt-1">

                  v{profile.version}
                  {' · '}
                  {formatDate(profile.updated_at)}

                </p>

                {profile.description && (

                  <p className="text-xs text-slate-400 mt-1 truncate">
                    {profile.description}
                  </p>

                )}

              </button>

            ))

          )}

        </div>


        {/* Selected Profile */}

        <div className="lg:col-span-8">

          {!currentProfile || !selectedProfile ? (

            <Card>

              <CardBody>

                <EmptyState
                  icon={Info}
                  title="Select a profile"
                  description="Choose a personal engineering profile to view or edit its rules."
                />

              </CardBody>

            </Card>

          ) : (

            <Card>

              <CardHeader>

                <div>

                  <h3>{currentProfile.name}</h3>

                  <p className="text-xs text-slate-500 mt-1">

                    {visibleRules.length} rules
                    {' · '}
                    Version {selectedProfile.version}

                  </p>

                </div>


                <div className="flex gap-2">

                  {editing ? (

                    <>

                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={cancelEditing}
                      >
                        <X className="h-4 w-4" />
                        Cancel
                      </Button>

                      <Button
                        size="sm"
                        onClick={saveProfile}
                        loading={updateMutation.isPending}
                      >
                        <Save className="h-4 w-4" />
                        Save Changes
                      </Button>

                    </>

                  ) : (

                    <>

                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={startEditing}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit Rules
                      </Button>

                      <Button
                        size="sm"
                        variant="danger"
                        loading={deleteMutation.isPending}
                        onClick={() => {

                          if (
                            window.confirm(
                              `Delete "${selectedProfile.name}"?`
                            )
                          ) {
                            deleteMutation.mutate(
                              selectedProfile.id
                            )
                          }
                        }}
                      >
                        Delete
                      </Button>

                    </>

                  )}

                </div>

              </CardHeader>


              <CardBody className="space-y-4">

                {/* Profile Details */}

                {editing && draft && (

                  <div className="space-y-3">

                    <Input
                      label="Profile Name"
                      value={draft.name}
                      onChange={event =>
                        setDraft(previous =>
                          previous
                            ? {
                                ...previous,
                                name: event.target.value,
                              }
                            : previous
                        )
                      }
                    />

                    <Input
                      label="Description"
                      value={draft.description}
                      onChange={event =>
                        setDraft(previous =>
                          previous
                            ? {
                                ...previous,
                                description: event.target.value,
                              }
                            : previous
                        )
                      }
                    />

                  </div>

                )}


                {/* Electrical Defaults */}

                <div className="p-4 bg-slate-50 rounded-md">

                  <p className="text-xs font-semibold text-slate-600 mb-3 uppercase tracking-wide">

                    Electrical Defaults

                  </p>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">

                    {electricalFields.map(field => (

                      editing && draft ? (

                        <Input
                          key={field.key}
                          label={field.label}
                          type="number"
                          step={field.step}
                          value={
                            draft.electrical_defaults[field.key]
                          }
                          onChange={event =>
                            updateElectricalDefault(
                              field.key,
                              Number(event.target.value)
                            )
                          }
                        />

                      ) : (

                        <div key={field.key}>

                          <p className="text-xs text-slate-500">

                            {field.label}

                          </p>

                          <p className="text-sm font-mono font-medium">

                            {String(
                              currentProfile.electrical_defaults?.[field.key]
                                ?? DEFAULT_ELECTRICAL[field.key]
                            )}

                          </p>

                        </div>

                      )

                    ))}

                  </div>

                </div>


                {/* Engineering warning */}

                {editing && (

                  <div className="flex items-start gap-2 p-3 bg-yellow-50 border border-yellow-200 rounded-md">

                    <AlertTriangle className="h-4 w-4 text-yellow-600 shrink-0" />

                    <p className="text-xs text-yellow-800">

                      Changes affect only this personal profile.
                      Global engineering rules remain unchanged.
                      All modified quantities and specifications
                      require engineering review.

                    </p>

                  </div>

                )}


                {/* Rule Search */}

                <div className="flex items-end gap-3">

                  <div className="flex-1">

                    <Input
                      label="Search Component Rules"
                      placeholder="Search contactor, MCB, terminal..."
                      value={search}
                      onChange={event =>
                        setSearch(event.target.value)
                      }
                    />

                  </div>

                  {editing && (

                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={addOptionalRule}
                    >
                      <Plus className="h-4 w-4" />
                      Add Optional Rule
                    </Button>

                  )}

                </div>


                {/* Component Rules */}

                <div className="space-y-3">

                  {visibleRules.map((rule, index) => {

                    const query = search.toLowerCase().trim()

                    if (
                      query &&
                      !`${rule.name} ${rule.category} ${rule.description}`
                        .toLowerCase()
                        .includes(query)
                    ) {
                      return null
                    }

                    return (

                      <RuleCard
                        key={rule.id}
                        rule={rule}
                        editing={editing}
                        onChange={updated =>
                          updateRule(index, updated)
                        }
                        onRemove={() => removeRule(index)}
                      />

                    )
                  })}

                </div>

              </CardBody>

            </Card>

          )}

        </div>

      </div>


      {/* Create Optional Rule Modal */}
      <Modal open={optionalOpen} onClose={() => setOptionalOpen(false)} title="Add Optional Rule">
        <div className="space-y-4">
          <p className="text-xs text-slate-500">
            Create an additional panel indicator using specifications from an approved rule.
            Existing mandatory rules remain unchanged.
          </p>
          <div>
            <label className="field-label">Component template</label>
            <select className="field-input" value={optionalTemplate} onChange={event => {
              const id = event.target.value
              setOptionalTemplate(id)
              const template = optionalTemplates.find(rule => rule.id === id)
              if (template) {
                setOptionalName(`Additional ${template.name}`)
                setOptionalDescription(`Additional customer-selected indicator: ${template.name}`)
              }
            }}>
              <option value="">Select an indicator</option>
              {optionalTemplates.map(rule => <option key={rule.id} value={rule.id}>{rule.name}</option>)}
            </select>
            {!optionalTemplates.length && <p className="text-xs text-amber-700 mt-1">No enabled pilot light template is available in the approved global profile.</p>}
          </div>
          <Input label="Rule Name" value={optionalName} onChange={event => setOptionalName(event.target.value)} />
          <Input label="Description" value={optionalDescription} onChange={event => setOptionalDescription(event.target.value)} />
          <Input label="Quantity per panel" type="number" min={1} max={1000} step={1} value={optionalQuantity} onChange={event => setOptionalQuantity(event.target.value)} />
          <p className="text-xs text-slate-500">Scope: Entire panel · Optional · Enabled. Technical specifications are copied from the selected template.</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOptionalOpen(false)}>Cancel</Button>
            <Button type="button" onClick={createOptionalRule} disabled={!optionalTemplate || !optionalName.trim() || !optionalDescription.trim()}>Add Rule</Button>
          </div>
        </div>
      </Modal>

      {/* Create Profile Modal */}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Rule Profile"
      >

        <div className="space-y-4">

          <Input
            label="Profile Name"
            value={newName}
            onChange={event =>
              setNewName(event.target.value)
            }
            placeholder="e.g. Custom Booster Panel Rules"
          />

          <Input
            label="Description (optional)"
            value={newDesc}
            onChange={event =>
              setNewDesc(event.target.value)
            }
          />

          {globalProfile && (

            <div className="flex items-start gap-2 text-xs text-slate-500">

              <Info className="h-4 w-4 shrink-0" />

              <p>

                This profile will be cloned from
                {' '}
                <strong>{globalProfile.name}</strong>
                {' '}
                (v{globalProfile.version}).
                Changes will not modify the global profile.

              </p>

            </div>

          )}

          <div className="flex justify-end gap-2">

            <Button
              variant="secondary"
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </Button>

            <Button
              onClick={() => createMutation.mutate()}
              loading={createMutation.isPending}
              disabled={
                newName.trim().length < 2 ||
                !globalProfile
              }
            >
              Create Profile
            </Button>

          </div>

        </div>

      </Modal>

    </div>

  )
}
