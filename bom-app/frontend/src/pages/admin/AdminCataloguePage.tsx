import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Package, Plus, CheckCircle, XCircle, AlertCircle, Pencil, Trash2 } from 'lucide-react'
import { useForm, useFieldArray, type Control, type UseFormRegister, type FieldArrayWithId, type UseFieldArrayAppend, type UseFieldArrayRemove } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { catalogueService } from '@/services/catalogueService'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { PageLoader } from '@/components/ui/LoadingSpinner'
import { EmptyState } from '@/components/ui/EmptyState'
import { Modal } from '@/components/ui/Modal'
import { useDebounce } from '@/hooks/useDebounce'
import type { Product, Category, Manufacturer } from '@/types'

// ─── Category-specific spec templates ────────────────────────────────────────
const SPEC_TEMPLATES: Record<string, Array<{ key: string; label: string; unit?: string; type?: 'number' | 'text' }>> = {
  'MCB': [
    { key: 'rated_current_a',    label: 'Rated Current',      unit: 'A',    type: 'number' },
    { key: 'poles',              label: 'Poles',                             type: 'number' },
    { key: 'voltage_v',          label: 'Voltage',             unit: 'V',    type: 'number' },
    { key: 'breaking_capacity_ka', label: 'Breaking Capacity', unit: 'kA',  type: 'number' },
    { key: 'trip_curve',         label: 'Trip Curve',                        type: 'text'   },
  ],
  'MCCB': [
    { key: 'rated_current_a',    label: 'Rated Current',       unit: 'A',   type: 'number' },
    { key: 'poles',              label: 'Poles',                             type: 'number' },
    { key: 'voltage_v',          label: 'Voltage',             unit: 'V',   type: 'number' },
    { key: 'breaking_capacity_ka', label: 'Breaking Capacity', unit: 'kA', type: 'number' },
  ],
  'Contactor': [
    { key: 'rated_current_a',    label: 'Rated Current',       unit: 'A',   type: 'number' },
    { key: 'coil_voltage_v',     label: 'Coil Voltage',        unit: 'V',   type: 'number' },
    { key: 'poles',              label: 'Poles',                             type: 'number' },
    { key: 'motor_power_kw',     label: 'Motor Power',         unit: 'kW',  type: 'number' },
  ],
  'MPCB': [
    { key: 'current_range_min_a', label: 'Min Current',        unit: 'A',   type: 'number' },
    { key: 'current_range_max_a', label: 'Max Current',        unit: 'A',   type: 'number' },
    { key: 'voltage_v',           label: 'Voltage',            unit: 'V',   type: 'number' },
  ],
  'Overload Relay': [
    { key: 'current_range_min_a', label: 'Min Current',        unit: 'A',   type: 'number' },
    { key: 'current_range_max_a', label: 'Max Current',        unit: 'A',   type: 'number' },
    { key: 'voltage_v',           label: 'Voltage',            unit: 'V',   type: 'number' },
  ],
  'VFD': [
    { key: 'rated_power_kw',     label: 'Rated Power',         unit: 'kW',  type: 'number' },
    { key: 'input_voltage_v',    label: 'Input Voltage',       unit: 'V',   type: 'number' },
    { key: 'rated_current_a',    label: 'Rated Current',       unit: 'A',   type: 'number' },
    { key: 'ip_rating',          label: 'IP Rating',                        type: 'text'   },
  ],
  'Pilot Light': [
    { key: 'color',              label: 'Colour',                           type: 'text'   },
    { key: 'voltage_v',          label: 'Voltage',             unit: 'V',   type: 'number' },
    { key: 'diameter_mm',        label: 'Diameter',            unit: 'mm',  type: 'number' },
  ],
  'Terminal Block': [
    { key: 'conductor_size_sqmm', label: 'Wire Cross-section', unit: 'mm²', type: 'number' },
    { key: 'rated_current_a',     label: 'Current Rating',     unit: 'A',   type: 'number' },
    { key: 'voltage_v',           label: 'Voltage',            unit: 'V',   type: 'number' },
  ],
  'Panel Enclosure': [
    { key: 'height_mm',          label: 'Height',              unit: 'mm',  type: 'number' },
    { key: 'width_mm',           label: 'Width',               unit: 'mm',  type: 'number' },
    { key: 'depth_mm',           label: 'Depth',               unit: 'mm',  type: 'number' },
    { key: 'ip_rating',          label: 'IP Rating',                        type: 'text'   },
  ],
  'SMPS': [
    { key: 'input_voltage_v',    label: 'Input Voltage',       unit: 'V',   type: 'number' },
    { key: 'output_voltage_v',   label: 'Output Voltage',      unit: 'V',   type: 'number' },
    { key: 'output_current_a',   label: 'Output Current',      unit: 'A',   type: 'number' },
  ],
  'Current Transformer': [
    { key: 'primary_current_a',  label: 'Primary Current',     unit: 'A',   type: 'number' },
    { key: 'secondary_current_a', label: 'Secondary Current',  unit: 'A',   type: 'number' },
    { key: 'burden_va',          label: 'Burden',              unit: 'VA',  type: 'number' },
  ],
  'Pressure Sensor': [
    { key: 'range_bar',          label: 'Measuring Range',     unit: 'bar', type: 'number' },
    { key: 'output_signal',      label: 'Output Signal',                    type: 'text'   },
    { key: 'supply_voltage_v',   label: 'Supply Voltage',      unit: 'V',   type: 'number' },
  ],
  'Level Sensor': [
    { key: 'sensor_type',        label: 'Sensor Type',                      type: 'text'   },
    { key: 'output_signal',      label: 'Output Signal',                    type: 'text'   },
    { key: 'supply_voltage_v',   label: 'Supply Voltage',      unit: 'V',   type: 'number' },
  ],
  'Flow Sensor': [
    { key: 'output_signal',      label: 'Output Signal',                    type: 'text'   },
    { key: 'supply_voltage_v',   label: 'Supply Voltage',      unit: 'V',   type: 'number' },
  ],
}

