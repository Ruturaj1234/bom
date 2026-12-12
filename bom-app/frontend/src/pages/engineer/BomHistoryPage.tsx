import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { History, ExternalLink, FileText } from 'lucide-react'
import { bomService } from '@/services/bomService'
import { Card } from '@/components/ui/Card'
import { StatusBadge } from '@/components/ui/Badge'
import { PageLoader } from '@/components/ui/LoadingSpinner'
import { EmptyState } from '@/components/ui/EmptyState'
import { formatDate } from '@/lib/utils'
import { useAuthStore } from '@/store/authStore'
import type { BomDocument } from '@/types'

type HistoryBom = BomDocument & { rejection_reason?: string; status_notes?: string }
export default function BomHistoryPage() {
  const admin = useAuthStore(s=>s.profile?.role === 'admin')
  const uid = useAuthStore(s=>s.profile?.uid)
  const [status,setStatus] = useState('all')
  const [cursor,setCursor] = useState<string[]>([])
  const [search,setSearch] = useState('')
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['boms-history',uid,status,cursor],
    queryFn: () => bomService.list({limit:50,status:status==='all'?undefined:status,offset_doc_id:cursor[cursor.length-1]}) as Promise<HistoryBom[]>,
    enabled:!!uid,
  })
  const boms=(data??[]).filter(b=>`${b.project_name} ${b.customer_name??''} ${b.owner_name??''}`.toLowerCase().includes(search.toLowerCase()))
  return <div className="space-y-4 max-w-7xl">
    <div className="section-header"><div><h1 className="flex items-center gap-2"><History className="h-5 w-5 text-primary-600"/>{admin?'BOM Reviews':'BOM History'}</h1><p className="text-sm text-slate-500">{admin?'Review submitted BOMs and track decisions.':'Track your BOMs, review decisions and revisions.'}</p></div>{!admin&&<div className="flex gap-2"><Link to="/bom/quick" className="btn-primary"><FileText className="h-4 w-4"/> Quick BOM</Link><Link to="/bom/custom" className="btn-secondary">Custom BOM</Link></div>}</div>
    <div className="flex gap-2 flex-wrap">{[['all','All'],['under_review','Under Review'],['draft','Draft'],['approved','Approved'],['rejected','Rejected'],['archived','Archived']].map(([v,l])=><button key={v} className={status===v?'btn-primary':'btn-secondary'} onClick={()=>{setStatus(v);setCursor([])}}>{l}</button>)}</div>
    <div className="flex gap-2"><input className="field-input" placeholder="Search current page" value={search} onChange={e=>setSearch(e.target.value)}/><button className="btn-secondary" onClick={()=>refetch()}>Refresh</button></div>
    <Card><div className="overflow-x-auto">{isLoading?<PageLoader/>:isError?<p className="p-4 text-red-600">Could not load BOMs. Check API and Firestore indexes.</p>:!boms.length?<EmptyState icon={History} title="No BOMs found" description="No matching BOMs on this page." className="py-12"/>:<table className="data-table"><thead><tr>{['Project','Customer',...(admin?['Engineer']:[]),'Application','Type','Revision','Status','Review remarks','Created',''].map((x,i)=><th key={i}>{x}</th>)}</tr></thead><tbody>{boms.map(b=><tr key={b.id}><td className="font-medium">{b.project_name}</td><td>{b.customer_name??'—'}</td>{admin&&<td>{b.owner_name??b.owner_uid}</td>}<td>{b.application_type}</td><td className="capitalize">{b.bom_type}</td><td>Rev {b.current_revision}</td><td><StatusBadge status={b.current_status}/></td><td className="max-w-xs break-words text-xs">{b.current_status==='rejected'?b.rejection_reason??b.status_notes??'—':b.status_notes??'—'}</td><td>{formatDate(b.created_at)}</td><td><Link to={`/bom/${b.id}`} className="btn-ghost btn-sm flex items-center gap-1"><ExternalLink className="h-3.5 w-3.5"/>{admin&&b.current_status==='under_review'?'Review':'Open'}</Link></td></tr>)}</tbody></table>}</div></Card>
    <div className="flex justify-end gap-2"><button className="btn-secondary" disabled={!cursor.length||isLoading} onClick={()=>setCursor(c=>c.slice(0,-1))}>Previous</button><button className="btn-secondary" disabled={isLoading||(data?.length??0)<50} onClick={()=>{const last=data?.[data.length-1];if(last)setCursor(c=>[...c,last.id])}}>Next</button></div>
  </div>
}
