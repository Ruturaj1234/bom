import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { BookOpen, CheckCircle, Plus, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { rulesService } from '@/services/rulesService'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { StatusBadge } from '@/components/ui/Badge'
import { PageLoader } from '@/components/ui/LoadingSpinner'
import { EmptyState } from '@/components/ui/EmptyState'
import { formatDate } from '@/lib/utils'
import { useState } from 'react'

export default function AdminRulesPage() {
  const qc = useQueryClient()
  const [selectedId, setSelectedId] = useState<string>()

  const { data: profiles, isLoading } = useQuery({
    queryKey: ['global-rules'],
    queryFn: rulesService.globalProfiles,
  })
  const selectedProfile = profiles?.find(p => p.id === selectedId)

  const publishMutation = useMutation({
    mutationFn: (id: string) => rulesService.publishGlobal(id),
    onSuccess: () => { toast.success('Profile published'); qc.invalidateQueries({ queryKey: ['global-rules'] }) },
    onError: (e: Error) => toast.error(e.message),
  })

  if (isLoading) return <PageLoader />

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="section-header">
        <div>
          <h1 className="flex items-center gap-2"><BookOpen className="h-5 w-5 text-primary-600" /> Global Rule Profiles</h1>
          <p className="text-sm text-slate-500 mt-0.5">Published profiles apply to all Quick BOM generations</p>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-5">
        {/* Profile list */}
        <div className="col-span-4 space-y-2">
          {!profiles?.length ? (
            <EmptyState icon={BookOpen} title="No rule profiles" description="Run the seed script to initialize default profiles." />
          ) : profiles.map(p => (
            <button
              key={p.id}
              onClick={() => setSelectedId(p.id)}
              className={`w-full text-left p-3 rounded-md border transition-colors ${
                selectedId === p.id ? 'border-primary-400 bg-primary-50' : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-medium text-slate-800">{p.name}</p>
                <StatusBadge status={p.status} />
              </div>
              <p className="text-xs text-slate-500 mt-0.5">v{p.version} · {formatDate(p.updated_at)}</p>
            </button>
          ))}
        </div>

        {/* Detail */}
        <div className="col-span-8">
          {!selectedProfile ? (
            <Card><CardBody>
              <EmptyState icon={BookOpen} title="Select a profile" description="Choose a profile to view its rules." />
            </CardBody></Card>
          ) : (
            <Card>
              <CardHeader>
                <div>
                  <h3>{selectedProfile.name}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {selectedProfile.component_rules.length} rules · v{selectedProfile.version}
                    {selectedProfile.published_at && ` · Published ${formatDate(selectedProfile.published_at)}`}
                  </p>
                </div>
                {selectedProfile.status === 'draft' && (
                  <Button
                    size="sm"
                    onClick={() => publishMutation.mutate(selectedProfile.id)}
                    loading={publishMutation.isPending}
                  >
                    <Upload className="h-3.5 w-3.5" /> Publish
                  </Button>
                )}
                {selectedProfile.status === 'approved' && (
                  <span className="flex items-center gap-1 text-xs text-green-600 font-medium">
                    <CheckCircle className="h-3.5 w-3.5" /> Active
                  </span>
                )}
              </CardHeader>
              <CardBody className="max-h-[560px] overflow-y-auto space-y-2">
                <div className="mb-4 p-3 bg-slate-50 rounded-md">
                  <p className="text-xs font-semibold text-slate-600 mb-2 uppercase tracking-wide">Electrical Defaults</p>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    {Object.entries(selectedProfile.electrical_defaults ?? {}).map(([k, v]) => (
                      <div key={k}>
                        <span className="text-slate-500">{k.replace(/_/g, ' ')}: </span>
                        <span className="font-mono font-medium">{String(v)}</span>
                      </div>
                    ))}
                  </div>
                </div>
                {selectedProfile.component_rules.map(r => (
                  <div key={r.id} className="border border-slate-200 rounded p-3">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-sm font-medium">{r.name}</span>
                      {r.is_mandatory
                        ? <span className="badge badge-blue text-xs">Mandatory</span>
                        : <span className="badge badge-slate text-xs">Optional</span>}
                      {r.is_enabled
                        ? <CheckCircle className="h-3.5 w-3.5 text-green-500 ml-auto" />
                        : <span className="text-xs text-slate-400 ml-auto">Disabled</span>}
                    </div>
                    <p className="text-xs text-slate-500">{r.description}</p>
                    <p className="text-xs font-mono bg-slate-100 px-2 py-0.5 rounded mt-1.5 inline-block">
                      Qty = {r.quantity_formula.base_multiplier}×{r.quantity_formula.variable ?? 'fixed'} + {r.quantity_formula.constant}
                    </p>
                  </div>
                ))}
              </CardBody>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