function getSpecTemplate(categoryName: string) {
  // Exact match first, then partial
  if (SPEC_TEMPLATES[categoryName]) return SPEC_TEMPLATES[categoryName]
  const key = Object.keys(SPEC_TEMPLATES).find(k =>
    categoryName.toLowerCase().includes(k.toLowerCase()) ||
    k.toLowerCase().includes(categoryName.toLowerCase())
  )
  return key ? SPEC_TEMPLATES[key] : []
}

// ─── Schemas ─────────────────────────────────────────────────────────────────
const specSchema = z.object({
  key:         z.string().min(1, 'Key required'),
  value:       z.string().min(1, 'Value required'),
  unit:        z.string().optional(),
  is_verified: z.boolean().default(false),
})

const productSchema = z.object({
  name:            z.string().min(1, 'Product name is required'),
  category_id:     z.string().min(1, 'Category is required'),
  manufacturer_id: z.string().min(1, 'Manufacturer is required'),
  part_number:     z.string().optional(),
  description:     z.string().optional(),
  unit:            z.string().default('EA'),
  is_active:       z.boolean().default(true),
  specifications:  z.array(specSchema).default([]),
})
type ProductForm = z.infer<typeof productSchema>

const mfgSchema = z.object({
  name: z.string().min(1, 'Name required'),
  country: z.string().optional(),
  website: z.string().optional(),
})
type MfgForm = z.infer<typeof mfgSchema>

const catSchema = z.object({
  name:        z.string().min(1, 'Name required'),
  description: z.string().optional(),
})
type CatForm = z.infer<typeof catSchema>

// ─── Spec editor ─────────────────────────────────────────────────────────────
type SpecField = { key: string; value: string; unit?: string; is_verified: boolean }

