
import { useEffect, useMemo, useState } from 'react'
import { useForm, useFieldArray } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useNavigate } from 'react-router-dom'
import {
  Plus,
  Trash2,
  Settings,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Package,
  SlidersHorizontal,
} from 'lucide-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'

import { bomService } from '@/services/bomService'
import { rulesService } from '@/services/rulesService'

import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Input'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'

import type {
  CustomBomInput,
  ComponentRule,
} from '@/types'


// ─── Validation ─────────────────────────────────────────

const pumpSchema = z.object({
  index: z.number(),

  motor_kw: z.coerce
    .number()
    .positive()
    .max(1000),

  efficiency_class: z.enum(['IE3', 'IE5']),

  starter_type: z.enum([
    'auto',
    'DOL',
    'STAR_DELTA',
    'VFD',
  ]),

  rated_current_a: z.union([
    z.literal(''),
    z.coerce.number().positive(),
  ]).optional(),

  duty: z.enum(['duty', 'standby']),
})


const schema = z.object({

  project_name: z.string()
    .trim()
    .min(1, 'Project name is required')
    .max(200),

  customer_name: z.string().optional(),

  application_type: z.enum([
    'Drain',
    'Booster',
    'HVAC',
  ]),

  supply_voltage: z.coerce
    .number()
    .int()
    .positive(),

  panel_type: z.enum([
    'STANDARD_IP54',
    'STANDARD_NO_IP',
    'NONSTD_IP65',
    'NONSTD_NO_IP',
  ]),

  control_voltage: z.coerce
    .number()
    .int()
    .positive(),

  power_factor: z.coerce
    .number()
    .min(0.5)
    .max(1.0),

  installation: z.enum([
    'indoor',
    'outdoor',
  ]),

  rule_profile_id: z.string().optional(),

  pumps: z.array(pumpSchema)
    .min(1)
    .max(8),

})


type FormValues = z.infer<typeof schema>


type ManufacturerPreference = {
  categoryId: string
  manufacturerId: string
}


type SpareComponent = {
  categoryId: string
  quantity: number
}


// ─── Existing catalogue manufacturers ──────────────────

const MANUFACTURERS = [
  { value: 'mfg-abb', label: 'ABB' },
  { value: 'mfg-elmex', label: 'ELMEX' },
  { value: 'mfg-rittal', label: 'RITTAL' },
  { value: 'mfg-teknic', label: 'TEKNIC' },
  { value: 'mfg-gic', label: 'GIC' },
  { value: 'mfg-wilo', label: 'WILO' },
  { value: 'mfg-hicool', label: 'HICOOL' },
  { value: 'mfg-nhp', label: 'NHP' },
  { value: 'mfg-sahara', label: 'SAHARA' },
  { value: 'mfg-selec', label: 'Selec' },
  { value: 'mfg-schutz', label: 'SCHUTZ' },
  { value: 'mfg-jainson', label: 'JAINSON' },
  { value: 'mfg-trinitytch', label: 'TRINITY TOUCH' },
  { value: 'mfg-reputed', label: 'Reputed' },
]


const CATEGORY_NAMES: Record<string, string> = {
  'cat-contactor': 'Contactor',
  'cat-mpcb': 'MPCB',
  'cat-mccb': 'MCCB',
  'cat-mcb': 'MCB',
  'cat-vfd': 'VFD',
  'cat-smps': 'SMPS',
  'cat-ct': 'Current Transformer',
  'cat-ct-terminal': 'CT Shorting Terminal',
  'cat-estop': 'Emergency Stop',
  'cat-mfm': 'Multi-Function Meter',
  'cat-spp': 'Single Phase Preventor',
  'cat-plc-controller': 'PLC Controller',
  'cat-mpcb-addon': 'MPCB Addon Block',
}


function getCategoryName(categoryId: string): string {

  if (CATEGORY_NAMES[categoryId]) {
    return CATEGORY_NAMES[categoryId]
  }

  return categoryId
    .replace(/^cat-/, '')
    .split('-')
    .map(word =>
      word.charAt(0).toUpperCase() + word.slice(1)
    )
    .join(' ')
}


// ─── Custom BOM Page ───────────────────────────────────

