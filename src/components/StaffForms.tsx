import { useEffect,useState,type FormEvent } from 'react';
const base=(import.meta.env.VITE_API_BASE_URL||'').replace(/\/$/,'');
type Person={id:string;email:string;role:string};
async function api(path:string,options:RequestInit={}){
 const response=await fetch(base+path,{...options,credentials:'include',headers:{'Content-Type':'application/json',...options.headers}});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.error||'Request failed');
 return data;
}
export function StaffForms({tenant,kind,onSuccess}:{tenant:string;kind:'task'|'session';onSuccess:()=>void}){
 const [people,setPeople]=useState<Person[]>([]),[beneficiary,setBeneficiary]=useState(''),[mentor,setMentor]=useState(''),[title,setTitle]=useState(''),[details,setDetails]=useState(''),[date,setDate]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 useEffect(()=>{let current=true;api('/organisations/'+tenant+'/participants').then(r=>{if(current)setPeople(r.data||[]);}).catch(e=>{if(current)setError(e.message);});return()=>{current=false;};},[tenant]);
 async function submit(e:FormEvent){e.preventDefault();setBusy(true);setError('');setNotice('');try{
 const body=kind==='task'?{assigneeId:beneficiary,title,description:details,...(date?{dueAt:new Date(date).toISOString()}:{})}:{mentorId:mentor,beneficiaryId:beneficiary,startsAt:new Date(date).toISOString(),notes:details};
 await api('/organisations/'+tenant+'/'+(kind==='task'?'tasks':'sessions'),{method:'POST',body:JSON.stringify(body)});
 setTitle('');setDetails('');setDate('');setNotice('Record created.');onSuccess();
 }catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <form onSubmit={submit} className="border rounded-lg p-4 space-y-3"><h3 className="font-semibold">{kind==='task'?'Assign task':'Log mentoring session'}</h3>
 <label className="block text-sm">Beneficiary<select required value={beneficiary} onChange={e=>setBeneficiary(e.target.value)} className="border rounded p-2 block w-full"><option value="">Choose beneficiary</option>{people.filter(p=>p.role==='beneficiary').map(p=><option key={p.id} value={p.id}>{p.email}</option>)}</select></label>
 {kind==='session'?<label className="block text-sm">Mentor<select required value={mentor} onChange={e=>setMentor(e.target.value)} className="border rounded p-2 block w-full"><option value="">Choose mentor</option>{people.filter(p=>p.role==='mentor').map(p=><option key={p.id} value={p.id}>{p.email}</option>)}</select></label>:<label className="block text-sm">Title<input required minLength={2} maxLength={200} value={title} onChange={e=>setTitle(e.target.value)} className="border rounded p-2 block w-full"/></label>}
 <label className="block text-sm">{kind==='task'?'Deadline':'Session date'}<input type="datetime-local" required={kind==='session'} value={date} onChange={e=>setDate(e.target.value)} className="border rounded p-2 block w-full"/></label>
 <label className="block text-sm">Details<textarea maxLength={10000} value={details} onChange={e=>setDetails(e.target.value)} className="border rounded p-2 block w-full"/></label>
 {error&&<p role="alert" className="text-red-700">{error}</p>}{notice&&<p role="status">{notice}</p>}
 <button disabled={busy||!beneficiary||(kind==='session'&&!mentor)} className="rounded bg-gray-900 text-white px-4 py-2 disabled:opacity-50">Save {kind}</button></form>;
}
