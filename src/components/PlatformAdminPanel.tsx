import { useCallback, useEffect, useState } from 'react';
type Organisation={id:string;name:string;slug:string;status:'pending'|'active'|'suspended'};
type Row=Record<string,unknown>;
const money=(cents:unknown)=>`R ${(Number(cents||0)/100).toLocaleString('en-ZA',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const base=(import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/,'');
async function api(path:string,options:RequestInit={}) {
 const res=await fetch(base+path,{...options,credentials:'include',headers:{'Content-Type':'application/json',...options.headers}});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(data.error||'Request failed');
 return data;
}
export function PlatformAdminPanel(){
 const [status,setStatus]=useState<'pending'|'active'|'suspended'>('pending');
 const [items,setItems]=useState<Organisation[]>([]);
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const load=useCallback(async()=>{
  setBusy(true);setError('');
  try{const r=await api('/platform-admin/organisations?status='+status);setItems(r.data);}
  catch(e){setError((e as Error).message);}
  finally{setBusy(false);}
 },[status]);
 useEffect(()=>{void load();},[load]);
 const [commercial,setCommercial]=useState<{metrics:Row;planMix:Row[]}|null>(null);
 const [privacy,setPrivacy]=useState<Row[]>([]);
 const loadOps=useCallback(async()=>{
  try{
   const [c,p]=await Promise.all([api('/platform-admin/commercial'),api('/platform-admin/privacy-requests')]);
   setCommercial(c);setPrivacy(p.data);
  }catch(e){setError((e as Error).message);}
 },[]);
 useEffect(()=>{void loadOps();},[loadOps]);
 const privacyAction=async(id:string,action:'review'|'approved'|'refused'|'complete')=>{
  const notes=window.prompt('Decision notes (recorded for audit)')||'';
  const reference=action==='complete'?window.prompt('Reference to actual fulfilment evidence'):null;
  if(action==='complete'&&(!reference||!window.confirm('Confirm actual fulfilment and lawful retention review have been completed.')))return;
  setBusy(true);setError('');
  try{
   if(action==='complete')await api('/platform-admin/privacy-requests/'+id+'/complete',{method:'POST',body:JSON.stringify({decisionNotes:notes,fulfilmentReference:reference,retentionReviewed:true,fulfilled:true})});
   else await api('/platform-admin/privacy-requests/'+id,{method:'PATCH',body:JSON.stringify({status:action,decisionNotes:notes})});
   await loadOps();
  }catch(e){setError((e as Error).message);}
  finally{setBusy(false);}
 };
 const decide=async (id:string,next:'active'|'suspended')=>{
  if(!window.confirm(next==='active'?'Approve this organisation?':'Suspend this organisation?'))return;
  setBusy(true);setError('');
  try{await api('/platform-admin/organisations/'+id+'/decision',{method:'POST',body:JSON.stringify({status:next})});await load();}
  catch(e){setError((e as Error).message);}
  finally{setBusy(false);}
 };
 return <section className="rounded-xl border bg-white p-4 sm:p-6 space-y-4">
  <h2 className="text-xl font-semibold">Platform administration</h2>
  <p className="text-sm text-gray-600">Organisation review and activation. Every decision is recorded in the audit log.</p>
  {error&&<p role="alert" className="rounded bg-red-50 p-3 text-red-700">{error}</p>}
  <div className="flex flex-wrap gap-2">
   {(['pending','active','suspended'] as const).map(s=><button key={s} type="button" onClick={()=>setStatus(s)} aria-pressed={status===s}
    className={`rounded px-3 py-2 capitalize ${status===s?'bg-gray-900 text-white':'border'}`}>{s}</button>)}
   <button type="button" onClick={()=>void load()} className="rounded border px-3 py-2">Refresh</button>
  </div>
  {busy&&<p role="status">Loading…</p>}
  {!busy&&items.length===0&&<p>No {status} organisations found.</p>}
  <ul className="divide-y">
   {items.map(org=><li key={org.id} className="py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
    <div><p className="font-medium break-words">{org.name}</p><p className="text-sm text-gray-500">{org.slug}</p></div>
    <div className="flex gap-2">
     {org.status!=='active'&&<button disabled={busy} type="button" onClick={()=>void decide(org.id,'active')} className="rounded bg-green-700 text-white px-3 py-2 disabled:opacity-50">Approve</button>}
     {org.status!=='suspended'&&<button disabled={busy} type="button" onClick={()=>void decide(org.id,'suspended')} className="rounded border px-3 py-2 disabled:opacity-50">Suspend</button>}
    </div>
   </li>)}
  </ul>
  {commercial&&<div className="border-t pt-4 space-y-3">
   <h3 className="font-semibold">Commercial performance</h3>
   <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
    {[
     ['Organisations',commercial.metrics.organisations],['Active subscriptions',commercial.metrics.active_subscriptions],
     ['Monthly recurring revenue',money(commercial.metrics.mrr_cents)],['Collected to date',money(commercial.metrics.collected_cents)],
     ['Outstanding invoices',money(commercial.metrics.outstanding_cents)],['Open support tickets',commercial.metrics.open_support_tickets],
     ['Open privacy requests',commercial.metrics.open_privacy_requests],['Quarantined documents',commercial.metrics.quarantined_documents]
    ].map(([k,v])=><div key={String(k)} className="border rounded-lg p-3"><p className="text-xs text-gray-500">{String(k)}</p><p className="text-lg font-semibold">{String(v)}</p></div>)}
   </div>
   <p className="text-sm text-gray-600">Plan mix: {commercial.planMix.map(p=>`${String(p.name)} · ${String(p.subscriptions)}`).join('  |  ')||'—'}</p>
  </div>}
  <div className="border-t pt-4 space-y-3">
   <h3 className="font-semibold">Privacy request administration</h3>
   <p className="text-sm text-gray-600">Data-subject requests with statutory due dates. Completing an erasure request anonymises the account and destroys credentials immediately.</p>
   {privacy.length===0?<p className="text-sm">No privacy requests.</p>:
   <ul className="divide-y">
    {privacy.map(r=><li key={String(r.id)} className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
     <div><p className="font-medium capitalize">{String(r.request_type)} — {String(r.status)}</p>
      <p className="text-sm text-gray-500">{String(r.requester_email)} · due {r.due_at?new Date(String(r.due_at)).toLocaleDateString('en-ZA'):'—'}{r.details?` · ${String(r.details)}`:''}</p></div>
     {r.status!=='completed'&&<div className="flex gap-2 flex-wrap">
      {r.status==='pending'&&<button disabled={busy} type="button" onClick={()=>void privacyAction(String(r.id),'review')} className="rounded border px-3 py-2 disabled:opacity-50">Start review</button>}
      {(r.status==='pending'||r.status==='review')&&<><button disabled={busy} type="button" onClick={()=>void privacyAction(String(r.id),'approved')} className="rounded border px-3 py-2 disabled:opacity-50">Approve</button>
      <button disabled={busy} type="button" onClick={()=>void privacyAction(String(r.id),'refused')} className="rounded border px-3 py-2 disabled:opacity-50">Refuse</button></>}
      {r.status==='approved'&&<button disabled={busy} type="button" onClick={()=>void privacyAction(String(r.id),'complete')} className="rounded bg-gray-900 text-white px-3 py-2 disabled:opacity-50">Complete</button>}
     </div>}
    </li>)}
   </ul>}
  </div>
 </section>;
}