export default function CustomBomPage() {

  const navigate = useNavigate()

  const [showAdvanced, setShowAdvanced] = useState(false)

  const [manufacturerPreferences, setManufacturerPreferences] =
    useState<ManufacturerPreference[]>([])

  const [spareComponents, setSpareComponents] =
    useState<SpareComponent[]>([])

  const [optionalComponents, setOptionalComponents] =
    useState<string[]>([])

  const [maxSimultaneousPumps, setMaxSimultaneousPumps] =
    useState('')

  const [notes, setNotes] = useState('')
  const [aiText, setAiText] = useState('')
  const [appliedSuggestions, setAppliedSuggestions] = useState<number[]>([])


  // ─── Load engineering profiles ───────────────────────

  const {
    data: profiles,
    isLoading: profilesLoading,
    isError: profilesError,
  } = useQuery({
    queryKey: ['personal-rules'],
    queryFn: rulesService.personalProfiles,
  })


  const {
    data: globalProfile,
    isLoading: globalLoading,
    isError: globalError,
  } = useQuery({
    queryKey: ['global-rule-active'],
    queryFn: rulesService.activeGlobal,
  })


  // ─── Form ────────────────────────────────────────────

  const {
    register,
    control,
    handleSubmit,
    setValue,
    getValues,
    watch,
    formState: { errors },
  } = useForm<FormValues>({

    resolver: zodResolver(schema),

    defaultValues: {

      project_name: '',
      customer_name: '',

      application_type: 'Booster',

      supply_voltage: 415,
      control_voltage: 230,

      power_factor: 0.85,

      panel_type: 'STANDARD_IP54',
      installation: 'indoor',

      rule_profile_id: '',

      pumps: [
        {
          index: 0,
          motor_kw: 5.5,
          efficiency_class: 'IE3',
          starter_type: 'auto',
          duty: 'duty',
          rated_current_a: '',
        },
      ],
    },
  })


  const { fields, append, remove } = useFieldArray({
    control,
    name: 'pumps',
  })


  const selectedProfileId = watch('rule_profile_id')


  const selectedProfile = useMemo(() => {

    if (selectedProfileId) {

      return profiles?.find(
        profile => profile.id === selectedProfileId
      )
    }

    return globalProfile

  }, [
    selectedProfileId,
    profiles,
    globalProfile,
  ])


  // ─── Apply selected profile defaults ─────────────────

  useEffect(() => {

    if (!selectedProfile) return

    const defaults = selectedProfile.electrical_defaults

    if (defaults?.control_voltage !== undefined) {

      setValue(
        'control_voltage',
        defaults.control_voltage,
        { shouldValidate: true }
      )
    }

    if (defaults?.power_factor !== undefined) {

      setValue(
        'power_factor',
        defaults.power_factor,
        { shouldValidate: true }
      )
    }

    setOptionalComponents([])
    setManufacturerPreferences([])
    setSpareComponents([])

  }, [selectedProfile, setValue])


  // ─── Available component categories ─────────────────

  const categoryOptions = useMemo(() => {

    const rules = selectedProfile?.component_rules ?? []

    const categoryIds = Array.from(
      new Set(
        rules
          .filter(rule => rule.is_enabled)
          .map(rule => rule.category_id)
      )
    )

    return categoryIds
      .map(id => ({
        value: id,
        label: getCategoryName(id),
      }))
      .sort((a, b) =>
        a.label.localeCompare(b.label)
      )

  }, [selectedProfile])


  const optionalRules = useMemo(() => {

    return (
      selectedProfile?.component_rules ?? []
    ).filter(
      (rule: ComponentRule) =>
        !rule.is_mandatory && rule.is_enabled
    )

  }, [selectedProfile])


  // ─── Manufacturer preferences ───────────────────────

  const addManufacturerPreference = () => {

    setManufacturerPreferences(previous => [

      ...previous,

      {
        categoryId: '',
        manufacturerId: '',
      },

    ])
  }


  const updateManufacturerPreference = (
    index: number,
    key: keyof ManufacturerPreference,
    value: string,
  ) => {

    setManufacturerPreferences(previous =>

      previous.map((item, itemIndex) =>

        itemIndex === index

          ? { ...item, [key]: value }

          : item
      )
    )
  }


  const removeManufacturerPreference = (
    index: number
  ) => {

    setManufacturerPreferences(previous =>
      previous.filter(
        (_, itemIndex) => itemIndex !== index
      )
    )
  }


  // ─── Spare components ────────────────────────────────

  const addSpareComponent = () => {

    setSpareComponents(previous => [

      ...previous,

      {
        categoryId: '',
        quantity: 1,
      },

    ])
  }


  const updateSpareComponent = (
    index: number,
    update: Partial<SpareComponent>,
  ) => {

    setSpareComponents(previous =>

      previous.map((item, itemIndex) =>

        itemIndex === index

          ? { ...item, ...update }

          : item
      )
    )
  }


  const removeSpareComponent = (index: number) => {

    setSpareComponents(previous =>
      previous.filter(
        (_, itemIndex) => itemIndex !== index
      )
    )
  }


  // ─── Optional components ─────────────────────────────

  const toggleOptionalComponent = (ruleId: string) => {

    setOptionalComponents(previous =>

      previous.includes(ruleId)

        ? previous.filter(id => id !== ruleId)

        : [...previous, ruleId]
    )
  }


  // Fetch proposals only. Apply each supported change after explicit review.
  const proposal = useMutation({
    mutationFn: (request: { instructions: string; pump_count: number; application_type: string }) =>
      rulesService.proposeCustom(request),
    onError: (error: Error) => toast.error(error.message),
  })

  const pumpIdentity = fields.map(field => field.id).join(',')
  const applicationType = watch('application_type')
  const [proposalContext, setProposalContext] = useState('')
  const currentContext = JSON.stringify([selectedProfile?.id, selectedProfile?.version, pumpIdentity, applicationType])
  const staleProposal = proposalContext !== currentContext

  type Suggestion = {
    original_text?: unknown
    type?: unknown
    status?: unknown
    notes?: unknown
    proposed_change?: unknown
  }
  const asObject = (value: unknown): Record<string, unknown> | undefined =>
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown> : undefined

  const response = asObject(proposal.data?.proposed_changes)
  const suggestions: Suggestion[] = Array.isArray(response?.detected_requirements)
    ? response.detected_requirements.map(item => asObject(item) ?? {}) : []
  const hasConflicts = !Array.isArray(response?.conflicts) || response.conflicts.length > 0

  const normalize = (value: unknown) => typeof value === 'string'
    ? value.toLowerCase().replace(/[^a-z0-9]/g, '') : ''
  const resolveOption = (value: unknown, options: {value: string; label: string}[]) => {
    const key = normalize(value)
    if (!key) return undefined
    const matches = options.filter(option => normalize(option.value) === key || normalize(option.label) === key)
    return matches.length === 1 ? matches[0] : undefined
  }

  // Only explicit, supported fields may be changed by an AI proposal.
  // No dynamic form paths, arbitrary rule changes, or safety overrides.
  const prepareSuggestion = (suggestion: Suggestion): { label: string; apply: () => void } | undefined => {
    if (suggestion.status !== 'proposed') return undefined
    const change = asObject(suggestion.proposed_change)
    if (!change) return undefined
    const { field, value, pump_index, category_id } = change
    const number = typeof value === 'number' ? value : NaN
    const opts = { shouldValidate: true, shouldDirty: true, shouldTouch: true }

    if (field === 'starter_type' && suggestion.type === 'starter_type') {
      if (typeof pump_index !== 'number' || !Number.isInteger(pump_index) || pump_index < 0 || pump_index >= fields.length) return undefined
      if (value !== 'auto' && value !== 'DOL' && value !== 'STAR_DELTA' && value !== 'VFD') return undefined
      const path = `pumps.${pump_index}.starter_type` as const
      return { label: `Pump ${pump_index + 1}: ${getValues(path)} → ${value}`, apply: () => setValue(path, value, opts) }
    }
    if (pump_index != null) return undefined
    if (field === 'power_factor' && suggestion.type === 'configuration' && number >= 0.5 && number <= 1) {
      return { label: `Power factor → ${number}`, apply: () => { setShowAdvanced(true); setValue('power_factor', number, opts) } }
    }
    if ((field === 'control_voltage' || field === 'supply_voltage') && (suggestion.type === 'voltage' || suggestion.type === 'configuration') && Number.isInteger(number) && number > 0) {
      return { label: `${field.replace(/_/g, ' ')} → ${number} V`, apply: () => { setShowAdvanced(true); setValue(field, number, opts) } }
    }
    if (field === 'installation' && suggestion.type === 'configuration' && (value === 'indoor' || value === 'outdoor')) {
      return { label: `Installation → ${value}`, apply: () => { setShowAdvanced(true); setValue('installation', value, opts) } }
    }
    if (field === 'max_simultaneous_pumps' && suggestion.type === 'configuration' && Number.isInteger(number) && number >= 1 && number <= fields.length) {
      return { label: `Maximum simultaneous pumps → ${number}`, apply: () => { setShowAdvanced(true); setMaxSimultaneousPumps(String(number)) } }
    }
    if (suggestion.type === 'manufacturer_preference' && ['manufacturer_preference', 'preferred_manufacturers', 'manufacturer_id', 'manufacturer'].includes(String(field))) {
      const category = resolveOption(category_id, categoryOptions)
      const manufacturer = resolveOption(value, MANUFACTURERS)
      if (!category || !manufacturer) return undefined
      return { label: `${category.label}: prefer ${manufacturer.label}`, apply: () => setManufacturerPreferences(previous => [...previous.filter(item => item.categoryId !== category.value), { categoryId: category.value, manufacturerId: manufacturer.value }]) }
    }
    // Category quantities are extra quantities, not total BOM quantities.
    // Only explicit spare_quantities proposals can populate this field.
    if ((suggestion.type === 'quantity' || suggestion.type === 'add_component') && field === 'spare_quantities' && Number.isInteger(number) && number >= 1 && number <= 1000) {
      const category = resolveOption(category_id, categoryOptions)
      if (!category) return undefined
      return { label: `${category.label}: set extra quantity to ${number}`, apply: () => setSpareComponents(previous => [...previous.filter(item => item.categoryId !== category.value), { categoryId: category.value, quantity: number }]) }
    }
    return undefined
  }

  const applySuggestion = (suggestion: Suggestion, index: number) => {
    if (proposal.isPending || staleProposal || hasConflicts || appliedSuggestions.includes(index)) return
    const action = prepareSuggestion(suggestion)
    if (!action) { toast.error('This suggestion requires manual review.'); return }
    action.apply()
    setAppliedSuggestions(previous => [...previous, index])
    toast.success('Suggestion applied to form. Review before generating BOM.')
  }

  // ─── Generate Custom BOM ──────────────────────────────

  const mutation = useMutation({

    mutationFn: (data: CustomBomInput) =>
      bomService.generateCustom(data),

    onSuccess: result => {

      toast.success('Custom BOM generated')

      navigate(`/bom/${result.bom_id}`)
    },

    onError: (error: Error) => {

      toast.error(error.message)
    },
  })


  const onSubmit = (values: FormValues) => {

    if (selectedProfileId && !selectedProfile) {

      toast.error(
        'Selected rule profile is not available.'
      )

      return
    }

    if (!selectedProfile) {

      toast.error(
        'No engineering rule profile is available.'
      )

      return
    }

    if (!selectedProfile.component_rules?.length) {

      toast.error(
        'Selected profile does not contain component rules.'
      )

      return
    }


    // Validate maximum simultaneous pumps

    let simultaneousPumps: number | undefined

    if (maxSimultaneousPumps.trim() !== '') {

      simultaneousPumps = Number(
        maxSimultaneousPumps
      )

      if (
        !Number.isInteger(simultaneousPumps) ||
        simultaneousPumps < 1 ||
        simultaneousPumps > values.pumps.length
      ) {

        toast.error(
          `Simultaneous pumps must be between 1 and ${values.pumps.length}.`
        )

        return
      }
    }


    // Build manufacturer preferences

    const preferredManufacturers: Record<string, string> = {}

    for (const preference of manufacturerPreferences) {

      if (
        !preference.categoryId ||
        !preference.manufacturerId
      ) {

        toast.error(
          'Complete all manufacturer preferences.'
        )

        return
      }

      if (
        preferredManufacturers[preference.categoryId]
      ) {

        toast.error(
          'Select only one preferred manufacturer per category.'
        )

        return
      }

      preferredManufacturers[
        preference.categoryId
      ] = preference.manufacturerId
    }


    // Build spare quantities

    const spareQuantities: Record<string, number> = {}

    for (const component of spareComponents) {

      if (!component.categoryId) {

        toast.error(
          'Select a category for every spare component.'
        )

        return
      }

      if (
        !Number.isInteger(component.quantity) ||
        component.quantity < 1 ||
        component.quantity > 1000
      ) {

        toast.error(
          'Spare quantity must be between 1 and 1000.'
        )

        return
      }

      if (
        spareQuantities[component.categoryId]
      ) {

        toast.error(
          'Do not select the same spare category twice.'
        )

        return
      }

      spareQuantities[
        component.categoryId
      ] = component.quantity
    }


    // Prepare final backend payload

    const input: CustomBomInput = {

      project_name: values.project_name,

      customer_name:
        values.customer_name?.trim() || undefined,

      application_type: values.application_type,

      supply_voltage: values.supply_voltage,

      panel_type: values.panel_type,

      control_voltage: values.control_voltage,

      power_factor: values.power_factor,

      installation: values.installation,

      rule_profile_id:
        values.rule_profile_id || undefined,

      max_simultaneous_pumps: simultaneousPumps,

      pumps: values.pumps.map((pump, index) => ({

        ...pump,

        index,

        rated_current_a:
          pump.rated_current_a
            ? Number(pump.rated_current_a)
            : undefined,

      })),

      preferred_manufacturers:
        preferredManufacturers,

      spare_quantities:
        spareQuantities,

      optional_component_ids:
        optionalComponents,

      notes:
        notes.trim() || undefined,
    }


    mutation.mutate(input)
  }


  // ─── UI ──────────────────────────────────────────────

  return (

    <div className="max-w-4xl space-y-5">

      {/* Page header */}

      <div>

        <h1 className="flex items-center gap-2">

          <Settings className="h-5 w-5 text-primary-600" />

          Custom BOM

        </h1>

        <p className="text-sm text-slate-500 mt-1">

          Configure engineering parameters, personal rules
          and project-specific component requirements.

        </p>

      </div>


      <form
        onSubmit={handleSubmit(onSubmit)}
        className="space-y-5"
      >


        {/* Project details */}

        <Card>

          <CardHeader>
            <h3>Project Details</h3>
          </CardHeader>

          <CardBody className="grid grid-cols-1 sm:grid-cols-2 gap-4">

            <Input
              label="Project Name"
              error={errors.project_name?.message}
              {...register('project_name')}
            />

            <Input
              label="Customer Name (optional)"
              {...register('customer_name')}
            />

            <Select
              label="Application Type"
              options={[
                { value: 'Booster', label: 'Booster' },
                { value: 'Drain', label: 'Drain' },
                { value: 'HVAC', label: 'HVAC' },
              ]}
              {...register('application_type')}
            />

            <Select
              label="Panel Type"
              options={[
                {
                  value: 'STANDARD_IP54',
                  label: 'Standard — IP54',
                },
                {
                  value: 'STANDARD_NO_IP',
                  label: 'Standard — No IP',
                },
                {
                  value: 'NONSTD_IP65',
                  label: 'Non-Standard — IP65',
                },
                {
                  value: 'NONSTD_NO_IP',
                  label: 'Non-Standard — No IP',
                },
              ]}
              {...register('panel_type')}
            />

          </CardBody>

        </Card>


        {/* Engineering rule profile */}

        <Card>

          <CardHeader>

            <h3>Engineering Rule Profile</h3>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => navigate('/rules')}
            >
              Manage Rules
            </Button>

          </CardHeader>

          <CardBody className="space-y-3">

            {profilesLoading || globalLoading ? (

              <p className="text-sm text-slate-500">
                Loading engineering profiles...
              </p>

            ) : (

              <>

                <Select
                  label="Rule Profile"
                  options={[
                    {
                      value: '',
                      label: 'Use approved global rules',
                    },

                    ...(profiles ?? []).map(profile => ({
                      value: profile.id,
                      label:
                        `${profile.name} (v${profile.version})`,
                    })),
                  ]}
                  {...register('rule_profile_id')}
                />

                {profilesError && (

                  <p className="text-xs text-red-600">
                    Personal profiles could not be loaded.
                  </p>

                )}

                {globalError && (

                  <p className="text-xs text-red-600">
                    Active global profile could not be loaded.
                  </p>

                )}

                {selectedProfile && (

                  <div className="bg-slate-50 border border-slate-200 rounded-md p-3">

                    <p className="text-sm font-medium text-slate-700">

                      {selectedProfile.name}

                    </p>

                    <p className="text-xs text-slate-500 mt-1">

                      Version {selectedProfile.version}
                      {' · '}
                      {selectedProfile.component_rules?.length ?? 0}
                      {' engineering rules'}
                      {' · '}
                      {
                        selectedProfile.is_global
                          ? 'Global profile'
                          : 'Personal profile'
                      }

                    </p>

                  </div>

                )}

                {!profiles?.length && (

                  <p className="text-xs text-slate-500">

                    No personal profiles available. Create one
                    from Manage Rules to customize engineering rules.

                  </p>

                )}

              </>

            )}

          </CardBody>

        </Card>


        {/* Electrical parameters */}

        <Card>

          <CardHeader>

            <h3>Electrical Parameters</h3>

            <button
              type="button"
              onClick={() =>
                setShowAdvanced(previous => !previous)
              }
              className="btn-ghost btn-sm"
            >

              {
                showAdvanced
                  ? <ChevronUp className="h-4 w-4" />
                  : <ChevronDown className="h-4 w-4" />
              }

              {showAdvanced ? 'Hide' : 'Show'} Advanced

            </button>

          </CardHeader>


          <CardBody className="grid grid-cols-1 sm:grid-cols-2 gap-4">

            <Input
              label="Supply Voltage (V)"
              type="number"
              min={1}
              error={errors.supply_voltage?.message}
              {...register('supply_voltage')}
            />

            {showAdvanced && (

              <>

                <Input
                  label="Control Voltage (V)"
                  type="number"
                  min={1}
                  error={errors.control_voltage?.message}
                  {...register('control_voltage')}
                />

                <Input
                  label="Power Factor"
                  type="number"
                  step="0.01"
                  min={0.5}
                  max={1}
                  error={errors.power_factor?.message}
                  {...register('power_factor')}
                />

                <Select
                  label="Installation"
                  options={[
                    {
                      value: 'indoor',
                      label: 'Indoor',
                    },
                    {
                      value: 'outdoor',
                      label: 'Outdoor',
                    },
                  ]}
                  {...register('installation')}
                />

                <Input
                  label="Maximum Simultaneous Pumps"
                  type="number"
                  min={1}
                  max={fields.length}
                  value={maxSimultaneousPumps}
                  placeholder="Automatic"
                  onChange={event =>
                    setMaxSimultaneousPumps(
                      event.target.value
                    )
                  }
                />

                <div className="sm:col-span-2 text-xs text-slate-500">

                  Leave simultaneous pumps blank to use
                  automatic electrical calculations.

                </div>

              </>

            )}

          </CardBody>

        </Card>


        {/* Pump configurations */}

        <Card>

          <CardHeader>

            <h3>Pump Configurations</h3>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={fields.length >= 8}
              onClick={() => append({

                index: fields.length,

                motor_kw: 5.5,

                efficiency_class: 'IE3',

                starter_type: 'auto',

                duty: 'duty',

                rated_current_a: '',

              })}
            >

              <Plus className="h-3.5 w-3.5" />

              Add Pump

            </Button>

          </CardHeader>


          <CardBody className="space-y-4">

            {fields.map((field, index) => (

              <div
                key={field.id}
                className="border border-slate-200 rounded-md p-4"
              >

                <div className="flex items-center justify-between mb-3">

                  <span className="text-sm font-medium">

                    Pump {index + 1}

                  </span>

                  {fields.length > 1 && (

                    <button
                      type="button"
                      onClick={() => remove(index)}
                      className="btn-icon text-red-400"
                      aria-label={`Remove pump ${index + 1}`}
                    >

                      <Trash2 className="h-4 w-4" />

                    </button>

                  )}

                </div>


                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">

                  <Input
                    label="Motor kW"
                    type="number"
                    step="0.1"
                    error={
                      errors.pumps?.[index]?.motor_kw?.message
                    }
                    {...register(`pumps.${index}.motor_kw`)}
                  />

                  <Select
                    label="Efficiency"
                    options={[
                      { value: 'IE3', label: 'IE3' },
                      { value: 'IE5', label: 'IE5' },
                    ]}
                    {...register(
                      `pumps.${index}.efficiency_class`
                    )}
                  />

                  <Select
                    label="Starter"
                    options={[
                      {
                        value: 'auto',
                        label: 'Auto-select',
                      },
                      {
                        value: 'DOL',
                        label: 'DOL',
                      },
                      {
                        value: 'STAR_DELTA',
                        label: 'Star-Delta',
                      },
                      {
                        value: 'VFD',
                        label: 'VFD',
                      },
                    ]}
                    {...register(
                      `pumps.${index}.starter_type`
                    )}
                  />

                  <Select
                    label="Duty"
                    options={[
                      {
                        value: 'duty',
                        label: 'Duty',
                      },
                      {
                        value: 'standby',
                        label: 'Standby',
                      },
                    ]}
                    {...register(`pumps.${index}.duty`)}
                  />

                  <Input
                    label="Nameplate Current (A)"
                    type="number"
                    step="0.1"
                    placeholder="Automatic"
                    error={
                      errors.pumps?.[index]?.rated_current_a?.message
                    }
                    {...register(
                      `pumps.${index}.rated_current_a`
                    )}
                  />

                </div>

              </div>

            ))}

          </CardBody>

        </Card>


        {/* Manufacturer preferences */}

        <Card>

          <CardHeader>

            <h3 className="flex items-center gap-2">

              <SlidersHorizontal className="h-4 w-4 text-slate-500" />

              Manufacturer Preferences

            </h3>

            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!categoryOptions.length}
              onClick={addManufacturerPreference}
            >

              <Plus className="h-3.5 w-3.5" />

              Add Preference

            </Button>

          </CardHeader>


          <CardBody className="space-y-3">

            <p className="text-xs text-slate-500">

              Prefer a specific manufacturer for selected
              component categories. Technical compatibility
              remains the first priority.

            </p>

            {!manufacturerPreferences.length && (

              <div className="border border-dashed border-slate-200 rounded-md p-5 text-center">

                <p className="text-sm text-slate-500">

                  No manufacturer preferences selected.

                </p>

                <p className="text-xs text-slate-400 mt-1">

                  The system will select suitable products automatically.

                </p>

              </div>

            )}


            {manufacturerPreferences.map((item, index) => (

              <div
                key={index}
                className="grid grid-cols-[1fr_1fr_auto] items-end gap-3 border border-slate-200 rounded-md p-3"
              >

                <Select
                  label="Component Category"
                  value={item.categoryId}
                  options={[
                    {
                      value: '',
                      label: 'Select category',
                    },
                    ...categoryOptions,
                  ]}
                  onChange={event =>
                    updateManufacturerPreference(
                      index,
                      'categoryId',
                      event.target.value
                    )
                  }
                />

                <Select
                  label="Preferred Manufacturer"
                  value={item.manufacturerId}
                  options={[
                    {
                      value: '',
                      label: 'Select manufacturer',
                    },
                    ...MANUFACTURERS,
                  ]}
                  onChange={event =>
                    updateManufacturerPreference(
                      index,
                      'manufacturerId',
                      event.target.value
                    )
                  }
                />

                <button
                  type="button"
                  className="btn-icon text-red-400 mb-1"
                  onClick={() =>
                    removeManufacturerPreference(index)
                  }
                  aria-label="Remove manufacturer preference"
                >

                  <Trash2 className="h-4 w-4" />

                </button>

              </div>

            ))}

          </CardBody>

        </Card>


        {/* Extra component quantities */}

        <Card>

          <CardHeader>

            <h3 className="flex items-center gap-2">

              <Package className="h-4 w-4 text-slate-500" />

              Extra / Spare Components

            </h3>

            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!categoryOptions.length}
              onClick={addSpareComponent}
            >

              <Plus className="h-3.5 w-3.5" />

              Add Spare

            </Button>

          </CardHeader>


          <CardBody className="space-y-3">

            <p className="text-xs text-slate-500">

              Request additional quantities beyond the
              automatically calculated BOM.

            </p>

            {!spareComponents.length && (

              <div className="border border-dashed border-slate-200 rounded-md p-5 text-center">

                <p className="text-sm text-slate-500">

                  No extra components requested.

                </p>

              </div>

            )}


            {spareComponents.map((item, index) => (

              <div
                key={index}
                className="grid grid-cols-[1fr_120px_auto] items-end gap-3 border border-slate-200 rounded-md p-3"
              >

                <Select
                  label="Component Category"
                  value={item.categoryId}
                  options={[
                    {
                      value: '',
                      label: 'Select component',
                    },
                    ...categoryOptions,
                  ]}
                  onChange={event =>
                    updateSpareComponent(index, {

                      categoryId: event.target.value,

                    })
                  }
                />

                <Input
                  label="Extra Quantity"
                  type="number"
                  min={1}
                  max={1000}
                  step={1}
                  value={item.quantity}
                  onChange={event =>
                    updateSpareComponent(index, {

                      quantity: Number(event.target.value),

                    })
                  }
                />

                <button
                  type="button"
                  className="btn-icon text-red-400 mb-1"
                  onClick={() =>
                    removeSpareComponent(index)
                  }
                  aria-label="Remove spare component"
                >

                  <Trash2 className="h-4 w-4" />

                </button>

              </div>

            ))}

            <p className="text-xs text-amber-700">

              Spare quantities are added as separate BOM rows when the category has a single unambiguous technical specification.

            </p>

          </CardBody>

        </Card>


        {/* Optional components */}

        <Card>

          <CardHeader>

            <h3>Optional Components</h3>

          </CardHeader>


          <CardBody className="space-y-3">

            {!optionalRules.length ? (

              <div className="border border-dashed border-slate-200 rounded-md p-5 text-center">

                <p className="text-sm text-slate-500">

                  No optional components are defined in
                  the selected rule profile.

                </p>

                <p className="text-xs text-slate-400 mt-1">

                  Optional component rules can be configured
                  in your personal engineering profile.

                </p>

              </div>

            ) : (

              optionalRules.map(rule => (

                <label
                  key={rule.id}
                  className="flex items-start gap-3 border border-slate-200 rounded-md p-3 cursor-pointer hover:bg-slate-50"
                >

                  <input
                    type="checkbox"
                    className="mt-1 accent-blue-600"
                    checked={
                      optionalComponents.includes(rule.id)
                    }
                    onChange={() =>
                      toggleOptionalComponent(rule.id)
                    }
                  />

                  <div>

                    <p className="text-sm font-medium text-slate-700">

                      {rule.name}

                    </p>

                    <p className="text-xs text-slate-500 mt-1">

                      {rule.description}

                    </p>

                  </div>

                </label>

              ))

            )}

            <p className="text-xs text-amber-700">

              Only selected optional rules are included when their engineering conditions are met.

            </p>

          </CardBody>

        </Card>


        {/* AI requirements */}

        <Card>

          <CardHeader>

            <h3 className="flex items-center gap-2">

              <Sparkles className="h-4 w-4 text-purple-500" />

              AI-Assisted Requirements

            </h3>

          </CardHeader>

          <CardBody className="space-y-3">

            <textarea
              className="field-input h-24 resize-none"
              placeholder="e.g. Use a VFD for Pump 2. Prefer ABB contactors."
              value={aiText}
              maxLength={2000}
              disabled={proposal.isPending}
              onChange={event => {
                setAiText(event.target.value)
                proposal.reset()
                setAppliedSuggestions([])
              }}
            />
            <p className="text-xs text-slate-500">
              Review each proposed change, then click Apply Suggestion. Unsupported or conflicting changes require manual review.
            </p>
            <Button
              type="button"
              variant="secondary"
              loading={proposal.isPending}
              disabled={!aiText.trim() || proposal.isPending}
              onClick={() => {
                setAppliedSuggestions([])
                setProposalContext(currentContext)
                proposal.mutate({ instructions: aiText.trim(), pump_count: fields.length, application_type: applicationType })
              }}
            >
              <Sparkles className="h-4 w-4" /> Review AI Suggestions
            </Button>
            {proposal.isError && (
              <p className="text-sm text-red-600">{proposal.error.message}</p>
            )}
            {proposal.data && (
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                {proposal.data.available ? (
                  <>
                    <p className="mb-2 text-sm font-medium">Proposed engineering changes</p>
                    {typeof response?.summary === 'string' && <p className="text-sm text-slate-600 mb-3">{response.summary}</p>}
                    {staleProposal && <p className="text-sm text-amber-700 mb-3">Configuration changed. Review AI Suggestions again.</p>}
                    {hasConflicts && <p className="text-sm text-amber-700 mb-3">Conflicting or incomplete response. Resolve manually and request new suggestions.</p>}
                    {!suggestions.length && <p className="text-sm text-slate-500">No actionable suggestions returned.</p>}
                    <div className="space-y-3">
                      {suggestions.map((suggestion, index) => {
                        const action = prepareSuggestion(suggestion)
                        const applied = appliedSuggestions.includes(index)
                        return (
                          <div key={index} className="rounded-md border border-slate-200 bg-white p-3 space-y-2">
                            <p className="text-sm font-medium text-slate-800">{action?.label ?? (typeof suggestion.original_text === 'string' ? suggestion.original_text : 'Review requirement')}</p>
                            {typeof suggestion.notes === 'string' && <p className="text-xs text-slate-500">{suggestion.notes}</p>}
                            <p className={`text-xs ${applied ? 'text-green-700' : 'text-slate-500'}`}>{applied ? 'Applied to form' : action ? 'Ready for review' : 'Manual review required'}</p>
                            <Button type="button" size="sm" variant="secondary" disabled={!action || applied || staleProposal || hasConflicts || proposal.isPending} onClick={() => applySuggestion(suggestion, index)}>
                              {applied ? 'Applied' : 'Apply Suggestion'}
                            </Button>
                          </div>
                        )
                      })}
                    </div>
                    <details className="mt-3 text-xs text-slate-500"><summary className="cursor-pointer">View raw AI response</summary><pre className="whitespace-pre-wrap break-words mt-2">{JSON.stringify(proposal.data.proposed_changes, null, 2)}</pre></details>
                  </>
                ) : (
                  <p className="text-sm text-amber-700">{proposal.data.message || 'AI provider unavailable.'}</p>
                )}
              </div>
            )}

          </CardBody>

        </Card>


        {/* Project notes */}

        <Card>

          <CardHeader>

            <h3>Project Notes</h3>

          </CardHeader>

          <CardBody>

            <textarea
              className="field-input h-24 resize-none"
              placeholder="Enter customer instructions or additional project notes..."
              value={notes}
              onChange={event =>
                setNotes(event.target.value)
              }
            />

          </CardBody>

        </Card>


        {/* Engineering disclaimer */}

        <div className="flex items-start gap-2 p-3 rounded-md bg-yellow-50 border border-yellow-200">

          <AlertTriangle className="h-4 w-4 text-yellow-600 mt-0.5 shrink-0" />

          <p className="text-xs text-yellow-800">

            Generated BOMs are preliminary estimates.
            Manufacturer preferences do not override
            technical compatibility requirements.
            All electrical calculations, component selection
            and engineering modifications must be reviewed
            by a qualified engineer before construction.

          </p>

        </div>


        {/* Validation errors */}

        {Object.keys(errors).length > 0 && (

          <div className="text-sm text-red-600">

            Please check the entered project and electrical
            parameters before generating the BOM.

          </div>

        )}


        {/* Footer actions */}

        <div className="flex justify-end gap-3">

          <Button
            type="button"
            variant="secondary"
            onClick={() => navigate(-1)}
          >

            Cancel

          </Button>

          <Button
            type="submit"
            loading={mutation.isPending}
            disabled={
              profilesLoading ||
              globalLoading ||
              !selectedProfile
            }
          >

            <Settings className="h-4 w-4" />

            Generate Custom BOM

          </Button>

        </div>

      </form>

    </div>

  )
}




