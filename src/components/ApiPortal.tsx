import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {readLocale,saveLocale,translate,type Locale} from '../lib/locale';
import { LogOutIcon, RefreshCwIcon, LayoutDashboardIcon, TrendingUpIcon, BriefcaseBusinessIcon, Building2Icon, GlobeIcon, SettingsIcon, WalletIcon, UserRoundIcon, SearchIcon, ChevronDownIcon, MenuIcon, ArrowUpRightIcon, GraduationCapIcon } from 'lucide-react';
import { MfaSettings } from './MfaSettings';
import { PlatformAdminPanel } from './PlatformAdminPanel';
import { InviteMember, ApplyToProgramme } from './OrganisationActions';
import { StakeholderPage } from './StakeholderPage';
import { ImpactReport } from './ImpactReport';
import { EvidencePage } from './EvidencePage';
import { GrowthPassport } from './GrowthPassport';
import { DocumentsPage } from './DocumentsPage';
import { EnrolmentPages } from './EnrolmentPages';
import { Overview } from './Overview';
import { StaffForms } from './StaffForms';
import { NotificationsPanel } from './NotificationsPanel';
import { ProgrammeCentre } from './ProgrammeCentre';
import { ProvidersPanel } from './ProvidersPanel';
import { CourseDesignPanel } from './CourseDesignPanel';
import { CollaborationPanel } from './CollaborationPanel';
import { MentoringPanel } from './MentoringPanel';
import { RegionalPanel } from './RegionalPanel';
import { AdvancedPanel } from './AdvancedPanel';
import { AdvisoryPanel } from './AdvisoryPanel';
import { EnterprisePanel } from './EnterprisePanel';
import { CurriculumPanel } from './CurriculumPanel';
import { LearningPanel } from './LearningPanel';
import { GraduationPanel } from './GraduationPanel';
import { EcosystemPanel } from './EcosystemPanel';
import { DevelopmentPanel } from './DevelopmentPanel';
import { IncubationPanel } from './IncubationPanel';
import { OperationalPages } from './OperationalPages';
import {
  BillingPanel, InvestorPanel, OnboardingPanel, PassportsPanel,
  PrivacyPanel, SupportPanel
} from './EnterpriseModules';

type Member = { id: string; name: string; status: string; role: string };
type User = { id: string; email: string };
type Programme = { id: string; name: string; description: string; status: string; budget_cents: string };
type Task = { id: string; title: string; status: string; due_at: string | null; evidence_note:string; review_note:string };
type Application = { id: string; business_name: string; status: string };
type MemberItem = {id:string;email:string;role:string;active:boolean};
type View = 'investment' | 'institutional' | 'impact-report' | 'milestone-evidence' | 'growth-passport' | 'documents' | 'enrolments' | 'milestones' | 'overview' | 'programmes' | 'tasks' | 'applications' | 'members' | 'account' | 'sessions' | 'returns' | 'signoffs' | 'audit'
  | 'investor-hub' | 'passports' | 'billing' | 'support' | 'onboarding' | 'incubation' | 'development' | 'ecosystem' | 'graduation' | 'learning' | 'curriculum' | 'enterprise' | 'advisory' | 'advanced' | 'regional' | 'mentoring' | 'collaboration' | 'course-design' | 'providers' | 'programme-centre' | 'notifications';
const pages: View[] = ['investment','institutional','impact-report','milestone-evidence','growth-passport','documents','enrolments','milestones','overview','programmes','tasks','applications','members','account','sessions','returns','signoffs','audit','investor-hub','passports','billing','support','onboarding','incubation','development','ecosystem','graduation','learning','curriculum','enterprise','advisory','advanced','regional','mentoring','collaboration','course-design','providers','programme-centre','notifications'];
const moduleViews: View[] = ['investor-hub','passports','billing','support','onboarding','incubation','development','ecosystem','graduation','learning','curriculum','enterprise','advisory','advanced','regional','mentoring','collaboration','course-design','providers','programme-centre','notifications'];
const navGroups: Array<{ label: string; views: View[] }> = [
  { label: 'Workspace', views: ['overview', 'notifications', 'programme-centre', 'programmes', 'providers', 'mentoring', 'collaboration', 'incubation', 'course-design', 'curriculum', 'development', 'learning', 'graduation', 'tasks', 'applications', 'enrolments', 'milestones'] },
  { label: 'Evidence & growth', views: ['documents', 'milestone-evidence', 'growth-passport', 'passports', 'returns', 'sessions', 'signoffs'] },
  { label: 'Funding & outcomes', views: ['investment', 'investor-hub', 'institutional', 'impact-report'] },
  { label: 'Enterprise', views: ['enterprise','advisory'] },
  { label: 'Ecosystem', views: ['ecosystem','advanced','regional'] },
  { label: 'Operations', views: ['members', 'audit'] },
  { label: 'Commercial', views: ['billing', 'support', 'onboarding'] },
  { label: 'Account', views: ['account'] }
];
const viewLabels: Partial<Record<View, string>> = {
  incubation: 'Incubation & development', development: 'Business development studio', ecosystem: 'Ecosystem & market access', graduation: 'Graduation & alumni', learning: 'Workshops & assessments', curriculum: 'Curriculum resources', enterprise: 'Enterprise operations', advisory: 'Advisory & funding', advanced: 'Resources & innovation', regional: 'Regional intelligence', mentoring: 'Service provider & entrepreneur management', collaboration: 'Community & calendar', 'course-design': 'Course library & design', providers:'Service provider appointments','programme-centre':'Programme command centre',notifications:'Notifications',
  'investor-hub': 'Due-diligence hub', passports: 'Passport sharing', billing: 'Billing & branding',
  support: 'Support', onboarding: 'Onboarding', 'growth-passport': 'Growth Passport',
  'milestone-evidence': 'Milestone evidence', 'impact-report': 'Impact report'
};
const groupIcons:Record<string,typeof LayoutDashboardIcon>={'Workspace':LayoutDashboardIcon,'Evidence & growth':TrendingUpIcon,'Funding & outcomes':BriefcaseBusinessIcon,'Enterprise':Building2Icon,'Ecosystem':GlobeIcon,'Operations':SettingsIcon,'Commercial':WalletIcon,'Account':UserRoundIcon};
export const stakeholderLabel=(role:string)=>({owner:'Organisation owner',admin:'Organisation administrator',mentor:'Service provider',beneficiary:'Entrepreneur',viewer:'Organisation viewer',investor:'Legacy funding access',government:'Legacy institutional access'}[role]||role);
function pageFromUrl(): View | null {
  const p=window.location.pathname.replace(/\/+$/,'')||'/';
  if(p==='/'||p==='/app'||p==='/app/')return 'overview';
  if(!p.startsWith('/app/'))return null;
  const value=p.substring('/app/'.length);
  return pages.includes(value as View)?value as View:null;
}

