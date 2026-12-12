import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { FileText, Zap, Settings, Clock, AlertTriangle, Plus } from 'lucide-react'
import { useAuthStore } from '@/store/authStore'
import { bomService } from '@/services/bomService'
import { StatCard } from '@/components/ui/Card'
import { StatusBadge } from '@/components/ui/Badge'
import { PageLoader } from '@/components/ui/LoadingSpinner'
import { EmptyState } from '@/components/ui/EmptyState'
import { formatDate } from '@/lib/utils'

export default function DashboardPage() {
  const { profile } = useAuthStore()

  const { data: stats, isLoading: statsLoading } = useQuery({
    queryKey: ['bom-stats'],
    queryFn: bomService.stats,
  })

  const { data: recentBoms, isLoading: bomsLoading } = useQuery({
    queryKey: ['recent-boms'],
    queryFn: () => bomService.list({ limit: 8 }),
  })

  if (statsLoading) return <PageLoader />

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="section-header">
        <div>
          <h1>Dashboard</h1>
          <p className="text-sm text-slate-500 mt-0.5">Welcome back, {profile?.display_name}</p>
        </div>
        <div className="flex gap-2">
          <Link to="/bom/quick" className="btn-primary">
            <Zap className="h-4 w-4" />
            Quick BOM
          </Link>
          <Link to="/bom/custom" className="btn-secondary">
            <Settings className="h-4 w-4" />
            Custom BOM
          </Link>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total BOMs"    value={stats?.total ?? 0}       icon={<FileText className="h-4 w-4" />} />
        <StatCard label="Quick BOMs"    value={stats?.quick ?? 0}       icon={<Zap className="h-4 w-4" />} />
        <StatCard label="Custom BOMs"   value={stats?.custom ?? 0}      icon={<Settings className="h-4 w-4" />} />
        <StatCard label="Drafts"        value={stats?.draft ?? 0}       icon={<Clock className="h-4 w-4" />} />
      </div>

      {/* Recent BOMs */}
      <div className="card">
        <div className="card-header">
          <h3>Recent BOMs</h3>
          <Link to="/bom/history" className="text-sm text-primary-600 hover:text-primary-800">
            View all
          </Link>
        </div>
        <div className="overflow-x-auto">
          {bomsLoading ? (
            <PageLoader />
          ) : !recentBoms?.length ? (
            <EmptyState
              icon={FileText}
              title="No BOMs yet"
              description="Generate your first Quick BOM to get started."
              action={
                <Link to="/bom/quick" className="btn-primary">
                  <Plus className="h-4 w-4" /> Generate BOM
                </Link>
              }
              className="py-10"
            />
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Application</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {recentBoms.map(bom => (
                  <tr key={bom.id}>
                    <td className="font-medium text-slate-900">{bom.project_name}</td>
                    <td>{bom.application_type}</td>
                    <td className="capitalize">{bom.bom_type}</td>
                    <td><StatusBadge status={bom.current_status} /></td>
                    <td className="text-slate-500">{formatDate(bom.created_at)}</td>
                    <td>
                      <Link
                        to={`/bom/${bom.id}`}
                        className="text-xs text-primary-600 hover:text-primary-800 font-medium"
                      >
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  )
}
