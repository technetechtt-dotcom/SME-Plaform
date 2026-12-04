import { useEffect,useState,type FormEvent } from 'react';
const base=(import.meta.env.VITE_API_BASE_URL||'').replace(/\/$/,'');
type Enrolment={id:string;programme_name:string;business_name:string|null;beneficiary_id:string;beneficiary_email:string;mentor_id:string|null;mentor_email:string|null};
async function api(path:string,options:RequestInit={}){const r=await fetch(base+path,{...options,credentials:'include',headers:{'Content-Type':'application/json',...options.headers}});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'Request failed');return d;}
export function StaffForms({tenant,kind,onSuccess}:{tenant:string;kind:'task'|'session';onSuccess:()=>void}){
 const [rows,setRows]=useState<Enrolment[]>([]),[id,setId]=useState(''),[title,setTitle]=useState(''),[details,setDetails]=useState(''),[date,setDate]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 useEffect(()=>{let current=true;api('/organisations/'+tenant+'/enrolments').then(r=>{if(current)setRows(r.data||[]);}).catch(e=>{if(current)setError(e.message);});return()=>{current=false;};},[tenant]);
 const chosen=rows.find(e=>e.id===id);
 async function submit(e:FormEvent){e.preventDefault();if(!chosen)return;setBusy(true);setError('');setNotice('');try{
 const body=kind==='task'?{enrolmentId:id,assigneeId:chosen.beneficiary_id,title,description:details,...(date?{dueAt:new Date(date).toISOString()}:{})}:{enrolmentId:id,mentorId:chosen.mentor_id,beneficiaryId:chosen.beneficiary_id,startsAt:new Date(date).toISOString(),notes:details};
 await api('/organisations/'+tenant+'/'+(kind==='task'?'tasks':'sessions'),{method:'POST',body:JSON.stringify(body)});
 setTitle('');setDetails('');setDate('');setNotice('Record created.');onSuccess();
 }catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <form onSubmit={submit} className="border rounded-lg p-4 space-y-3"><h3 className="font-semibold">{kind==='task'?'Assign programme task':'Schedule mentoring session'}</h3>
 <label className="block text-sm">Entrepreneur and programme<select required value={id} onChange={e=>setId(e.target.value)} className="border rounded p-2 block w-full"><option value="">Choose enrolment</option>{rows.filter(e=>kind==='task'||e.mentor_id).map(e=><option key={e.id} value={e.id}>{e.business_name||e.beneficiary_email} — {e.programme_name}</option>)}</select></label>
 {kind==='session'?<p className="text-sm">Assigned service provider: {chosen?.mentor_email||'Select an enrolment'}</p>:<label className="block text-sm">Title<input required minLength={2} maxLength={200} value={title} onChange={e=>setTitle(e.target.value)} className="border rounded p-2 block w-full"/></label>}
 <label className="block text-sm">{kind==='task'?'Deadline':'Session date'}<input type="datetime-local" required={kind==='session'} value={date} onChange={e=>setDate(e.target.value)} className="border rounded p-2 block w-full"/></label>
 <label className="block text-sm">Details<textarea maxLength={10000} value={details} onChange={e=>setDetails(e.target.value)} className="border rounded p-2 block w-full"/></label>
 {error&&<p role="alert" className="text-red-700">{error}</p>}{notice&&<p role="status">{notice}</p>}
 <button disabled={busy||!chosen||(kind==='session'&&!chosen.mentor_id)} className="rounded bg-gray-900 text-white px-4 py-2 disabled:opacity-50">Save {kind}</button></form>;
}
