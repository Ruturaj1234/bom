import { useState } from 'react'
import { useForm, useFieldArray } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useNavigate } from 'react-router-dom'
import { Plus, Trash2, Zap, ChevronDown, ChevronUp, AlertTriangle } from 'lucide-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { bomService } from '@/services/bomService'
import { catalogueService } from '@/services/catalogueService'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Input'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import type { QuickBomInput } from '@/types'

const pumpSchema = z.object({
  index:            z.number(),
  motor_kw:         z.coerce.number().positive('Must be > 0').max(1000),
  efficiency_class: z.enum(['IE3', 'IE5']),
  starter_type:     z.enum(['auto', 'DOL', 'STAR_DELTA', 'VFD']),
  rated_current_a:  z.coerce.number().positive().optional().or(z.literal('')),
  duty:             z.enum(['duty', 'standby']),
})

const schema = z.object({
  project_name:   z.string().min(1, 'Project name is required'),
  customer_name:  z.string().optional(),
  application_type: z.enum(['Drain', 'Booster', 'HVAC']),
  supply_voltage: z.coerce.number().int().positive(),
  panel_type:     z.enum(['STANDARD_IP54', 'STANDARD_NO_IP', 'NONSTD_IP65', 'NONSTD_NO_IP']),
  pumps:          z.array(pumpSchema).min(1),
})
type FormValues = z.infer<typeof schema>

const DEFAULT_PUMP = { index: 0, motor_kw: 5.5, efficiency_class: 'IE3' as const, starter_type: 'auto' as const, duty: 'duty' as const }

export default function QuickBomPage() {
  const navigate = useNavigate()
  const [applyAll, setApplyAll] = useState(false)

  const { data: manufacturers } = useQuery({ queryKey: ['manufacturers'], queryFn: catalogueService.manufacturers })

  const { register, control, handleSubmit, watch, setValue, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      application_type: 'Booster',
      supply_voltage:   415,
      panel_type:       'STANDARD_IP54',
      pumps:            [{ ...DEFAULT_PUMP, index: 0 }],
    },
  })

  const { fields, append, remove } = useFieldArray({ control, name: 'pumps' })
  const pumps = watch('pumps')

  const mutation = useMutation({
    mutationFn: (data: QuickBomInput) => bomService.generateQuick(data),
    onSuccess: (result) => {
      toast.success('Quick BOM generated successfully')
      navigate(`/bom/${result.bom_id}`)
    },
    onError: (err: Error) => toast.error(err.message),
  })

  const onSubmit = (values: FormValues) => {
    const input: QuickBomInput = {
      ...values,
      pumps: values.pumps.map((p, i) => ({
        ...p,
        index: i,
        rated_current_a: p.rated_current_a ? Number(p.rated_current_a) : undefined,
      })),
      preferred_manufacturers: {},
    }
    mutation.mutate(input)
  }

  const addPump = () => {
    const last = pumps[pumps.length - 1]
    append({ ...last, index: fields.length })
  }

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <h1 className="flex items-center gap-2">
          <Zap className="h-5 w-5 text-primary-600" />
          Quick BOM
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Generates a preliminary BOM using the active global engineering rules.
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        {/* Project info */}
        <Card>
          <CardHeader><h3>Project Details</h3></CardHeader>
          <CardBody className="grid grid-cols-2 gap-4">
            <Input label="Project Name" error={errors.project_name?.message} {...register('project_name')} />
            <Input label="Customer Name (optional)" {...register('customer_name')} />
            <Select
              label="Application Type"
              options={[
                { value: 'Booster', label: 'Booster' },
                { value: 'Drain',   label: 'Drain' },
                { value: 'HVAC',    label: 'HVAC' },
              ]}
              {...register('application_type')}
            />
            <Input
              label="Supply Voltage (V)"
              type="number"
              error={errors.supply_voltage?.message}
              {...register('supply_voltage')}
            />
            <Select
              label="Panel Type"
              options={[
                { value: 'STANDARD_IP54',  label: 'Standard — IP54' },
                { value: 'STANDARD_NO_IP', label: 'Standard — No IP' },
                { value: 'NONSTD_IP65',    label: 'Non-Standard — IP65' },
                { value: 'NONSTD_NO_IP',   label: 'Non-Standard — No IP' },
              ]}
              {...register('panel_type')}
            />
          </CardBody>
        </Card>

        {/* Pumps */}
        <Card>
          <CardHeader>
            <h3>Pump Configurations</h3>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-slate-500 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyAll}
                  onChange={e => setApplyAll(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Apply first pump to all
              </label>
              <Button type="button" variant="secondary" size="sm" onClick={addPump}>
                <Plus className="h-3.5 w-3.5" /> Add Pump
              </Button>
            </div>
          </CardHeader>
          <CardBody className="space-y-4">
            {fields.map((field, i) => (
              <div key={field.id} className="border border-slate-200 rounded-md p-4">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-sm font-medium text-slate-700">Pump {i + 1}</span>
                  {fields.length > 1 && (
                    <button type="button" onClick={() => remove(i)} className="btn-icon text-red-400 hover:text-red-600">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <Input
                    label="Motor kW"
                    type="number"
                    step="0.1"
                    error={(errors.pumps?.[i] as Record<string, {message?: string}>)?.motor_kw?.message}
                    {...register(`pumps.${i}.motor_kw`)}
                  />
                  <Select
                    label="Efficiency"
                    options={[
                      { value: 'IE3', label: 'IE3 (90%)' },
                      { value: 'IE5', label: 'IE5 (95%)' },
                    ]}
                    {...register(`pumps.${i}.efficiency_class`)}
                  />
                  <Select
                    label="Starter"
                    options={[
                      { value: 'auto',       label: 'Auto-select' },
                      { value: 'DOL',        label: 'DOL' },
                      { value: 'STAR_DELTA', label: 'Star-Delta' },
                      { value: 'VFD',        label: 'VFD' },
                    ]}
                    {...register(`pumps.${i}.starter_type`)}
                  />
                  <Select
                    label="Duty"
                    options={[
                      { value: 'duty',    label: 'Duty' },
                      { value: 'standby', label: 'Standby' },
                    ]}
                    {...register(`pumps.${i}.duty`)}
                  />
                  <Input
                    label="Nameplate Current (A) — optional"
                    type="number"
                    step="0.1"
                    placeholder="Leave blank to calculate"
                    {...register(`pumps.${i}.rated_current_a`)}
                  />
                </div>
              </div>
            ))}
          </CardBody>
        </Card>

        {/* Disclaimer */}
        <div className="flex items-start gap-2 p-3 rounded-md bg-yellow-50 border border-yellow-200">
          <AlertTriangle className="h-4 w-4 text-yellow-600 mt-0.5 shrink-0" />
          <p className="text-xs text-yellow-800">
            Generated BOMs are preliminary estimates based on engineering rules.
            Electrical calculations include assumptions — verify with motor nameplates and qualified engineering review before use in construction.
          </p>
        </div>

        <div className="flex justify-end gap-3">
          <Button type="button" variant="secondary" onClick={() => navigate(-1)}>Cancel</Button>
          <Button type="submit" loading={mutation.isPending}>
            <Zap className="h-4 w-4" />
            Generate Quick BOM
          </Button>
        </div>
      </form>
    </div>
  )
}
