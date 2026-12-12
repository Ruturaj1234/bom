import { useParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Download, FileSpreadsheet, AlertTriangle, Info,
  CheckCircle, XCircle, ChevronDown, ChevronUp
} from 'lucide-react'
import { toast } from 'sonner'
import { bomService } from '@/services/bomService'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { StatusBadge } from '@/components/ui/Badge'
import { PageLoader } from '@/components/ui/LoadingSpinner'
import { formatDate, starterLabel } from '@/lib/utils'
import type { BomLineItem, BomDocument, Product } from '@/types'
import { useState } from 'react'
import { useAuthStore } from '@/store/authStore'
import { catalogueService } from '@/services/catalogueService'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'

function StatusIcon({ status }: { status: string }) {
  if (status === 'matched')   return <CheckCircle className="h-3.5 w-3.5 text-green-500" />
  if (status === 'missing')   return <XCircle className="h-3.5 w-3.5 text-red-500" />
  if (status === 'unverified') return <AlertTriangle className="h-3.5 w-3.5 text-yellow-500" />
  return <Info className="h-3.5 w-3.5 text-slate-400" />
}

function CalcSummary({ bom }: { bom: BomDocument & { revisions?: Array<Record<string, unknown>> } }) {
  const [open, setOpen] = useState(false)
  const revision = bom.revisions?.[0] as Record<string, unknown> | undefined
  const calc = revision?.calculation_snapshot as Record<string, unknown> | undefined
  if (!calc) return null

  const pumps = (calc.pumps as Array<Record<string, unknown>>) ?? []

  return (
    <Card>
      <CardHeader>
        <h3>Electrical Calculation Summary</h3>
        <button onClick={() => setOpen(o => !o)} className="btn-ghost btn-sm">
          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
      </CardHeader>
      {open && (
        <CardBody>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
            {[
              ['Supply Voltage', `${calc.supply_voltage} V`],
              ['Total Operating Current', `${calc.total_operating_current_a} A`],
              ['Main Incomer Rating', `${calc.main_incomer_rating_a} A`],
              ['Panel IP Rating', String(calc.panel_ip_rating)],
            ].map(([label, val]) => (
              <div key={label} className="bg-slate-50 rounded p-3">
                <p className="text-xs text-slate-500">{label}</p>
                <p className="text-sm font-semibold font-mono text-slate-800 mt-0.5">{val}</p>
              </div>
            ))}
          </div>
          {/* Per-pump */}
          {pumps.length > 0 && (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Pump</th><th>Motor kW</th><th>Calc. FLC (A)</th>
                  <th>Current Used (A)</th><th>Feeder (A)</th><th>Starter</th>
                </tr>
              </thead>
              <tbody>
                {pumps.map((p, i) => (
                  <tr key={i}>
                    <td>{(p.pump_index as number) + 1}</td>
                    <td className="font-mono">{String(p.motor_kw)}</td>
                    <td className="font-mono">{String(p.calculated_flc_a)}</td>
                    <td className="font-mono">{String(p.current_used_a)}</td>
                    <td className="font-mono">{String(p.feeder_protection_a)}</td>
                    <td>{starterLabel(String(p.starter_type))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {/* Warnings */}
          {((calc.warnings as string[]) ?? []).map((w, i) => (
            <div key={i} className="mt-3 flex items-start gap-2 p-2 rounded bg-yellow-50 border border-yellow-200">
              <AlertTriangle className="h-3.5 w-3.5 text-yellow-600 mt-0.5 shrink-0" />
              <p className="text-xs text-yellow-800">{w}</p>
            </div>
          ))}
        </CardBody>
      )}
    </Card>
  )
}

type Row = BomLineItem & { reviewed_by_uid?: string; review_notes?: string; verify?: boolean; newRow?: boolean }
type Revision = { revision: number; status: string; line_items_snapshot: Row[]; notes?: string; review_action_notes?: string; calculation_snapshot?: unknown }
type Detail = BomDocument & { revisions?: Revision[]; rejection_reason?: string; status_notes?: string }
const errorText = (e: unknown) => {
  const err = e as { response?: { data?: { detail?: unknown } }; message?: string }
  const detail = err.response?.data?.detail
  return typeof detail === 'string' ? detail : err.message || 'Request failed'
}

function RowEditor({ row, admin, onSave, onClose }: { row: Row; admin: boolean; onSave: (r: Row) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(row)
  const [verify, setVerify] = useState(false)
  const [remarks, setRemarks] = useState('')
  const { data: products, isLoading, isError } = useQuery({ queryKey: ['review-products', draft.category_id], queryFn: () => catalogueService.products({ category_id: draft.category_id, page_size: 100 }), enabled: !!draft.category_id })
  const { data: categories } = useQuery({ queryKey: ['review-categories'], queryFn: catalogueService.categories })
  const { data: manufacturers } = useQuery({ queryKey: ['review-manufacturers'], queryFn: catalogueService.manufacturers })
  const { data: currentProduct } = useQuery({ queryKey: ['review-product', draft.product_id], queryFn: () => catalogueService.product(draft.product_id!), enabled: !!draft.product_id })
  const options = (products ?? []).filter(p => p.is_active && p.category_id === draft.category_id)
  const choose = (p?: Product) => {
    setVerify(false); setRemarks('')
    setDraft(d => ({ ...d, product_id: p?.id, product_name: p?.name, manufacturer_id: p?.manufacturer_id, manufacturer_name: p?.manufacturer_name ?? manufacturers?.find(m=>m.id===p?.manufacturer_id)?.name, part_number: p?.part_number, unit: p?.unit ?? d.unit, status: p ? 'requires_review' : 'missing', matched_specs: {}, recommendation_score: undefined, reviewed_by_uid: undefined, review_notes: undefined }))
  }
  return <Modal open={true} onClose={onClose} title={row.newRow ? 'Add Component' : 'Edit Component'}>
    <div className="space-y-3">
      <label className="field-label">Category</label>
      <select className="field-input" disabled={!row.newRow} value={draft.category_id} onChange={e=>{ const c=categories?.find(x=>x.id===e.target.value); choose(); setDraft(d=>({...d,category_id:e.target.value,category_name:c?.name??'',description:c?.name??''})) }}>
        <option value="">Select category</option>{(categories??[]).filter(c=>c.is_active).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}{!row.newRow && !categories?.some(c=>c.id===draft.category_id) && <option value={draft.category_id}>{draft.category_name}</option>}
      </select>
      <Input label="Description" disabled={!row.newRow} value={draft.description} onChange={e=>setDraft(d=>({...d,description:e.target.value}))}/>
      <label className="field-label">Catalogue product</label>
      <select className="field-input" value={draft.product_id??''} onChange={e=>choose(options.find(p=>p.id===e.target.value))} disabled={isLoading || isError}>
        <option value="">No product selected</option>{draft.product_id && !options.some(p=>p.id===draft.product_id) && <option value={draft.product_id}>{draft.product_name??draft.product_id} (current)</option>}{options.map(p=><option key={p.id} value={p.id}>{p.name} — {p.part_number??'No part number'}</option>)}
      </select>
      {isError && <p className="text-xs text-red-600">Catalogue could not be loaded.</p>}
      <Input label="Quantity" type="number" min={1} step={1} value={draft.quantity} onChange={e=>{setVerify(false);setDraft(d=>({...d,quantity:Number(e.target.value)}))}}/>
      <div className="grid grid-cols-2 gap-2 text-xs"><div className="bg-slate-50 p-2"><strong>Required specifications</strong><pre className="whitespace-pre-wrap break-words">{JSON.stringify(draft.required_specs,null,2)}</pre></div><div className="bg-slate-50 p-2"><strong>Catalogue specifications</strong><pre className="whitespace-pre-wrap break-words">{JSON.stringify(currentProduct?.specifications??[],null,2)}</pre></div></div>
      <label className="field-label">Component notes</label><textarea className="field-input" value={draft.notes??''} onChange={e=>setDraft(d=>({...d,notes:e.target.value}))}/>
      {admin && <div className="border rounded p-3 space-y-2"><label className="flex gap-2 text-sm"><input type="checkbox" checked={verify} onChange={e=>setVerify(e.target.checked)}/> I have checked the selected product against the engineering requirements and supporting evidence.</label>{verify && <textarea className="field-input" placeholder="Required: datasheet reference and technical verification remarks" value={remarks} onChange={e=>setRemarks(e.target.value)}/>}</div>}
      <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={()=>onSave({...draft,verify,review_notes:verify?remarks:draft.review_notes})} disabled={!draft.category_id||!Number.isInteger(draft.quantity)||draft.quantity<1||(verify&&(!remarks.trim()||!draft.product_id))}>Apply to BOM</Button></div>
    </div>
  </Modal>
}

export default function BomResultPage() {
  const { id } = useParams<{ id: string }>()
  const qc = useQueryClient()
  const profile = useAuthStore(s=>s.profile)
  const admin = profile?.role === 'admin'
  const { data, isLoading, isError } = useQuery({ queryKey:['bom',id,profile?.uid], queryFn:()=>bomService.get(id!) as Promise<Detail>, enabled:!!id })
  const [draft,setDraft] = useState<Row[]|null>(null)
  const [baseRevision,setBaseRevision] = useState(0)
  const [editor,setEditor] = useState<Row|null>(null)
  const [remarks,setRemarks] = useState('')
  const [decision,setDecision] = useState<'approved'|'rejected'|null>(null)
  const refresh = async () => { await Promise.all([qc.invalidateQueries({queryKey:['bom',id]}),qc.invalidateQueries({queryKey:['boms-history']}),qc.invalidateQueries({queryKey:['admin-dashboard']})]); }
  const save = useMutation({mutationFn:()=>bomService.update(id!,{expected_revision:baseRevision,line_items:(draft??[]).map(r=>({id:r.newRow?null:r.id,category_id:r.category_id,product_id:r.product_id??null,quantity:r.quantity,description:r.description,notes:r.notes??null,verify:!!r.verify,review_notes:r.review_notes??null}))}),onSuccess:async()=>{await refresh();setDraft(null);toast.success('New BOM revision saved')},onError:e=>toast.error(errorText(e))})
  const transition = useMutation({mutationFn:(status:string)=>bomService.transition(id!,status,remarks.trim()||undefined,data?.current_revision),onSuccess:async()=>{await refresh();setDecision(null);setRemarks('');toast.success('BOM status updated')},onError:e=>toast.error(errorText(e))})
  const download = async (kind:'excel'|'pdf')=>{try{const blob=await (kind==='excel'?bomService.exportExcel(id!):bomService.exportPdf(id!));const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`BOM_${data?.project_name??id}.${kind==='excel'?'xlsx':'pdf'}`;a.click();URL.revokeObjectURL(url)}catch(e){toast.error(errorText(e))}}
  if(isLoading)return <PageLoader/>
  if(isError||!data)return <p>BOM could not be loaded.</p>
  const bom=data
  const revision=bom.revisions?.find(r=>r.revision===bom.current_revision)
  const rows=draft??revision?.line_items_snapshot??[]
  const owner=profile?.uid===bom.owner_uid
  const canEdit=admin?bom.current_status==='under_review':owner&&['draft','rejected'].includes(bom.current_status)
  const canSubmit=owner&&['draft','rejected'].includes(bom.current_status)
  const canReview=admin&&bom.current_status==='under_review'
  const unresolved=rows.filter(r=>!r.product_id||!['matched','manual'].includes(r.status)||(r.status==='manual'&&(!r.reviewed_by_uid||!r.review_notes)))
  const busy=save.isPending||transition.isPending
  return <div className="space-y-5 max-w-7xl">
    <div className="section-header flex-wrap gap-3"><div><div className="flex items-center gap-2"><h1>{bom.project_name}</h1><StatusBadge status={bom.current_status}/></div><p className="text-sm text-slate-500">{bom.application_type} · {bom.bom_type} BOM · Rev {bom.current_revision} · {formatDate(bom.created_at)}</p></div><div className="flex flex-wrap gap-2">
      <Button size="sm" variant="secondary" disabled={!!draft||busy} onClick={()=>download('excel')}><FileSpreadsheet className="h-4 w-4"/> Excel</Button><Button size="sm" variant="secondary" disabled={!!draft||busy} onClick={()=>download('pdf')}><Download className="h-4 w-4"/> PDF</Button>
      {canEdit&&!draft&&<Button size="sm" disabled={busy||!revision} onClick={()=>{setBaseRevision(bom.current_revision);setDraft(rows.map(r=>({...r})))}}>Edit BOM</Button>}
      {draft&&<><Button variant="secondary" size="sm" disabled={busy} onClick={()=>setDraft(null)}>Cancel</Button><Button size="sm" loading={save.isPending} disabled={busy} onClick={()=>save.mutate()}>Save Changes</Button></>}
      {canSubmit&&!draft&&<Button size="sm" disabled={busy||!revision} onClick={()=>transition.mutate('under_review')}>{bom.current_status==='rejected'?'Resubmit for Review':'Submit for Review'}</Button>}
      {canReview&&!draft&&<><Button variant="danger" size="sm" disabled={busy} onClick={()=>setDecision('rejected')}>Reject BOM</Button><Button size="sm" disabled={busy||!revision} onClick={()=>setDecision('approved')}>Approve BOM</Button></>}
    </div></div>
    {bom.current_status==='rejected'&&<div className="bg-red-50 border border-red-200 rounded p-3 text-sm text-red-800">Rejection reason: {bom.rejection_reason||bom.status_notes||'No reason recorded'}</div>}
    {bom.current_status==='approved'&&<div className="bg-green-50 border rounded p-3 text-sm">Administratively approved and locked. {bom.status_notes}</div>}
    {!!unresolved.length&&<div className="bg-yellow-50 border border-yellow-200 rounded p-3 text-sm">{unresolved.length} component(s) have unresolved matching or verification details. Administrative approval can proceed with these exceptions. Resolve missing or incompatible products before procurement or installation.</div>}
    <CalcSummary bom={{...bom,revisions:revision?[revision as unknown as Record<string,unknown>]:[]}}/>
    <Card><CardHeader><h3>Bill of Materials ({rows.length} items)</h3>{draft&&<Button size="sm" variant="secondary" onClick={()=>setEditor({id:crypto.randomUUID(),sr_no:rows.length+1,category_id:'',category_name:'',description:'',quantity:1,unit:'EA',required_specs:{},matched_specs:{},status:'missing',is_manual_entry:true,alternatives:[],newRow:true})}>Add Component</Button>}</CardHeader><div className="overflow-x-auto"><table className="data-table"><thead><tr>{['Sr.','Category','Description','Product','Manufacturer','Part No.','Qty','Score','Status',...(draft?['Actions']:[])].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={r.id}><td>{i+1}</td><td>{r.category_name}</td><td>{r.description}{r.review_notes&&<p className="text-xs text-slate-500">Review: {r.review_notes}</p>}</td><td>{r.product_name??'Not matched'}</td><td>{r.manufacturer_name??'—'}</td><td>{r.part_number??'—'}</td><td>{r.quantity} {r.unit}</td><td>{r.recommendation_score==null?'—':`${Math.round(r.recommendation_score*100)}%`}</td><td><span className="flex items-center gap-1"><StatusIcon status={r.status}/><StatusBadge status={r.status}/></span>{r.verify&&<p className="text-xs">Verification pending save</p>}</td>{draft&&<td><Button size="sm" variant="secondary" onClick={()=>setEditor(r)}>Edit / Verify</Button>{r.is_manual_entry&&<Button size="sm" variant="danger" onClick={()=>setDraft(d=>d?.filter(x=>x.id!==r.id)??null)}>Remove</Button>}</td>}</tr>)}</tbody></table></div></Card>
    <Card><CardHeader><h3>Revision History</h3></CardHeader><CardBody>{bom.revisions?.map(r=><div key={r.revision} className="flex justify-between border-b py-2 text-sm"><span>Revision {r.revision} · {r.status}</span><span>{r.review_action_notes??r.notes??''}</span></div>)}</CardBody></Card>
    <p className="text-xs text-slate-500">Recommendation scores are not safety ratings. All components and calculations require qualified engineering review. Generated requirements cannot be removed or reduced in this editor; regenerate for engineering design changes.</p>
    {editor&&<RowEditor key={editor.id} row={editor} admin={canReview} onClose={()=>setEditor(null)} onSave={r=>{setDraft(d=>{if(!d)return d;return d.some(x=>x.id===r.id)?d.map(x=>x.id===r.id?r:x):[...d,r]});setEditor(null)}}/>}
    {decision&&<Modal open={true} onClose={()=>setDecision(null)} title={decision==='approved'?'Approve BOM':'Reject BOM'}><div className="space-y-3"><p className="text-sm">{decision==='approved'?`Approve this BOM as a whole? ${unresolved.length} component(s) have unresolved matching or verification details. All component statuses, including missing and incompatible, will remain unchanged. This is administrative acceptance only, not procurement, installation or electrical safety clearance. Approval locks this revision.`:'Enter the reason so the engineer can correct and resubmit.'}</p><textarea className="field-input" placeholder={decision==='rejected'?'Required rejection reason':'Optional approval remarks'} value={remarks} onChange={e=>setRemarks(e.target.value)}/><Button loading={transition.isPending} disabled={(decision==='rejected'&&!remarks.trim())||busy} onClick={()=>transition.mutate(decision)}>{decision==='approved'?'Confirm Approval':'Confirm Rejection'}</Button></div></Modal>}
  </div>
}
