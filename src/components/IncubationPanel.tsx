import { useEffect,useState,type FormEvent } from 'react';
import { request } from '../lib/api';
type Module={id:string;programme_id:string;title:string;content:string;pathway:string;position:number;published:boolean;revision:number};
type Submission={id:string;module_id:string;response:string;status:string;feedback:string;beneficiary_email:string};
type Data={programmes:{id:string;name:string}[];modules:Module[];submissions:Submission[]};
const field='w-full rounded-lg border border-gray-300 p-2 text-sm';
const button='rounded-lg bg-gray-900 px-4 py-2 text-sm text-white disabled:opacity-50';
export function IncubationPanel({tenant,role}:{tenant:string;role:string}){
 const [data,setData]=useState<Data|null>(null);
 const [programme,setProgramme]=useState('');
 const [title,setTitle]=useState('');
 const [content,setContent]=useState('');
 const [pathway,setPathway]=useState('incubation');
 const [position,setPosition]=useState(1);
 const [answers,setAnswers]=useState<Record<string,string>>({});
 const [feedback,setFeedback]=useState<Record<string,string>>({});
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const [revision,setRevision]=useState(0);
 const [editing,setEditing]=useState<string|null>(null);
 const [draftTitle,setDraftTitle]=useState('');
 const [draftContent,setDraftContent]=useState('');
 const base='/organisations/'+tenant+'/incubation';
 const admin=['owner','admin'].includes(role);
 const staff=admin||role==='mentor';
 useEffect(()=>{let live=true;request<Data>(base).then(d=>{if(live){setData(d);setProgramme(p=>d.programmes.some(x=>x.id===p)?p:d.programmes[0]?.id||'');}}).catch(e=>{if(live)setError(e.message);});return()=>{live=false;};},[base,revision]);
 async function act(path:string,method:string,body:unknown){setBusy(true);setError('');try{await request(base+path,{method,body:JSON.stringify(body)});setRevision(x=>x+1);return true;}catch(e){setError((e as Error).message);return false;}finally{setBusy(false);}}
 async function create(e:FormEvent){e.preventDefault();if(await act('/modules','POST',{programmeId:programme,title,content,pathway,position})){setTitle('');setContent('');setPosition(p=>Math.min(1000,p+1));}}
 const modules=data?.modules.filter(m=>m.programme_id===programme)||[];
 const approved=modules.filter(m=>data?.submissions.some(s=>s.module_id===m.id&&s.status==='approved')).length;
 return <section className="space-y-5" data-testid="incubation-panel">
 <header className="rounded-xl bg-slate-900 p-5 text-white"><h2 className="text-2xl font-semibold">Incubation & enterprise development</h2><p className="mt-2 text-sm text-slate-200">Structured learning, practical business assignments and mentor-led development.</p></header>
 {error&&<p role="alert" className="rounded bg-red-50 p-3 text-red-800">{error}</p>}
 {!data&&!error&&<p role="status">Loading curriculum…</p>}
 <label className="block text-sm font-medium">Programme<select className={field} value={programme} onChange={e=>setProgramme(e.target.value)}><option value="">Select programme</option>{data?.programmes.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
 {role==='beneficiary'&&<p className="rounded-lg bg-slate-100 p-3 text-sm">{approved} of {modules.length} modules approved</p>}
 {admin&&programme&&<form onSubmit={create} className="space-y-3 rounded-xl border p-4"><h3 className="font-semibold">Create curriculum module</h3><label className="block text-sm">Pathway<select className={field} value={pathway} onChange={e=>setPathway(e.target.value)}>{['ideation','incubation','acceleration','enterprise','supplier'].map(p=><option key={p}>{p}</option>)}</select></label><label className="block text-sm">Sequence<input className={field} type="number" min={1} max={1000} required value={position} onChange={e=>setPosition(Number(e.target.value))}/></label><label className="block text-sm">Module title<input className={field} required minLength={2} maxLength={200} value={title} onChange={e=>setTitle(e.target.value)}/></label><label className="block text-sm">Learning content and assignment<textarea className={field} rows={6} required maxLength={20000} value={content} onChange={e=>setContent(e.target.value)}/></label><button className={button} disabled={busy}>Create draft module</button></form>}
 {data&&!modules.length&&<p className="text-sm text-gray-500">No accessible curriculum modules for this programme.</p>}
 {modules.map(m=><article key={m.id} className="space-y-3 rounded-xl border bg-white p-4"><p className="text-xs uppercase tracking-wide text-gray-500">{m.pathway} · Module {m.position} · {m.published?'Published':'Draft'}</p><h3 className="text-lg font-semibold">{m.title}</h3><p className="whitespace-pre-wrap break-words text-sm">{m.content}</p>
 {admin&&!m.published&&<div className="space-y-2"><div className="flex gap-2"><button className={button} disabled={busy} onClick={()=>{setEditing(m.id);setDraftTitle(m.title);setDraftContent(m.content);}}>Edit draft</button><button className={button} disabled={busy} onClick={()=>void act('/modules/'+m.id+'/publish','PATCH',{})}>Publish module</button></div>{editing===m.id&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();void act('/modules/'+m.id+'/draft','PATCH',{title:draftTitle,content:draftContent,revision:m.revision}).then(ok=>{if(ok)setEditing(null);});}}><label className="block text-sm">Title<input className={field} required minLength={2} maxLength={200} value={draftTitle} onChange={e=>setDraftTitle(e.target.value)}/></label><label className="block text-sm">Content<textarea className={field} required maxLength={20000} value={draftContent} onChange={e=>setDraftContent(e.target.value)}/></label><button className={button} disabled={busy}>Save draft revision</button></form>}</div>}
 {data?.submissions.filter(s=>s.module_id===m.id).map(s=><div key={s.id} className="space-y-2 rounded-lg bg-slate-50 p-3"><p className="text-sm font-medium">{staff?s.beneficiary_email:'Your submission'} · {s.status}</p><p className="whitespace-pre-wrap break-words text-sm">{s.response}</p>{s.feedback&&<p className="text-sm">Feedback: {s.feedback}</p>}{staff&&s.status==='submitted'&&<form onSubmit={e=>{e.preventDefault();void act('/submissions/'+s.id,'PATCH',{status:(e.nativeEvent as SubmitEvent).submitter?.getAttribute('value')||'returned',feedback:feedback[s.id]||''});}} className="space-y-2"><label className="block text-sm">Review feedback<textarea className={field} required maxLength={20000} value={feedback[s.id]||''} onChange={e=>setFeedback(x=>({...x,[s.id]:e.target.value}))}/></label><div className="flex flex-wrap gap-2"><button value="approved" disabled={busy} className={button}>Approve</button><button value="returned" disabled={busy} className="rounded-lg border px-4 py-2 text-sm">Return for revision</button></div></form>}</div>)}
 {role==='beneficiary'&&m.published&&!data?.submissions.some(s=>s.module_id===m.id&&s.status!=='returned')&&<form onSubmit={e=>{e.preventDefault();void act('/modules/'+m.id+'/submission','POST',{response:answers[m.id]||''});}} className="space-y-2"><label className="block text-sm">Assignment response<textarea className={field} required maxLength={20000} rows={4} value={answers[m.id]||''} onChange={e=>setAnswers(x=>({...x,[m.id]:e.target.value}))}/></label><button className={button} disabled={busy}>Submit assignment</button></form>}
 </article>)}
 </section>;
}
