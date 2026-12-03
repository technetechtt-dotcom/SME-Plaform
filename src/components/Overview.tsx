import { useEffect,useState } from 'react';
type Metrics={programmes:string;enrolled:string;open_tasks:string;completed_tasks:string;sessions:string;returns:string;budget_cents:string;approved_cents:string};
type Target='programmes'|'tasks'|'sessions'|'returns'|'signoffs';
const base=(import.meta.env.VITE_API_BASE_URL||'').replace(/\/$/,'');
const money=(value:string)=>new Intl.NumberFormat('en-ZA',{style:'currency',currency:'ZAR'}).format(Number(value)/100);
export function Overview({tenant,onNavigate}:{tenant:string;onNavigate:(target:Target)=>void}){
 const [data,setData]=useState<{role:string;metrics:Metrics}|null>(null),[error,setError]=useState('');
 useEffect(()=>{const controller=new AbortController();fetch(base+'/organisations/'+tenant+'/overview',{credentials:'include',signal:controller.signal}).then(async r=>{if(!r.ok)throw Error('Unable to load dashboard');return r.json();}).then(setData).catch(e=>{if(!controller.signal.aborted)setError(e.message);});return()=>controller.abort();},[tenant]);
 return <section className="space-y-5"><header><h2 className="text-2xl font-semibold">Your workspace</h2><p className="text-sm text-gray-500">Current records from your organisation. Figures reflect your access permissions.</p></header>
 {error?<p role="alert" className="text-red-700">{error}</p>:!data?<p role="status">Loading dashboard…</p>:<><div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
 {([['Programmes',data.metrics.programmes,'programmes'],['Open tasks',data.metrics.open_tasks,'tasks'],['Completed tasks',data.metrics.completed_tasks,'tasks'],['Mentoring sessions',data.metrics.sessions,'sessions'],['Monthly returns',data.metrics.returns,'returns']] as [string,string,Target][]).map(([label,value,target])=><button key={label} onClick={()=>onNavigate(target)} className="text-left rounded-xl border p-5 hover:bg-gray-50"><span className="text-sm text-gray-600">{label}</span><strong className="block text-3xl mt-2">{value}</strong><span className="text-xs text-blue-700">View records</span></button>)}
 {['owner','admin'].includes(data.role)&&<div className="rounded-xl border p-5"><p className="text-sm text-gray-600">Enrolled applications</p><strong className="block text-3xl mt-2">{data.metrics.enrolled}</strong></div>}
 </div>{['owner','admin'].includes(data.role)&&<section className="grid sm:grid-cols-2 gap-4"><button onClick={()=>onNavigate('programmes')} className="border rounded-xl p-5 text-left"><p className="text-sm text-gray-600">Total programme budgets</p><strong className="block text-xl mt-2">{money(data.metrics.budget_cents)}</strong></button><button onClick={()=>onNavigate('signoffs')} className="border rounded-xl p-5 text-left"><p className="text-sm text-gray-600">Approved ledger allocations</p><strong className="block text-xl mt-2">{money(data.metrics.approved_cents)}</strong><p className="text-xs text-gray-500">Internal approvals, not bank payments.</p></button></section>}</>}
 </section>;
}