const API = (import.meta.env.VITE_API_BASE_URL as string || '').replace(/\/$/,'');
async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(API + path, {
    credentials: 'include',
    ...options,
    // Only declare a JSON body when one is actually sent: Fastify rejects
    // empty bodies labelled application/json (e.g. body-less POST /auth/logout).
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers }
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(result.error || 'Request failed'),{status:response.status,mfaRequired:result.mfaRequired===true});
  return result as T;
}
function Warning({message}: {message:string}) {
  return <div role="alert" className="rounded-md bg-red-50 p-3 text-red-800 text-sm">{message}</div>;
}
export function ApiPortal() {
  const [locale,setLocale]=useState<Locale>(readLocale);
  useEffect(()=>{saveLocale(locale);return()=>{document.documentElement.lang='en';};},[locale]);
  const t=(label:string)=>translate(locale,label);
  const [user,setUser]=useState<User|null>(null);
  const [members,setMembers]=useState<Member[]>([]);
  const [tenant,setTenant]=useState<string>('');
  const [view,setView]=useState<View>(pageFromUrl()||'overview');
  const [routeMissing,setRouteMissing]=useState(!pageFromUrl());
  const [isPlatformAdmin,setIsPlatformAdmin]=useState(false);
  const [showPlatformAdmin,setShowPlatformAdmin]=useState(false);
  const navigate=(next:View)=>{
    setItems([]);setError('');setNotice('');setView(next);setRouteMissing(false);setShowPlatformAdmin(false);setNavOpen(false);setNavSearch('');
    window.history.pushState(null,'','/app/'+next);
  };
  const [items,setItems]=useState<Array<Programme | Task | Application | MemberItem>>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [mode,setMode]=useState<'login'|'register'|'forgot'|'reset'|'verify'|'invite'|'resend'>('login');
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [otp,setOtp]=useState('');
  const [mfaRequired,setMfaRequired]=useState(false);
  const [authLoading,setAuthLoading]=useState(true);
  const [navOpen,setNavOpen]=useState(false);
  const [navSearch,setNavSearch]=useState('');
  const [collapsed,setCollapsed]=useState<Record<string,boolean>>({});
  const [name,setName]=useState('');
  const [slug,setSlug]=useState('');
  const [institutionType,setInstitutionType]=useState('enterprise_development');
  const [token,setToken]=useState('');
  const [pendingInvite,setPendingInvite]=useState(false);
  const [programmeName,setProgrammeName]=useState('');
  const [description,setDescription]=useState('');
  const [budget,setBudget]=useState('0');
  const [refresh,setRefresh]=useState(0);
  const [branding,setBranding]=useState<{brand_name?:string;logo_url?:string;primary_color?:string;accent_color?:string}|null>(null);
  const memberships = members ?? [];
  const active=memberships.find(m=>m.id===tenant);
  const admin=active?.role==='owner'||active?.role==='admin';
  const staff=admin||active?.role==='mentor';
  const allowedViews:View[]= active?.role==='investor'?['investment','account']:active?.role==='government'?['institutional','account']:[...(staff||active?.role==='beneficiary'?['notifications' as View,'programme-centre' as View,'course-design' as View,'collaboration' as View,'mentoring' as View,'regional' as View,'curriculum' as View,'learning' as View,'graduation' as View,'development' as View,'incubation' as View,'enrolments' as View,'milestones' as View,'growth-passport' as View,'milestone-evidence' as View]:[]),'overview','programmes','tasks','sessions','returns','documents','account','support','onboarding',...(admin||active?.role==='beneficiary'?['investment' as View]:[]),...(admin?['institutional' as View]:[]),...(admin||active?.role==='beneficiary'?['applications' as View]:[]),...(staff?['providers' as View,'signoffs' as View]:[]),...(admin?['members' as View,'audit' as View,'impact-report' as View,'investor-hub' as View,'billing' as View]:[]),...(admin||active?.role==='beneficiary'?['passports' as View,'ecosystem' as View,'enterprise' as View,'advisory' as View,'advanced' as View]:[])];
  const forbidden=!!tenant&&!allowedViews.includes(view);
  const home:View=active?.role==='investor'?'investment':active?.role==='government'?'institutional':'overview';
  useEffect(()=>{if(tenant&&view==='overview'&&home!=='overview'){setView(home);window.history.replaceState(null,'','/app/'+home);}},[tenant,view,home]);
  // If the active role cannot see the current view — e.g. the tab was left on
  // another role's page across a sign-out/sign-in or organisation switch —
  // return to the role home instead of stranding the user on "Access denied".
  useEffect(()=>{
    if(active&&!routeMissing&&!showPlatformAdmin&&!allowedViews.includes(view))navigate(home);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[active,view,routeMissing,showPlatformAdmin]);
  const readUser=useCallback(async()=>{
    try {
      const result=await request<{user:User;memberships:Member[]}>('/auth/me');
      const nextMembers = Array.isArray(result.memberships) ? result.memberships : [];
      setUser(result.user);
      setMembers(nextMembers);
      const platform=await request<{isPlatformAdmin:boolean}>('/platform-admin/me').catch(()=>({isPlatformAdmin:false}));
      setIsPlatformAdmin(platform.isPlatformAdmin);
      setTenant(old=>nextMembers.some(m=>m.id===old&&m.status==='active')?old:(nextMembers.find(m=>m.status==='active')?.id||''));
    } catch { setUser(null);setMembers([]);setTenant('');setIsPlatformAdmin(false);} finally {setAuthLoading(false);}
  },[]);
  useEffect(()=>{
    if(!tenant){setBranding(null);return;}
    let cancelled=false;
    void request<{brand_name?:string;logo_url?:string;primary_color?:string;accent_color?:string}>(`/organisations/${tenant}/branding`)
      .then(result=>{if(!cancelled)setBranding(result);})
      .catch(()=>{if(!cancelled)setBranding(null);});
    return()=>{cancelled=true;};
  },[tenant]);
  useEffect(()=>{
    const pop=()=>{setShowPlatformAdmin(false);setNavOpen(false);setError('');setNotice('');const next=pageFromUrl();if(next){setView(next);setRouteMissing(false);}else setRouteMissing(true);};
    window.addEventListener('popstate',pop);
    return()=>window.removeEventListener('popstate',pop);
  },[]);
  useEffect(()=>{
    const params=new URLSearchParams(window.location.search);
    const action=params.get('action'), t=params.get('token');
    if(t){setToken(t);if(action==='verify')setMode('verify');if(action==='reset')setMode('reset');if(action==='invite'){setMode('invite');setPendingInvite(true);}}
    void readUser();
  },[readUser]);
  useEffect(()=>{
    setItems([]);
    if(!tenant||!user||forbidden||routeMissing){setBusy(false);return;}
    let cancelled=false;
    const run=async()=>{
      setBusy(true);setError('');
      try {
        if(view==='investment'||view==='institutional'||view==='impact-report'||view==='milestone-evidence'||view==='growth-passport'||view==='documents'||view==='enrolments'||view==='milestones'||view==='overview'||view==='account'||view==='sessions'||view==='returns'||view==='signoffs'||view==='audit'||moduleViews.includes(view)){setItems([]);return;}
        const endpoint=view==='members'?'users':view==='applications'&&active?.role==='beneficiary'?'my-applications':view;
        const result=await request<{data:typeof items}>(`/organisations/${tenant}/${endpoint}`);
        if(!cancelled)setItems(result.data);
      }catch(e){if(!cancelled){setItems([]);setError((e as Error).message);}}
      finally{if(!cancelled)setBusy(false);}
    };
    void run();
    return()=>{cancelled=true;};
  },[tenant,user,view,refresh,active?.role,forbidden,routeMissing]);
  useEffect(()=>{if(!user)return;const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void request('/auth/refresh',{method:'POST'}).catch(()=>void readUser());},30*60*1000);return()=>window.clearInterval(timer);},[user,readUser]);
  const submitAuth=async(e:FormEvent)=>{
    e.preventDefault();setBusy(true);setError('');setNotice('');
    try {
      if(mode==='invite'){
        await request('/auth/register-invited',{method:'POST',body:JSON.stringify({email,password,invitationToken:token})});
        setNotice('Invitation accepted. Sign in to continue.');setPassword('');setMode('login');
        window.history.replaceState(null,'',window.location.pathname);
      }else if(mode==='login'){
        await request('/auth/login',{method:'POST',body:JSON.stringify({email,password,...(otp.trim()?{otp:otp.trim()}:{})})});
        await readUser();setPassword('');setOtp('');setMfaRequired(false);
      }else if(mode==='register'){
        await request('/auth/register-organisation',{method:'POST',body:JSON.stringify({email,password,organisationName:name,slug,institutionType})});
        setNotice('Registration submitted. Check your email and await organisation approval.');setMode('login');setPassword('');
      }else if(mode==='resend'){
        await request('/auth/resend-verification',{method:'POST',body:JSON.stringify({email})});
        setNotice('If verification is pending, a new link will be emailed.');setMode('login');
      }else if(mode==='forgot'){
        await request('/auth/forgot-password',{method:'POST',body:JSON.stringify({email})});
        setNotice('If the account exists, a reset link will be sent.');setMode('login');
      }else{
        await request('/auth/consume-token',{method:'POST',body:JSON.stringify({token,purpose:mode==='verify'?'verify':'reset',...(mode==='reset'?{newPassword:password}:{})})});
        setNotice(mode==='verify'?'Email verified. Sign in when your organisation is active.':'Password updated. Please sign in.');
        setPassword('');setToken('');setMode('login');
        window.history.replaceState(null,'',window.location.pathname);
      }
    }catch(e){if(mode==='login'&&(e as {mfaRequired?:boolean}).mfaRequired)setMfaRequired(true);setError((e as Error).message);}
    finally{setBusy(false);}
  };
  const logout=async()=>{
    try{await request('/auth/logout',{method:'POST'});}catch{/* session already gone */}finally{setUser(null);setMembers([]);setTenant('');setItems([]);setShowPlatformAdmin(false);}
  };
  const createProgramme=async(e:FormEvent)=>{
    e.preventDefault();setBusy(true);setError('');
    try{
      await request(`/organisations/${tenant}/programmes`,{method:'POST',body:JSON.stringify({name:programmeName,description,budgetCents:Math.round(Number(budget)*100)})});
      setProgrammeName('');setDescription('');setBudget('0');setRefresh(x=>x+1);setNotice('Programme created in draft status.');
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  };
  const updateProgramme=async(id:string,status:'published'|'archived')=>{
    try{
      await request(`/organisations/${tenant}/programmes/${id}`,{method:'PATCH',body:JSON.stringify({status})});
      setRefresh(x=>x+1);
    }catch(e){setError((e as Error).message);}
  };
  const updateTaskStatus=async(id:string,status:'submitted'|'returned'|'completed')=>{
    setError('');
    try{
      const note=window.prompt(status==='submitted'?'Submission evidence or notes':'Review feedback');
      if(note===null)return;
      if(!note.trim()&&status!=='completed'){setError('Evidence or return reason is required');return;}
      await request(`/organisations/${tenant}/tasks/${id}`,{method:'PATCH',body:JSON.stringify({status,note})});
      setRefresh(x=>x+1);
    }catch(e){setError((e as Error).message);}
  };
  const updateApplication=async(id:string,status:'approved'|'rejected'|'review'|'enrolled')=>{
    setError('');
    try{
      await request(`/organisations/${tenant}/applications/${id}`,{method:'PATCH',body:JSON.stringify({status})});
      setRefresh(x=>x+1);
    }catch(e){setError((e as Error).message);}
  };
  const updateMember=async(id:string,patch:{role?:string;active?:boolean})=>{
    setError('');
    try{
      await request(`/organisations/${tenant}/users/${id}`,{method:'PATCH',body:JSON.stringify(patch)});
      setRefresh(x=>x+1);
    }catch(e){setError((e as Error).message);}
  };
  const exportAccount=async()=>{
    try{
      const data=await request<object>('/auth/export');
      const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
      const url=URL.createObjectURL(blob);
      const a=document.createElement('a');a.href=url;a.download='sme-account-export.json';a.click();URL.revokeObjectURL(url);
    }catch(e){setError((e as Error).message);}
  };
  if(authLoading)return <main className="min-h-screen grid place-items-center bg-slate-50"><p role="status">Loading secure workspace…</p></main>;
  if(!user){
    return <main className="edp-auth min-h-screen grid lg:grid-cols-2">
      <section className="edp-auth-story hidden lg:flex flex-col justify-between p-12 xl:p-16 text-white"><a href="/" className="flex gap-3 items-center text-xl font-bold"><GraduationCapIcon/> EDP Connect</a><div className="max-w-lg"><p className="edp-eyebrow">THE ENTERPRISE DEVELOPMENT WORKSPACE</p><h2 className="text-5xl font-semibold leading-tight mt-5">Build capability. Unlock potential.</h2><p className="mt-5 text-lg text-teal-50/80">One connected space for organisations, mentors and entrepreneurs to turn learning into measurable business progress.</p><div className="mt-8 space-y-4">{['Design and deliver incubation programmes','Guide entrepreneurs with practical development plans','Track progress and prepare for investment'].map(t=><p key={t} className="flex gap-3 items-center text-sm"><ArrowUpRightIcon size={18}/>{t}</p>)}</div></div><p className="text-xs text-teal-50/70">Digital incubation · Enterprise development · Market access</p></section><div className="flex items-center justify-center p-5 sm:p-10">
      <div className="edp-auth-card w-full max-w-md bg-white p-6 sm:p-9 rounded-2xl space-y-5">
        <a href="/" className="text-sm text-blue-700 underline">Back to website</a>
        <h1 className="text-2xl font-semibold">EDP Connect</h1>
        <p className="text-sm text-gray-600">Secure account portal · {mode==='login'?'Sign in':mode==='register'?'Register your organisation':mode==='forgot'?'Recover account':mode==='resend'?'Resend verification':mode==='verify'?'Verify email':mode==='invite'?'Accept invitation':'Reset password'}</p>
        {error&&<Warning message={error}/>}
        {notice&&<p role="status" className="p-3 rounded-md bg-green-50 text-green-800 text-sm">{notice}</p>}
        <form onSubmit={submitAuth} className="space-y-3">
          {['login','register','forgot','resend','invite'].includes(mode)&&<label className="block text-sm">Email address
            <input className="mt-1 w-full rounded-md border p-2" type="email" required value={email} onChange={e=>{setEmail(e.target.value);setOtp('');setMfaRequired(false);}} autoComplete="email"/>
          </label>}
          {mode==='register'&&<><label className="block text-sm">Institution type<select className="mt-1 w-full rounded border p-2" value={institutionType} onChange={e=>setInstitutionType(e.target.value)}>{['government','municipality','venture_capital','funder','corporate','enterprise_development','incubator','university','ngo','other'].map(v=><option key={v} value={v}>{v.replace(/_/g,' ')}</option>)}</select></label><label className="block text-sm">Organisation name
            <input className="mt-1 w-full rounded-md border p-2" required value={name} onChange={e=>setName(e.target.value)} minLength={2}/>
          </label><label className="block text-sm">Organisation slug
            <input className="mt-1 w-full rounded-md border p-2" required pattern="[a-z0-9-]{3,80}" value={slug} onChange={e=>setSlug(e.target.value)}/>
          </label></>}
          {['login','register','reset','invite'].includes(mode)&&<label className="block text-sm">{mode==='reset'?'New password':'Password'}
            <input className="mt-1 w-full rounded-md border p-2" type="password" required minLength={mode==='login'?1:12} value={password} onChange={e=>setPassword(e.target.value)} autoComplete={mode==='login'?'current-password':'new-password'}/>
          </label>}
          {mode==='login'&&mfaRequired&&<label className="block text-sm">Authenticator or recovery code<input className="mt-1 w-full rounded-md border p-2" required value={otp} onChange={e=>setOtp(e.target.value)} autoComplete="one-time-code" maxLength={80}/></label>}
          {['reset','verify','invite'].includes(mode)&&<label className="block text-sm">Verification token
            <input className="mt-1 w-full rounded-md border p-2" required value={token} onChange={e=>setToken(e.target.value)}/>
          </label>}
          <button disabled={busy} className="w-full rounded-md bg-gray-900 text-white p-2 disabled:opacity-50">{busy?'Processing…':mode==='login'?'Sign in':mode==='register'?'Register':mode==='forgot'?'Send reset link':mode==='resend'?'Resend link':mode==='verify'?'Verify':mode==='invite'?'Create invited account':'Update password'}</button>
        </form>
        <div className="flex flex-wrap gap-3 text-sm text-blue-700">
          <button onClick={()=>{setMode('login');setError('');setOtp('');setMfaRequired(false);}}>Sign in</button>
          <button onClick={()=>{setMode('register');setError('');}}>Register</button>
          <button onClick={()=>{setMode('forgot');setError('');}}>Forgot password?</button>
          <button onClick={()=>{setMode('resend');setError('');}}>Resend verification</button>
        </div>
        <p className="text-xs text-gray-500"><a className="underline" href="/security">Security & privacy</a> · <a className="underline" href="/investor-demo">Investor preview</a></p>
        <p className="text-xs text-gray-500">New organisations require approval. This portal is a foundation and not yet production certified.</p>
      </div></div>
    </main>;
  }
  const brandName=branding?.brand_name||active?.name||'EDP Connect';
  const primary=/^#[0-9a-fA-F]{6}$/.test(branding?.primary_color||'')?(branding?.primary_color as string):'#0f766e';
  return <div className="edp-shell min-h-screen md:flex">
    <aside className="edp-sidebar bg-white border-b md:border-b-0 md:border-r md:w-72 md:shrink-0 p-4 space-y-4 md:sticky md:top-0 md:h-screen md:overflow-y-auto">
      <label className="block text-xs">Interface language / Taal / Ulimi<select className="w-full rounded border p-2 text-sm" value={locale} onChange={e=>setLocale(e.target.value as Locale)}><option value="en">English</option><option value="af">Afrikaans</option><option value="zu">isiZulu</option></select></label>
      {locale!=='en'&&<p className="text-xs text-gray-500">Navigation translation preview. Content and forms remain in English.</p>}
      <div className="flex items-center gap-3">
        {branding?.logo_url?<img src={branding.logo_url} alt="" className="h-10 w-10 rounded-lg object-contain"/>:<span className="edp-brand-mark"><GraduationCapIcon size={22}/></span>}
        <div className="min-w-0"><h1 className="font-semibold text-lg leading-tight truncate">{brandName}</h1><p className="text-xs text-gray-600 break-all">{user.email}</p></div>
      </div>
      <label className="block text-sm font-medium">Organisation
        <select value={tenant} onChange={e=>{setItems([]);setTenant(e.target.value);const role=memberships.find(m=>m.id===e.target.value)?.role;navigate(role==='investor'?'investment':role==='government'?'institutional':'overview');}} className="mt-2 w-full rounded-md border p-2">
          {memberships.filter(m=>m.status==='active').map(m=><option key={m.id} value={m.id}>{m.name} ({stakeholderLabel(m.role)})</option>)}
          {!memberships.some(m=>m.status==='active')&&<option value="">No active organisation</option>}
        </select>
      </label>
      {!tenant&&<p className="text-sm text-amber-800">No active organisation. Contact the platform administrator. <button className="underline" onClick={()=>navigate('account')}>Account settings</button></p>}
      <button type="button" className="md:hidden w-full rounded-xl border p-3 text-left flex items-center gap-2" aria-expanded={navOpen} aria-controls="workspace-navigation" onClick={()=>setNavOpen(v=>!v)}><MenuIcon size={18}/>{navOpen?'Close workspace menu':'Open workspace menu'} · {t(viewLabels[view]||view)}</button>
      {(tenant||view==='account')&&<nav id="workspace-navigation" aria-label="Portal pages" className={`${navOpen?'flex':'hidden'} md:flex flex-col gap-4 pb-1`}>
        <label className="block text-xs"><span className="flex items-center gap-2"><SearchIcon size={14}/> Find a page</span><input className="mt-1 w-full rounded border p-2 text-sm" value={navSearch} onChange={e=>setNavSearch(e.target.value)} placeholder="Search workspace…"/></label>
        {(active?.role==='mentor'?([{label:'My work',views:['overview','notifications','programme-centre','providers','enrolments','mentoring','tasks','milestones']},{label:'Learning & mentoring',views:['incubation','course-design','curriculum','learning','development','graduation','sessions','collaboration']},{label:'Evidence & reporting',views:['documents','milestone-evidence','growth-passport','returns','signoffs','regional','programmes']},{label:'Account',views:['support','onboarding','account']}] as typeof navGroups):active?.role==='beneficiary'?([{label:'My journey',views:['overview','notifications','programme-centre','enrolments','mentoring','tasks','milestones','applications','programmes']},{label:'Learning & support',views:['incubation','course-design','curriculum','learning','graduation','sessions','collaboration']},{label:'My business',views:['development','enterprise','advisory','documents','milestone-evidence','growth-passport','passports','returns','investment','ecosystem','advanced','regional']},{label:'Account',views:['support','onboarding','account']}] as typeof navGroups):navGroups).map(group=>{
          const views=(tenant?group.views.filter(v=>allowedViews.includes(v)):group.views.filter(v=>v==='account')).filter(v=>(viewLabels[v]||v).toLowerCase().includes(navSearch.toLowerCase())||t(viewLabels[v]||v).toLowerCase().includes(navSearch.toLowerCase()));
          if(!views.length)return null;
          const Icon=groupIcons[group.label]||LayoutDashboardIcon;
          const expanded=!!navSearch||!collapsed[group.label]||views.includes(view);
          return <div key={group.label} className="min-w-0">
            <button type="button" aria-expanded={expanded} className="edp-nav-group" onClick={()=>setCollapsed(c=>({...c,[group.label]:expanded}))}><Icon size={16}/><span className="flex-1 text-left">{t(group.label)}</span><ChevronDownIcon size={14} className={expanded?'':'-rotate-90'}/></button>
            {expanded&&<div className="flex flex-col gap-1">
              {views.map(item=><button key={item} aria-current={view===item&&!showPlatformAdmin?'page':undefined} onClick={()=>navigate(item)}
                className={`edp-nav-item rounded-lg px-3 py-2 text-sm text-left break-words capitalize ${view===item&&!showPlatformAdmin?'text-white':'text-gray-700 hover:bg-gray-100'}`}
                style={view===item&&!showPlatformAdmin?{backgroundColor:primary}:undefined}>{t(viewLabels[item]||item)}</button>)}
            </div>}
          </div>;
        })}
        {navSearch&&!allowedViews.some(v=>(viewLabels[v]||v).toLowerCase().includes(navSearch.toLowerCase())||t(viewLabels[v]||v).toLowerCase().includes(navSearch.toLowerCase()))&&<p className="text-sm text-slate-500">No matching pages.</p>}
      </nav>}
      {isPlatformAdmin&&<button type="button" onClick={()=>setShowPlatformAdmin(v=>!v)} className="rounded border bg-white px-4 py-2 w-full text-left text-sm">{showPlatformAdmin?'Back to organisation':'Platform administration'}</button>}
      <div className="flex items-center gap-2">
        <button onClick={()=>{setRefresh(x=>x+1);void readUser();}} className="rounded border p-2" aria-label="Refresh records"><RefreshCwIcon size={18}/></button>
        <button onClick={()=>void logout()} className="rounded border p-2 flex gap-2 items-center text-sm"><LogOutIcon size={18}/>{t('Sign out')}</button>
      </div>
    </aside>
    <main className="edp-main flex-1 min-w-0 w-full max-w-[1600px] mx-auto p-4 md:p-7 xl:p-10 space-y-5">
      <header className="flex flex-wrap gap-3 items-center justify-between"><div><p className="edp-eyebrow text-slate-500">{active?.name||'Your workspace'} / Workspace</p><p className="text-lg font-semibold text-slate-800 capitalize">{showPlatformAdmin?'Platform administration':t(viewLabels[view]||view)}</p></div>{active&&<span className="edp-role-chip">{stakeholderLabel(active.role)}</span>}</header>
      {error&&<Warning message={error}/>}
      {notice&&<p role="status" className="rounded bg-green-50 p-3 text-green-800">{notice}</p>}
      {token&&pendingInvite&&<section className="border rounded p-4 bg-white"><p>Accept the organisation invitation for {user.email}.</p><button className="border rounded p-2" onClick={async()=>{try{await request('/invitations/accept',{method:'POST',body:JSON.stringify({token})});setToken('');setPendingInvite(false);setMode('login');window.history.replaceState(null,'',window.location.pathname);await readUser();setNotice('Invitation accepted.');}catch(e){setError((e as Error).message);}}}>Accept invitation</button></section>}
      {showPlatformAdmin&&isPlatformAdmin&&<PlatformAdminPanel/>}
      {routeMissing&&!showPlatformAdmin&&<section role="alert" className="rounded border bg-white p-6"><h2 className="font-semibold text-xl">404 — Page not found</h2><p className="my-3">The requested page does not exist.</p><button className="rounded border px-3 py-2" onClick={()=>navigate(home)}>Go to workspace</button></section>}
      {forbidden&&!showPlatformAdmin&&!routeMissing&&<section role="alert" className="bg-white border rounded p-5">Access denied. <button onClick={()=>navigate(home)}>Back to workspace</button></section>}
      {(tenant||view==='account')&&!showPlatformAdmin&&!routeMissing&&!forbidden&&<>
      <section className="edp-workspace bg-white border rounded-2xl p-4 md:p-6 space-y-4 min-w-0" key={`${tenant}:${view}:${view==='account'?0:refresh}`}>
        {moduleViews.includes(view)?<>
        {view==='notifications'&&<NotificationsPanel key={tenant} tenant={tenant} onNavigate={navigate}/>}
        {view==='programme-centre'&&<ProgrammeCentre key={tenant+':'+active?.role} tenant={tenant} role={active?.role||'viewer'} onNavigate={navigate}/>}
        {view==='providers'&&<ProvidersPanel key={tenant+':'+active?.role} tenant={tenant} role={active?.role||'viewer'}/>}
        {view==='course-design'&&<CourseDesignPanel key={tenant+':'+active?.role} tenant={tenant} role={active?.role||'viewer'}/>}
        {view==='collaboration'&&<CollaborationPanel key={tenant+':'+active?.role} tenant={tenant} role={active?.role||'viewer'}/>}
        {view==='mentoring'&&<MentoringPanel key={tenant+':'+active?.role} tenant={tenant} role={active?.role||'viewer'}/>}
        {view==='regional'&&<RegionalPanel key={tenant+':'+active?.role} tenant={tenant} role={active?.role||'viewer'}/>}
        {view==='advanced'&&<AdvancedPanel key={tenant+':'+active?.role} tenant={tenant} role={active?.role||'viewer'}/>}
        {view==='advisory'&&<AdvisoryPanel key={tenant+':'+active?.role} tenant={tenant} role={active?.role||'viewer'}/>}
        {view==='enterprise'&&<EnterprisePanel key={tenant+':'+active?.role} tenant={tenant} role={active?.role||'viewer'}/>}
        {view==='curriculum'&&<CurriculumPanel key={tenant+':'+active?.role} tenant={tenant} role={active?.role||'viewer'}/>}
        {view==='learning'&&<LearningPanel key={tenant+':'+active?.role} tenant={tenant} role={active?.role||'viewer'}/>}
        {view==='graduation'&&<GraduationPanel key={tenant+':'+active?.role} tenant={tenant} role={active?.role||'viewer'}/>}
        {view==='ecosystem'&&<EcosystemPanel key={tenant+':'+active?.role} tenant={tenant} role={active?.role||'viewer'}/>}
        {view==='development'&&<DevelopmentPanel key={tenant+':'+active?.role} tenant={tenant} role={active?.role||'viewer'}/>}
        {view==='incubation'&&<IncubationPanel key={tenant+':'+active?.role} tenant={tenant} role={active?.role||'viewer'}/>}
        {view==='investor-hub'&&<InvestorPanel key={`${tenant}:${refresh}`} tenant={tenant} role={active?.role||'viewer'}/>}
        {view==='passports'&&<PassportsPanel key={`${tenant}:${refresh}`} tenant={tenant} role={active?.role||'viewer'}/>}
        {view==='billing'&&<BillingPanel key={`${tenant}:${refresh}`} tenant={tenant}/>}
        {view==='support'&&<SupportPanel key={`${tenant}:${refresh}`} tenant={tenant}/>}
        {view==='onboarding'&&<OnboardingPanel key={`${tenant}:${refresh}`} tenant={tenant}/>}
        </>:view==='investment'||view==='institutional'?<StakeholderPage key={tenant+view} tenant={tenant} role={active?.role||''} view={view}/>:view==='impact-report'?<ImpactReport key={tenant} tenant={tenant}/>:view==='milestone-evidence'?<EvidencePage key={tenant} tenant={tenant} role={active?.role||''}/>:view==='growth-passport'?<GrowthPassport key={tenant} tenant={tenant} role={active?.role||''}/>:view==='documents'?<DocumentsPage key={tenant} tenant={tenant} role={active?.role||''}/>:view==='enrolments'||view==='milestones'?<EnrolmentPages key={`${tenant}:${view}:${refresh}`} tenant={tenant} role={active?.role||''} view={view}/>:view==='overview'?<Overview key={`${tenant}:${refresh}`} tenant={tenant} onNavigate={navigate}/>:view==='sessions'||view==='returns'||view==='signoffs'||view==='audit'
          ? <OperationalPages key={`${tenant}:${view}:${refresh}`} tenant={tenant} role={active?.role||'viewer'} view={view} currentUserId={user.id}/>
          : <>
        <h2 className="text-xl font-semibold capitalize">{view}</h2>
        {view==='programmes'&&admin&&<form onSubmit={createProgramme} className="flex flex-wrap gap-2">
          <input aria-label="New programme name" value={programmeName} onChange={e=>setProgrammeName(e.target.value)} minLength={2} required placeholder="New programme name" className="border rounded p-2 flex-1 min-w-44"/>
          <input aria-label="Programme description" value={description} onChange={e=>setDescription(e.target.value)} placeholder="Description" className="border rounded p-2 w-full"/><label className="text-sm">Budget (ZAR)<input type="number" min="0" max="10000000000" step="0.01" required value={budget} onChange={e=>setBudget(e.target.value)} className="border rounded p-2 block"/></label><button disabled={busy} className="rounded bg-gray-900 text-white px-4">Create draft</button>
        </form>}
        {view==='programmes'&&staff&&<div className="flex flex-wrap gap-2">{(['enrolments','mentoring','incubation','course-design','learning'] as View[]).map(v=><button type="button" key={v} onClick={()=>navigate(v)} className="rounded border px-3 py-2 text-sm">{t(viewLabels[v]||v)}</button>)}</div>}
        {view==='tasks'&&staff&&<StaffForms key={tenant} tenant={tenant} kind="task" onSuccess={()=>setRefresh(x=>x+1)}/>}
        {view==='applications'&&active?.role==='beneficiary'&&<ApplyToProgramme tenant={tenant} onSuccess={()=>setRefresh(x=>x+1)}/>}
        {view==='members'&&admin&&<InviteMember tenant={tenant} onSuccess={()=>setRefresh(x=>x+1)}/>} 
        {view==='account'?<div className="space-y-3">
          <p className="text-sm">Account: {user.email}</p>
          <button className="rounded border px-3 py-2" onClick={()=>void exportAccount()}>Export account summary</button>
          <button className="rounded border px-3 py-2 text-red-700" onClick={async()=>{if(!window.confirm('Disable your account and request deletion?'))return;try{await request('/auth/request-deletion',{method:'POST'});setUser(null);setMembers([]);setTenant('');setNotice('Account disabled pending retention review.');}catch(e){setError((e as Error).message);}}}>Request account deletion</button>
          <MfaSettings/>
          <PrivacyPanel/>
        </div>:busy?<p role="status">Loading…</p>:items.length===0?<p className="text-gray-500">No records available.</p>:
          <ul className="divide-y">
            {items.map(item=><li key={item.id} className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="min-w-0 flex-1"><p className="font-medium break-words">{'name' in item?item.name:'title' in item?item.title:'business_name' in item?item.business_name:'email' in item?item.email:'Record'}</p>
                <p className="text-xs text-gray-500">{'status' in item?item.status:'role' in item?stakeholderLabel(item.role):''}</p>{'evidence_note' in item&&<div className="text-sm break-words">{item.evidence_note&&<p>Evidence: {item.evidence_note}</p>}{item.review_note&&<p>Review: {item.review_note}</p>}</div>}{'description' in item&&<><p className="text-sm break-words">{item.description}</p>{admin&&<p className="text-sm">Budget: {new Intl.NumberFormat('en-ZA',{style:'currency',currency:'ZAR'}).format(Number(item.budget_cents)/100)}</p>}</>}
              </div>
              {view==='members'&&active?.role==='owner'&&'email' in item&&item.role!=='owner'&&<div className="flex gap-2 flex-wrap">
                <label className="text-xs">Role<select aria-label={`Role for ${item.email}`} value={item.role} onChange={e=>void updateMember(item.id,{role:e.target.value})} className="block border rounded p-2">
                {(['admin','mentor','beneficiary','viewer'].includes(item.role)?['admin','mentor','beneficiary','viewer']:[item.role,'admin','mentor','beneficiary','viewer']).map(r=><option key={r} value={r}>{stakeholderLabel(r)}</option>)}
                </select></label>
                <button type="button" className="rounded border px-3 py-2 text-sm" onClick={()=>void updateMember(item.id,{active:!item.active})}>{item.active?'Deactivate':'Reactivate'}</button>
              </div>}
              {view==='tasks'&&'status' in item&&<div className="flex flex-wrap gap-2">
                {active?.role==='beneficiary'&&['assigned','returned'].includes(item.status)&&<button type="button" className="rounded border px-3 py-2 text-sm" onClick={()=>void updateTaskStatus(item.id,'submitted')}>Submit task</button>}
                {staff&&item.status==='submitted'&&<><button type="button" className="rounded border px-3 py-2 text-sm" onClick={()=>void updateTaskStatus(item.id,'completed')}>Approve task</button>
                <button type="button" className="rounded border px-3 py-2 text-sm" onClick={()=>void updateTaskStatus(item.id,'returned')}>Return task</button></>}
              </div>}
              {view==='applications'&&admin&&'status' in item&&['submitted','review'].includes(item.status)&&<div className="flex gap-2">{item.status==='submitted'&&<button className="rounded border px-3 py-2" onClick={()=>void updateApplication(item.id,'review')}>Review</button>}
                <button type="button" className="rounded border px-3 py-2 text-sm" onClick={()=>void updateApplication(item.id,'approved')}>Approve</button>
                <button type="button" className="rounded border px-3 py-2 text-sm" onClick={()=>void updateApplication(item.id,'rejected')}>Reject</button>
              </div>}
              {view==='applications'&&admin&&'status' in item&&item.status==='approved'&&<button className="rounded border px-3 py-2" onClick={()=>void updateApplication(item.id,'enrolled')}>Enrol</button>}
              {view==='programmes'&&admin&&'budget_cents' in item&&<button className="border rounded px-3 py-2" onClick={async()=>{const amount=window.prompt('New budget (ZAR)',String(Number(item.budget_cents)/100));if(amount===null)return;const reason=window.prompt('Reason for budget amendment');if(!reason)return;const budgetCents=Math.round(Number(amount)*100);if(!Number.isSafeInteger(budgetCents)||budgetCents<0){setError('Invalid budget');return;}try{await request(`/organisations/${tenant}/programmes/${item.id}`,{method:'PATCH',body:JSON.stringify({budgetCents,budgetReason:reason})});setRefresh(x=>x+1);}catch(e){setError((e as Error).message);}}}>Amend budget</button>}
              {view==='programmes'&&admin&&'budget_cents' in item&&<button className="rounded border px-3 py-2" onClick={async()=>{const name=window.prompt('Programme name',item.name);if(!name)return;const description=window.prompt('Description',item.description);if(description===null)return;try{await request(`/organisations/${tenant}/programmes/${item.id}`,{method:'PATCH',body:JSON.stringify({name,description})});setRefresh(x=>x+1);}catch(e){setError((e as Error).message);}}}>Edit</button>}
              {view==='programmes'&&admin&&'status' in item&&item.status==='draft'&&<button className="border rounded px-3 py-2 text-sm" onClick={()=>void updateProgramme(item.id,'published')}>Publish</button>}
              {view==='programmes'&&admin&&'status' in item&&item.status==='published'&&<button className="border rounded px-3 py-2 text-sm" onClick={()=>void updateProgramme(item.id,'archived')}>Archive</button>}
            </li>)}
          </ul>}
        </>}
      </section></>}
    </main>
  </div>;
}
