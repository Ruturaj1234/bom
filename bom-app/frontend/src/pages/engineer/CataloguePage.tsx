import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Search, Package, Filter } from 'lucide-react'
import { catalogueService } from '@/services/catalogueService'
import { Card, CardHeader } from '@/components/ui/Card'
import { Input, Select } from '@/components/ui/Input'
import { PageLoader } from '@/components/ui/LoadingSpinner'
import { EmptyState } from '@/components/ui/EmptyState'
import { Badge } from '@/components/ui/Badge'
import { useDebounce } from '@/hooks/useDebounce'

export default function CataloguePage() {
  const [query, setQuery]       = useState('')
  const [catId, setCatId]       = useState('')
  const [mfgId, setMfgId]       = useState('')
  const [semantic, setSemantic] = useState(false)
  const debouncedQ = useDebounce(query, 350)

  const { data: categories } = useQuery({ queryKey: ['categories'], queryFn: catalogueService.categories })
  const { data: manufacturers } = useQuery({ queryKey: ['manufacturers'], queryFn: catalogueService.manufacturers })

  const { data: products, isLoading } = useQuery({
    queryKey: ['products', debouncedQ, catId, mfgId, semantic],
    queryFn: () => catalogueService.products({ q: debouncedQ || undefined, category_id: catId || undefined, manufacturer_id: mfgId || undefined, semantic }),
  })

  return (
    <div className="space-y-4 max-w-6xl">
      <div className="section-header">
        <h1 className="flex items-center gap-2"><Package className="h-5 w-5 text-primary-600" /> Product Catalogue</h1>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-end">
        <div className="flex-1 min-w-[200px]">
          <div className="relative">
            <Search className="absolute left-2.5 top-2 h-4 w-4 text-slate-400" />
            <input
              className="field-input pl-8"
              placeholder={semantic ? 'Describe what you need…' : 'Search by name…'}
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </div>
        </div>
        <label className="flex items-center gap-1.5 text-sm text-slate-600 cursor-pointer whitespace-nowrap">
          <input type="checkbox" checked={semantic} onChange={e => setSemantic(e.target.checked)} className="rounded" />
          Semantic search
        </label>
        <div className="w-44">
          <select
            className="field-input"
            value={catId}
            onChange={e => setCatId(e.target.value)}
          >
            <option value="">All categories</option>
            {categories?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="w-40">
          <select
            className="field-input"
            value={mfgId}
            onChange={e => setMfgId(e.target.value)}
          >
            <option value="">All manufacturers</option>
            {manufacturers?.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </div>
      </div>

      <Card>
        <div className="overflow-x-auto">
          {isLoading ? <PageLoader /> : !products?.length ? (
            <EmptyState icon={Package} title="No products found" description="Adjust filters or search terms." className="py-10" />
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Product Name</th>
                  <th>Category</th>
                  <th>Manufacturer</th>
                  <th>Part No.</th>
                  <th>Specs</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {products.map(p => (
                  <tr key={p.id}>
                    <td className="font-medium text-slate-900 max-w-[260px]">
                      <span className="line-clamp-2">{p.name}</span>
                    </td>
                    <td className="text-xs text-slate-500">{p.category_name}</td>
                    <td>{p.manufacturer_name}</td>
                    <td className="font-mono text-xs text-slate-500">{p.part_number ?? '—'}</td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {p.specifications.slice(0, 3).map(s => (
                          <span key={s.key} className="text-xs bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-mono">
                            {s.key}: {String(s.value)}{s.unit ? ' ' + s.unit : ''}
                          </span>
                        ))}
                        {p.specifications.length > 3 && (
                          <span className="text-xs text-slate-400">+{p.specifications.length - 3}</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <Badge status={p.spec_verification_status}>
                        {p.spec_verification_status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>
    </div>
  )
}
