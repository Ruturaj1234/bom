import { useQuery } from '@tanstack/react-query'
import { Users, FileText, Package, Settings, AlertCircle, ExternalLink, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useState } from 'react'
import { api } from '@/lib/api'
import { bomService } from '@/services/bomService'
import { useAuthStore } from '@/store/authStore'
import { StatCard } from '@/components/ui/Card'
import { PageLoader } from '@/components/ui/LoadingSpinner'
import { StatusBadge } from '@/components/ui/Badge'
import { formatDate } from '@/lib/utils'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell
} from 'recharts'

const CHART_COLORS = ['#1d47ad', '#5b9bf7', '#16a34a', '#d97706', '#dc2626']
const REVIEW_FILTERS = [
  { value: 'under_review', label: 'Pending Review' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
] as const

type ReviewStatus = typeof REVIEW_FILTERS[number]['value']

export default function AdminDashboardPage() {
  const profile = useAuthStore(s => s.profile)
  const isAdmin = profile?.role === 'admin'
  const [reviewStatus, setReviewStatus] = useState<ReviewStatus>('under_review')
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['admin-dashboard', profile?.uid],
    queryFn: () => api.get('/analytics/dashboard/admin').then(r => r.data),
    enabled: isAdmin,
    refetchOnWindowFocus: true,
  })
  const reviews = useQuery({
    queryKey: ['boms-history', profile?.uid, 'dashboard', reviewStatus],
    queryFn: () => bomService.list({ status: reviewStatus, limit: 10 }),
    enabled: isAdmin,
    refetchOnWindowFocus: true,
  })

  if (!profile) return <PageLoader />
  if (!isAdmin) return <p className="text-sm text-red-600">Administrator access required.</p>
  if (isLoading) return <PageLoader />

  const bomCounts = data?.bom_counts ?? {}
  const userCounts = data?.user_counts ?? {}
  const catCounts = data?.catalogue_counts ?? {}
  const bomTypeData = [
    { name: 'Quick', value: bomCounts.quick ?? 0 },
    { name: 'Custom', value: bomCounts.custom ?? 0 },
  ]
  const bomStatusData = [
    { name: 'Draft', value: bomCounts.draft ?? 0 },
    { name: 'Review', value: bomCounts.under_review ?? 0 },
    { name: 'Approved', value: bomCounts.approved ?? 0 },
    { name: 'Rejected', value: bomCounts.rejected ?? 0 },
  ]

  return (
    <div className="space-y-6">
      <div className="section-header flex-wrap gap-3">
        <div>
          <h1>Admin Dashboard</h1>
          <p className="text-sm text-slate-500 mt-0.5">Organization-wide overview</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Link to="/admin/boms" className="btn-primary"><FileText className="h-4 w-4" /> BOM Reviews</Link>
          <Link to="/admin/users" className="btn-secondary"><Users className="h-4 w-4" /> Users</Link>
          <Link to="/admin/catalogue" className="btn-secondary"><Package className="h-4 w-4" /> Catalogue</Link>
          <Link to="/admin/rules" className="btn-secondary"><Settings className="h-4 w-4" /> Rules</Link>
        </div>
      </div>
      {isError && <p className="text-sm text-red-600">Dashboard statistics could not be loaded. Review listing can still be used.</p>}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard label="Total BOMs" value={bomCounts.total ?? 0} icon={<FileText className="h-4 w-4" />} />
        <StatCard label="Total Engineers" value={userCounts.engineers ?? 0} icon={<Users className="h-4 w-4" />} />
        <StatCard label="Catalogue Items" value={catCounts.products ?? 0} icon={<Package className="h-4 w-4" />} />
        <StatCard label="Pending Requests" value={data?.pending_product_requests ?? 0} icon={<AlertCircle className="h-4 w-4" />} className={(data?.pending_product_requests ?? 0) > 0 ? 'border-yellow-300' : ''} />
      </div>
      <div className="card p-5 space-y-4">
        <div className="flex justify-between items-center gap-3 flex-wrap">
          <div><h3>BOM Reviews</h3><p className="text-xs text-slate-500 mt-1">Review engineer submissions, verify components and record decisions.</p></div>
          <div className="flex gap-2">
            <button type="button" className="btn-secondary btn-sm" disabled={reviews.isFetching} onClick={() => { void reviews.refetch(); void refetch() }}><RefreshCw className="h-4 w-4" /> Refresh</button>
            <Link to="/admin/boms" className="btn-secondary btn-sm">All BOMs</Link>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {REVIEW_FILTERS.map(f => <button key={f.value} type="button" className={reviewStatus === f.value ? 'btn-primary' : 'btn-secondary'} onClick={() => setReviewStatus(f.value)}>{f.label}{typeof bomCounts[f.value] === 'number' ? ` (${bomCounts[f.value]})` : ''}</button>)}
        </div>
        {reviews.isLoading ? <PageLoader /> : reviews.isError ? <p className="text-sm text-red-600">Could not load review list. Check backend response and Firestore indexes.</p> : !reviews.data?.length ? <p className="py-8 text-center text-sm text-slate-500">No BOMs in this status.</p> : (
          <div className="overflow-x-auto"><table className="data-table">
            <thead><tr><th>Project</th><th>Engineer</th><th>Type</th><th>Revision</th><th>Status</th><th>Updated</th><th>Action</th></tr></thead>
            <tbody>{reviews.data.map(b => <tr key={b.id}>
              <td className="font-medium">{b.project_name}</td><td>{b.owner_name ?? b.owner_uid}</td><td className="capitalize">{b.bom_type}</td><td>Rev {b.current_revision}</td><td><StatusBadge status={b.current_status} /></td><td>{formatDate(b.updated_at ?? b.created_at)}</td><td><Link className="btn-ghost btn-sm flex items-center gap-1" to={`/bom/${b.id}`}><ExternalLink className="h-3.5 w-3.5" />{b.current_status === 'under_review' ? 'Review' : 'Open'}</Link></td>
            </tr>)}</tbody>
          </table></div>
        )}
        <p className="text-xs text-slate-500">Showing up to 10 recent BOMs in the selected status. Open All BOMs for the full list.</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="card p-5"><h3 className="mb-4">BOM Type Distribution</h3><ResponsiveContainer width="100%" height={200}><PieChart><Pie data={bomTypeData} cx="50%" cy="50%" outerRadius={70} dataKey="value" label={({ name, value }) => `${name}: ${value}`}>{bomTypeData.map((_, i) => <Cell key={i} fill={CHART_COLORS[i]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer></div>
        <div className="card p-5"><h3 className="mb-4">BOM Status</h3><ResponsiveContainer width="100%" height={200}><BarChart data={bomStatusData} margin={{ left: -10 }}><CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" /><XAxis dataKey="name" tick={{ fontSize: 12 }} /><YAxis tick={{ fontSize: 12 }} allowDecimals={false} /><Tooltip /><Bar dataKey="value" fill="#1d47ad" radius={[3, 3, 0, 0]} /></BarChart></ResponsiveContainer></div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="card p-4"><p className="stat-label mb-3">Users</p>{[['Total', userCounts.total], ['Engineers', userCounts.engineers], ['Admins', userCounts.admins], ['Active', userCounts.active]].map(([k, v]) => <div key={k} className="flex justify-between text-sm py-1 border-b border-slate-50"><span className="text-slate-600">{k}</span><span className="font-mono font-medium">{v ?? 0}</span></div>)}</div>
        <div className="card p-4"><p className="stat-label mb-3">Catalogue</p>{[['Products', catCounts.products], ['Categories', catCounts.categories], ['Manufacturers', catCounts.manufacturers]].map(([k, v]) => <div key={k} className="flex justify-between text-sm py-1 border-b border-slate-50"><span className="text-slate-600">{k}</span><span className="font-mono font-medium">{v ?? 0}</span></div>)}</div>
        <div className="card p-4"><p className="stat-label mb-3">BOMs</p>{[['Total', bomCounts.total], ['Quick', bomCounts.quick], ['Custom', bomCounts.custom], ['Approved', bomCounts.approved], ['Pending Review', bomCounts.under_review], ['Rejected', bomCounts.rejected]].map(([k, v]) => <div key={k} className="flex justify-between text-sm py-1 border-b border-slate-50"><span className="text-slate-600">{k}</span><span className="font-mono font-medium">{v ?? 0}</span></div>)}</div>
      </div>
    </div>
  )
}