function SpecEditor({
  categoryName,
  fields,
  append,
  remove,
  register,
}: {
  categoryName: string
  fields: FieldArrayWithId<ProductForm, 'specifications'>[]
  append: UseFieldArrayAppend<ProductForm, 'specifications'>
  remove: UseFieldArrayRemove
  register: UseFormRegister<ProductForm>
  control: Control<ProductForm>
}) {
  const template = getSpecTemplate(categoryName)

  const addFromTemplate = (tpl: (typeof template)[0]) => {
    if (fields.some(f => f.key === tpl.key)) return
    append({ key: tpl.key, value: '', unit: tpl.unit ?? '', is_verified: false })
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <label className="field-label mb-0">Technical Specifications</label>
        <button
          type="button"
          onClick={() => append({ key: '', value: '', unit: '', is_verified: false })}
          className="text-xs text-primary-600 hover:text-primary-800 font-medium"
        >
          + Custom field
        </button>
      </div>

      {/* Template quick-add buttons */}
      {template.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-3">
          {template.map(tpl => {
            const exists = fields.some(f => f.key === tpl.key)
            return (
              <button
                key={tpl.key}
                type="button"
                disabled={exists}
                onClick={() => addFromTemplate(tpl)}
                className={`text-xs px-2 py-1 rounded border transition-colors ${
                  exists
                    ? 'bg-green-50 border-green-300 text-green-700 cursor-default'
                    : 'bg-slate-50 border-slate-300 text-slate-600 hover:bg-primary-50 hover:border-primary-300'
                }`}
              >
                {exists ? '✓ ' : '+ '}{tpl.label}
              </button>
            )
          })}
        </div>
      )}

      {fields.length === 0 && (
        <p className="text-xs text-slate-400 mb-2">No specifications added yet. Click buttons above to add.</p>
      )}

      <div className="space-y-2">
        {fields.map((field, i) => (
          <div key={field.id} className="grid grid-cols-12 gap-2 items-center">
            <div className="col-span-4">
              <input
                className="field-input text-xs"
                placeholder="Key (e.g. rated_current_a)"
                {...register(`specifications.${i}.key`)}
              />
            </div>
            <div className="col-span-4">
              <input
                className="field-input text-xs"
                placeholder="Value"
                {...register(`specifications.${i}.value`)}
              />
            </div>
            <div className="col-span-2">
              <input
                className="field-input text-xs"
                placeholder="Unit"
                {...register(`specifications.${i}.unit`)}
              />
            </div>
            <div className="col-span-1 flex items-center justify-center">
              <input
                type="checkbox"
                title="Mark as verified"
                className="rounded"
                {...register(`specifications.${i}.is_verified`)}
              />
            </div>
            <div className="col-span-1">
              <button
                type="button"
                onClick={() => remove(i)}
                className="text-red-400 hover:text-red-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
      {fields.length > 0 && (
        <p className="text-xs text-slate-400 mt-1">Checkbox = mark spec as verified</p>
      )}
    </div>
  )
}

// ─── Main page ────────────────────────────────────────────────────────────────
export default function AdminCataloguePage() {
  const qc = useQueryClient()
  const [createOpen, setCreateOpen]     = useState(false)
  const [editProduct, setEditProduct]   = useState<Product | null>(null)
  const [mfgOpen, setMfgOpen]           = useState(false)
  const [catOpen, setCatOpen]           = useState(false)
  const [requestsOpen, setRequestsOpen] = useState(false)
  const [query, setQuery]               = useState('')
  const [catFilter, setCatFilter]       = useState('')
  const [mfgFilter, setMfgFilter]       = useState('')
  const debouncedQ = useDebounce(query, 350)

  const { data: categories  } = useQuery({ queryKey: ['categories'],    queryFn: catalogueService.categories })
  const { data: manufacturers } = useQuery({ queryKey: ['manufacturers'], queryFn: catalogueService.manufacturers })
  const { data: products, isLoading } = useQuery({
    queryKey: ['admin-products', debouncedQ, catFilter, mfgFilter],
    queryFn: () => catalogueService.products({
      q: debouncedQ || undefined,
      category_id: catFilter || undefined,
      manufacturer_id: mfgFilter || undefined,
      page_size: 100,
    }),
  })
  const { data: requests } = useQuery({
    queryKey: ['product-requests-pending'],
    queryFn: () => catalogueService.productRequests({ status: 'pending' }),
  })

  // ── Product form ────────────────────────────────────────────────────────────
  const productForm = useForm<ProductForm>({
    resolver: zodResolver(productSchema),
    defaultValues: { unit: 'EA', is_active: true, specifications: [] },
  })
  const { fields, append, remove } = useFieldArray({
    control: productForm.control,
    name: 'specifications',
  })

  const watchCatId = productForm.watch('category_id')
  const selectedCatName = categories?.find(c => c.id === watchCatId)?.name ?? ''

  const openCreate = () => {
    productForm.reset({ unit: 'EA', is_active: true, specifications: [] })
    setEditProduct(null)
    setCreateOpen(true)
  }

  const openEdit = (p: Product) => {
    productForm.reset({
      name:            p.name,
      category_id:     p.category_id,
      manufacturer_id: p.manufacturer_id,
      part_number:     p.part_number ?? '',
      description:     p.description ?? '',
      unit:            p.unit,
      is_active:       p.is_active,
      specifications:  p.specifications.map(s => ({
        key:         s.key,
        value:       String(s.value),
        unit:        s.unit ?? '',
        is_verified: s.is_verified,
      })),
    })
    setEditProduct(p)
    setCreateOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: (data: ProductForm) => {
      const payload = {
        ...data,
        normalized_name: data.name.toLowerCase().trim(),
        specifications: data.specifications.map(s => ({
          key:         s.key,
          value:       isNaN(Number(s.value)) ? s.value : Number(s.value),
          unit:        s.unit || null,
          is_verified: s.is_verified,
        })),
        spec_verification_status:
          data.specifications.every(s => s.is_verified) ? 'verified'
          : data.specifications.some(s => s.is_verified) ? 'partial'
          : 'unverified',
      }
      if (editProduct) {
        return catalogueService.updateProduct(editProduct.id, payload)
      }
      return catalogueService.createProduct(payload)
    },
    onSuccess: () => {
      toast.success(editProduct ? 'Product updated' : 'Product created')
      qc.invalidateQueries({ queryKey: ['admin-products'] })
      setCreateOpen(false)
      setEditProduct(null)
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const deactivateMutation = useMutation({
    mutationFn: (id: string) => catalogueService.deactivateProduct(id),
    onSuccess: () => { toast.success('Product deactivated'); qc.invalidateQueries({ queryKey: ['admin-products'] }) },
    onError: (e: Error) => toast.error(e.message),
  })

  const reactivateMutation = useMutation({
    mutationFn: (id: string) => catalogueService.updateProduct(id, { is_active: true }),
    onSuccess: () => { toast.success('Product activated'); qc.invalidateQueries({ queryKey: ['admin-products'] }) },
    onError: (e: Error) => toast.error(e.message),
  })

  // ── Manufacturer form ────────────────────────────────────────────────────────
  const mfgForm = useForm<MfgForm>({ resolver: zodResolver(mfgSchema) })
  const mfgMutation = useMutation({
    mutationFn: (d: MfgForm) => api.post('/catalogue/manufacturers', d).then(r => r.data),
    onSuccess: (m) => {
      toast.success(`Manufacturer "${m.name}" created`)
      qc.invalidateQueries({ queryKey: ['manufacturers'] })
      setMfgOpen(false)
      mfgForm.reset()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  // ── Category form ─────────────────────────────────────────────────────────────
  const catForm = useForm<CatForm>({ resolver: zodResolver(catSchema) })
  const catMutation = useMutation({
    mutationFn: (d: CatForm) => api.post('/catalogue/categories', d).then(r => r.data),
    onSuccess: (c) => {
      toast.success(`Category "${c.name}" created`)
      qc.invalidateQueries({ queryKey: ['categories'] })
      setCatOpen(false)
      catForm.reset()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  // ── Request approval ──────────────────────────────────────────────────────────
  const approveReqMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api.patch(`/catalogue/product-requests/${id}?new_status=${status}`).then(r => r.data),
    onSuccess: () => { toast.success('Request updated'); qc.invalidateQueries({ queryKey: ['product-requests-pending'] }) },
    onError: (e: Error) => toast.error(e.message),
  })

  return (
    <div className="space-y-5 max-w-7xl">
      {/* Header */}
      <div className="section-header flex-wrap gap-3">
        <div>
          <h1 className="flex items-center gap-2">
            <Package className="h-5 w-5 text-primary-600" /> Product Catalogue
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {products?.length ?? 0} products · {categories?.length ?? 0} categories · {manufacturers?.length ?? 0} manufacturers
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button onClick={() => setMfgOpen(true)}  className="btn-secondary btn-sm">+ Manufacturer</button>
          <button onClick={() => setCatOpen(true)}   className="btn-secondary btn-sm">+ Category</button>
          {(requests?.length ?? 0) > 0 && (
            <button onClick={() => setRequestsOpen(true)} className="btn-secondary relative">
              <AlertCircle className="h-4 w-4 text-yellow-500" />
              Requests
              <span className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-yellow-500 text-white text-xs flex items-center justify-center">
                {requests?.length}
              </span>
            </button>
          )}
          <Button onClick={openCreate}><Plus className="h-4 w-4" /> Add Product</Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex gap-3 flex-wrap">
        <input
          className="field-input w-64"
          placeholder="Search by name…"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
        <select className="field-input w-48" value={catFilter} onChange={e => setCatFilter(e.target.value)}>
          <option value="">All categories</option>
          {categories?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select className="field-input w-44" value={mfgFilter} onChange={e => setMfgFilter(e.target.value)}>
          <option value="">All manufacturers</option>
          {manufacturers?.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </div>

      {/* Table */}
      <Card>
        <div className="overflow-x-auto">
          {isLoading ? <PageLoader /> : !products?.length ? (
            <EmptyState
              icon={Package}
              title="No products found"
              description="Add a product or adjust filters."
              action={<Button onClick={openCreate}><Plus className="h-4 w-4" /> Add Product</Button>}
              className="py-10"
            />
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Category</th>
                  <th>Manufacturer</th>
                  <th>Part No.</th>
                  <th>Specs</th>
                  <th>Verification</th>
                  <th>Active</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {products.map(p => (
                  <tr key={p.id} className={!p.is_active ? 'opacity-50' : ''}>
                    <td className="font-medium text-slate-900 max-w-[200px]">
                      <span className="line-clamp-2 text-sm">{p.name}</span>
                    </td>
                    <td className="text-xs text-slate-500">{p.category_name}</td>
                    <td className="text-sm">{p.manufacturer_name}</td>
                    <td className="font-mono text-xs text-slate-400">{p.part_number ?? '—'}</td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {p.specifications.slice(0, 2).map(s => (
                          <span key={s.key} className="text-xs bg-slate-100 px-1.5 py-0.5 rounded font-mono">
                            {s.key}: {String(s.value)}{s.unit ? ' ' + s.unit : ''}
                          </span>
                        ))}
                        {p.specifications.length > 2 && (
                          <span className="text-xs text-slate-400">+{p.specifications.length - 2}</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <Badge status={p.spec_verification_status}>{p.spec_verification_status}</Badge>
                    </td>
                    <td className="text-center">
                      {p.is_active
                        ? <CheckCircle className="h-4 w-4 text-green-500 inline" />
                        : <XCircle    className="h-4 w-4 text-slate-300 inline" />}
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => openEdit(p)}
                          className="text-primary-600 hover:text-primary-800"
                          title="Edit"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {p.is_active ? (
                          <button
                            onClick={() => deactivateMutation.mutate(p.id)}
                            className="text-xs text-red-500 hover:text-red-700"
                          >
                            Deactivate
                          </button>
                        ) : (
                          <button
                            onClick={() => reactivateMutation.mutate(p.id)}
                            className="text-xs text-green-600 hover:text-green-800"
                          >
                            Activate
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      {/* ── Add / Edit Product Modal ──────────────────────────────────────────── */}
      <Modal
        open={createOpen}
        onClose={() => { setCreateOpen(false); setEditProduct(null) }}
        title={editProduct ? `Edit — ${editProduct.name}` : 'Add Product'}
        size="lg"
      >
        <form
          onSubmit={productForm.handleSubmit(d => saveMutation.mutate(d))}
          className="space-y-4"
        >
          {/* Name */}
          <div>
            <label className="field-label">Product Name *</label>
            <input
              className={`field-input ${productForm.formState.errors.name ? 'border-red-400' : ''}`}
              {...productForm.register('name')}
            />
            {productForm.formState.errors.name && (
              <p className="field-error">{productForm.formState.errors.name.message}</p>
            )}
          </div>

          {/* Category + Manufacturer */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="field-label">Category *</label>
              <select
                className={`field-input ${productForm.formState.errors.category_id ? 'border-red-400' : ''}`}
                {...productForm.register('category_id')}
              >
                <option value="">Select category…</option>
                {categories?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              {productForm.formState.errors.category_id && (
                <p className="field-error">{productForm.formState.errors.category_id.message}</p>
              )}
            </div>
            <div>
              <label className="field-label">Manufacturer *</label>
              <select
                className={`field-input ${productForm.formState.errors.manufacturer_id ? 'border-red-400' : ''}`}
                {...productForm.register('manufacturer_id')}
              >
                <option value="">Select manufacturer…</option>
                {manufacturers?.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              {productForm.formState.errors.manufacturer_id && (
                <p className="field-error">{productForm.formState.errors.manufacturer_id.message}</p>
              )}
            </div>
          </div>

          {/* Part number + Unit */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="field-label">Part Number (optional)</label>
              <input className="field-input" placeholder="e.g. ACS560-01-046A-4" {...productForm.register('part_number')} />
            </div>
            <div>
              <label className="field-label">Unit</label>
              <select className="field-input" {...productForm.register('unit')}>
                <option value="EA">EA — Each</option>
                <option value="MTR">MTR — Metre</option>
                <option value="SET">SET — Set</option>
                <option value="PKT">PKT — Packet</option>
              </select>
            </div>
          </div>

          {/* Description */}
          <div>
            <label className="field-label">Description (optional)</label>
            <textarea
              className="field-input h-16 resize-none"
              {...productForm.register('description')}
            />
          </div>

          {/* Active toggle */}
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="is_active"
              className="rounded"
              {...productForm.register('is_active')}
            />
            <label htmlFor="is_active" className="text-sm text-slate-700 cursor-pointer">Active (available for BOM generation)</label>
          </div>

          {/* Specifications */}
          <div className="border-t border-slate-100 pt-4">
            <SpecEditor
              categoryName={selectedCatName}
              fields={fields}
              append={append}
              remove={remove}
              register={productForm.register}
              control={productForm.control}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => { setCreateOpen(false); setEditProduct(null) }}>
              Cancel
            </Button>
            <Button type="submit" loading={saveMutation.isPending}>
              {editProduct ? 'Save Changes' : 'Create Product'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ── Add Manufacturer Modal ────────────────────────────────────────────── */}
      <Modal open={mfgOpen} onClose={() => setMfgOpen(false)} title="Add Manufacturer" size="sm">
        <form onSubmit={mfgForm.handleSubmit(d => mfgMutation.mutate(d))} className="space-y-4">
          <div>
            <label className="field-label">Name *</label>
            <input className="field-input" {...mfgForm.register('name')} />
            {mfgForm.formState.errors.name && <p className="field-error">{mfgForm.formState.errors.name.message}</p>}
          </div>
          <div>
            <label className="field-label">Country (optional)</label>
            <input className="field-input" placeholder="e.g. India" {...mfgForm.register('country')} />
          </div>
          <div>
            <label className="field-label">Website (optional)</label>
            <input className="field-input" placeholder="https://…" {...mfgForm.register('website')} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setMfgOpen(false)}>Cancel</Button>
            <Button type="submit" loading={mfgMutation.isPending}>Create</Button>
          </div>
        </form>
      </Modal>

      {/* ── Add Category Modal ───────────────────────────────────────────────── */}
      <Modal open={catOpen} onClose={() => setCatOpen(false)} title="Add Category" size="sm">
        <form onSubmit={catForm.handleSubmit(d => catMutation.mutate(d))} className="space-y-4">
          <div>
            <label className="field-label">Name *</label>
            <input className="field-input" placeholder="e.g. Soft Starter" {...catForm.register('name')} />
            {catForm.formState.errors.name && <p className="field-error">{catForm.formState.errors.name.message}</p>}
          </div>
          <div>
            <label className="field-label">Description (optional)</label>
            <input className="field-input" {...catForm.register('description')} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setCatOpen(false)}>Cancel</Button>
            <Button type="submit" loading={catMutation.isPending}>Create</Button>
          </div>
        </form>
      </Modal>

      {/* ── Pending Product Requests Modal ───────────────────────────────────── */}
      <Modal open={requestsOpen} onClose={() => setRequestsOpen(false)} title="Pending Product Requests" size="lg">
        {!requests?.length ? (
          <EmptyState icon={AlertCircle} title="No pending requests" className="py-6" />
        ) : (
          <div className="space-y-3">
            {(requests as Array<Record<string, unknown>>).map(r => (
              <div key={r.id as string} className="border border-slate-200 rounded-md p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">{r.suggested_name as string}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{r.justification as string}</p>
                    <p className="text-xs text-slate-400 mt-1">By: {r.requester_name as string}</p>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <Button size="sm" onClick={() => approveReqMutation.mutate({ id: r.id as string, status: 'approved' })}>
                      Approve
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => approveReqMutation.mutate({ id: r.id as string, status: 'rejected' })}>
                      Reject
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  )
}
