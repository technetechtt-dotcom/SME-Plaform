import { useEffect, useState } from 'react';
import { ArrowUpRight, GraduationCap, Building2, Users, TrendingUp, BookOpen, ShieldCheck } from 'lucide-react';
import { API, money } from '../lib/api';

const shell = 'edp-public min-h-screen bg-white text-gray-900';
const wrap = 'mx-auto max-w-6xl px-4 py-10';

function PublicHeader() {
  return <header className="border-b">
    <div className="mx-auto max-w-6xl px-4 py-4 flex flex-wrap items-center justify-between gap-3">
      <a href="/" className="font-bold text-xl flex gap-2 items-center"><span className="edp-brand-mark"><GraduationCap size={22}/></span> EDP Connect</a>
      <nav className="flex flex-wrap gap-4 text-sm items-center" aria-label="Public">
        <a className="hover:underline" href="/features">Features</a>
        <a className="hover:underline" href="/pricing">Pricing</a>
        <a className="hover:underline" href="/security">Security & privacy</a>
        <a className="hover:underline" href="/verify-certificate">Verify certificate</a>
        <a className="hover:underline" href="/investor-demo">Investor demo</a>
        <a className="rounded-md bg-gray-900 text-white px-4 py-2" href="/app/overview">Sign in</a>
      </nav>
    </div>
  </header>;
}

function PublicFooter() {
  return <footer className="border-t mt-16">
    <div className="mx-auto max-w-6xl px-4 py-8 text-sm text-gray-500 flex flex-wrap justify-between gap-3">
      <p>EDP Connect — enterprise development, growth evidence and investor readiness for South African SMEs.</p>
      <p><a className="underline" href="/security">Security & POPIA</a> · <a className="underline" href="/pricing">Pricing</a></p>
    </div>
  </footer>;
}

export function MarketingHome() {
  return <div className={shell} data-testid="marketing-home">
    <PublicHeader />
    <main className={wrap}>
      <section className="edp-landing-hero grid gap-8 lg:grid-cols-[1.15fr_0.85fr] items-center p-6 sm:p-10 lg:p-14">
        <div><p className="edp-eyebrow text-teal-200">Digital incubation · Enterprise development</p><h1 className="text-4xl sm:text-5xl lg:text-6xl font-semibold leading-[1.08] tracking-tight mt-4">Build stronger businesses. <span className="text-teal-200">Demonstrate measurable progress.</span></h1><p className="mt-5 text-base sm:text-lg text-slate-200 max-w-xl">Connect organisations, mentors and entrepreneurs in one workspace for learning, business development and investment preparation.</p><div className="mt-7 flex flex-wrap gap-3"><a className="edp-hero-action" href="/app/overview">Start your workspace <ArrowUpRight size={17}/></a><a className="rounded-xl border border-white/40 px-5 py-3 text-white font-medium" href="/investor-demo">View the investor demo</a></div></div>
        <div className="edp-product-preview"><p className="edp-eyebrow text-teal-700">HOW IT WORKS</p><h2 className="text-xl font-semibold mt-2">From learning to growth</h2><div className="space-y-3 mt-5">{[{Icon:Building2,title:'Organisations',desc:'Create programmes and monitor outcomes'},{Icon:Users,title:'Mentors',desc:'Assign courses and development plans'},{Icon:BookOpen,title:'Entrepreneurs',desc:'Learn, build and submit evidence'},{Icon:TrendingUp,title:'Investors',desc:'Review scoped growth evidence'}].map(({Icon,title,desc},i)=><div key={title} className="flex items-center gap-3 rounded-xl bg-slate-50 p-3"><span className="edp-tile-icon"><Icon size={21}/></span><div className="flex-1"><p className="font-semibold text-sm">{title}</p><p className="text-xs text-slate-600">{desc}</p></div><span className="text-xs text-slate-500">0{i+1}</span></div>)}</div><p className="mt-4 text-xs text-slate-500">Illustrative product workflow, not customer or performance data.</p></div>
      </section>
      <section className="py-12"><p className="edp-eyebrow text-teal-700">ONE CONNECTED PLATFORM</p><h2 className="text-3xl font-semibold tracking-tight mt-2">Support the entire enterprise journey.</h2><div className="grid md:grid-cols-3 gap-4 mt-6">{[{Icon:GraduationCap,title:'Digital incubation',body:'Reusable courses, curriculum design, assessments and completion records.'},{Icon:TrendingUp,title:'Enterprise development',body:'Business workbooks, individual development plans and supplier support.'},{Icon:ShieldCheck,title:'Investment preparation',body:'Scoped due-diligence workspaces, Growth Passports and institutional reports.'}].map(({Icon,title,body})=><article key={title} className="edp-metric"><span className="edp-tile-icon"><Icon size={24}/></span><h3 className="font-semibold text-lg mt-4">{title}</h3><p className="text-sm text-slate-600 mt-2 leading-relaxed">{body}</p><a href="/features" className="inline-flex items-center gap-1 text-sm font-medium text-teal-800 mt-4">Explore features <ArrowUpRight size={15}/></a></article>)}</div></section>
      <section className="rounded-2xl bg-teal-50 p-6 sm:p-9 flex flex-wrap gap-5 items-center justify-between"><div><h2 className="text-2xl font-semibold">See the connected development journey.</h2><p className="mt-2 text-sm text-slate-600">Explore the clearly labelled investor preview or sign in to your organisation.</p></div><a href="/investor-demo" className="rounded-xl bg-teal-800 text-white px-5 py-3 font-medium">Explore investor preview</a></section>
    </main>
    <PublicFooter />
  </div>;
}

export function FeaturesPage() {
  const groups: Array<[string, string[]]> = [
    ['For programme operators', ['Multi-tenant workspaces with owner/admin/mentor/beneficiary/investor roles', 'Programme budgets, applications, enrolment and task management', 'Mentoring sessions, monthly returns and evidence sign-offs', 'Onboarding checklist and in-platform support']],
    ['For investors & funders', ['Secure due-diligence workspaces with per-investor access grants', 'Checklists that can only approve clean, scanned documents', 'Institutional analytics with PDF and Excel reporting', 'Granular Growth Passport sharing with expiry, revocation and view tracking']],
    ['For platform owners', ['Subscription plans, invoicing and billing webhooks', 'Commercial performance: MRR, collections, outstanding invoices', 'Organisation branding per tenant', 'Privacy request administration with documented manual fulfilment']]
  ];
  return <div className={shell} data-testid="features-page">
    <PublicHeader />
    <main className={wrap}>
      <h1 className="text-3xl font-bold">Features</h1>
      <div className="grid md:grid-cols-3 gap-4 mt-6">
        {groups.map(([title, items]) => <section key={title} className="border rounded-xl p-5">
          <h2 className="font-semibold">{title}</h2>
          <ul className="list-disc pl-5 text-sm text-gray-600 mt-3 space-y-2">{items.map(i => <li key={i}>{i}</li>)}</ul>
        </section>)}
      </div>
    </main>
    <PublicFooter />
  </div>;
}

export function PricingPage() {
  const [plans, setPlans] = useState<Array<Record<string, unknown>> | null>(null);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let cancelled = false;
    // Plans are public catalogue data mirrored from the subscription_plans seed;
    // the live endpoint requires a workspace session, so the page degrades gracefully.
    fetch(`${API}/subscription-plans`, { credentials: 'include' })
      .then(r => { if (!r.ok) throw new Error('unavailable'); return r.json(); })
      .then((r: { data?: Array<Record<string, unknown>> }) => { if (!cancelled) setPlans(r.data || []); })
      .catch(() => { if (!cancelled) setOffline(true); });
    return () => { cancelled = true; };
  }, []);
  const fallback = [
    { code: 'starter', name: 'Starter', price_cents: 149900, billing_interval: 'month', features: ['1 programme workspace', '25 SME beneficiaries', 'Document scanning & quarantine', 'Email support'] },
    { code: 'growth', name: 'Growth', price_cents: 399900, billing_interval: 'month', features: ['5 programmes', '250 SME beneficiaries', 'Investor workspaces & Growth Passports', 'PDF/Excel institutional reporting', 'Priority support'] },
    { code: 'institution', name: 'Institution', price_cents: 999900, billing_interval: 'month', features: ['Unlimited programmes', 'Unlimited beneficiaries', 'Custom branding & dedicated support', 'Platform analytics & audit exports'] }
  ] as Array<Record<string, unknown>>;
  const shown = plans?.length ? plans : fallback;
  return <div className={shell} data-testid="pricing-page">
    <PublicHeader />
    <main className={wrap}>
      <h1 className="text-3xl font-bold">Pricing</h1>
      <p className="text-gray-600 mt-2">Simple monthly plans in ZAR, billed per organisation. Prices exclude VAT; invoices are issued in-platform.</p>
      {offline && <p className="text-xs text-gray-400 mt-2">Showing the standard catalogue — live plan data loads inside your workspace.</p>}
      <div className="grid md:grid-cols-3 gap-4 mt-8">
        {shown.map(plan => <article key={String(plan.code)} className="border rounded-xl p-6 space-y-3">
          <h2 className="font-semibold">{String(plan.name)}</h2>
          <p className="text-3xl font-bold">{money(plan.price_cents as string)}<span className="text-sm font-normal text-gray-500"> / {String(plan.billing_interval)}</span></p>
          <ul className="list-disc pl-5 text-sm text-gray-600 space-y-1">{((plan.features as string[]) || []).map(f => <li key={f}>{f}</li>)}</ul>
          <a className="inline-block rounded-md bg-gray-900 text-white px-4 py-2 text-sm" href="/app/overview">View workspace plans</a>
        </article>)}
      </div>
    </main>
    <PublicFooter />
  </div>;
}

export function SecurityPage() {
  const items: Array<[string, string]> = [
    ['Multi-factor authentication', 'TOTP multi-factor authentication with hashed, single-use recovery codes is built in for platform administrators and organisation owners/admins. Availability and enforcement depend on the deployment configuration.'],
    ['Document malware scanning', 'Uploads are checked by local heuristics and ClamAV (fail-closed when required). Infected files are marked, executable content is quarantined, and only clean files can be downloaded or approved.'],
    ['Tenant isolation & least privilege', 'Row-level security policies key every tenant query to the authenticated organisation. The application supports restricted runtime roles and separate migration and operator credentials; production configuration must be verified.'],
    ['POPIA privacy administration', 'Data subjects can request access, export, correction, restriction, objection or erasure. Requests are reviewed by authorised officers; full export and erasure require documented fulfilment and lawful retention review. Automated cross-module erasure is not yet complete.'],
    ['Session & transport security', 'Argon2id password hashing, HTTP-only same-site cookies, account lockout, strict security headers and origin checks on every write.'],
    ['Auditable sharing', 'Growth Passport shares are tokenised, scope-limited, expiring and revocable, with view counts recorded. Due-diligence approvals require scanned-clean evidence.']
  ];
  return <div className={shell} data-testid="security-page">
    <PublicHeader />
    <main className={wrap}>
      <h1 className="text-3xl font-bold">Security & privacy</h1>
      <div className="grid md:grid-cols-2 gap-4 mt-6">
        {items.map(([title, body]) => <section key={title} className="border rounded-xl p-5">
          <h2 className="font-semibold">{title}</h2><p className="text-sm text-gray-600 mt-2">{body}</p>
        </section>)}
      </div>
    </main>
    <PublicFooter />
  </div>;
}

/* -------- Isolated investor demonstration: synthetic data only, no API calls -------- */

const demoBusinesses = [
  { name: 'Kaya Solar Installations', sector: 'Renewable energy', province: 'Gauteng', revenue: 'R 4.8m', growth: '+38%', jobs: 24, score: 86, status: 'Due diligence open' },
  { name: 'Umlazi Fresh Packers', sector: 'Agri-processing', province: 'KwaZulu-Natal', revenue: 'R 3.1m', growth: '+21%', jobs: 41, score: 78, status: 'Passport published' },
  { name: 'Karoo Wool Collective', sector: 'Textiles', province: 'Eastern Cape', revenue: 'R 1.9m', growth: '+17%', jobs: 63, score: 74, status: 'Under review' },
  { name: 'Baobab Digital Logistics', sector: 'Logistics tech', province: 'Limpopo', revenue: 'R 2.6m', growth: '+44%', jobs: 15, score: 81, status: 'Funding approved' }
];

export function InvestorDemoPage() {
  return <div className={shell} data-testid="investor-demo">
    <PublicHeader />
    <div className="bg-amber-50 border-b border-amber-200">
      <p className="mx-auto max-w-6xl px-4 py-3 text-sm text-amber-900"><strong>Demonstration environment.</strong> All businesses, figures and documents below are synthetic. This page makes no live API calls and contains no real customer data.</p>
    </div>
    <main className={wrap}>
      <h1 className="text-3xl font-bold">Investor demonstration portfolio</h1>
      <section className="mt-6 rounded-xl border p-5"><h2 className="text-xl font-semibold">From incubation to investment readiness</h2><ol className="grid gap-3 mt-4 sm:grid-cols-2 lg:grid-cols-4">{["Organisation creates a programme and curriculum","Mentor assigns courses and individual development plans","Entrepreneur completes activities and submits evidence","Institution monitors outcomes and prepares scoped investor access"].map((step,i)=><li key={step} className="rounded-lg bg-slate-50 p-4 text-sm"><strong className="block mb-2">Step {i+1}</strong>{step}</li>)}</ol><a className="inline-block underline text-sm mt-4" href="/app/overview">Open authenticated workspace</a></section>
      <p className="text-gray-600 mt-2 max-w-3xl">This illustrative portfolio demonstrates the intended funder experience. These figures are not traction, verified outcomes or actual customer records.</p>
      <div className="grid md:grid-cols-4 gap-3 mt-6 text-center">
        {[['R 12.4m', 'portfolio revenue'], ['143', 'jobs supported'], ['81', 'avg. readiness score'], ['100%', 'illustrative scan coverage']].map(([big, small]) =>
          <div key={small} className="rounded-xl bg-gray-50 p-5"><p className="text-2xl font-bold">{big}</p><p className="text-xs text-gray-600">{small}</p></div>)}
      </div>
      <div className="grid md:grid-cols-2 gap-4 mt-6">
        {demoBusinesses.map(b => <article key={b.name} className="border rounded-xl p-5 space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div><h2 className="font-semibold">{b.name}</h2><p className="text-xs text-gray-500">{b.sector} · {b.province}</p></div>
            <span className="rounded-full bg-green-100 text-green-800 text-xs px-2 py-1 font-medium">Readiness {b.score}/100</span>
          </div>
          <p className="text-sm text-gray-600">Revenue {b.revenue} · Growth {b.growth} · Jobs {b.jobs}</p>
          <p className="text-sm"><span className="font-medium">Status:</span> {b.status}</p>
          <div className="flex gap-2 pt-1">
            <span className="rounded border px-3 py-1 text-xs">Growth Passport (demo)</span>
            <span className="rounded border px-3 py-1 text-xs">Evidence room (demo)</span>
          </div>
        </article>)}
      </div>
      <p className="text-sm text-gray-500 mt-8">Want this view over your real portfolio? <a className="underline" href="/pricing">See pricing</a> or <a className="underline" href="/app/overview">sign in</a>.</p>
    </main>
    <PublicFooter />
  </div>;
}

/* -------- Public Growth Passport share -------- */

type SharedPassport = {
  businessName?: string; version?: number; sharedScopes?: string[];
  profile?: { sector?: string; province?: string; summary?: string; employees?: number };
  financials?: { passportRevenueCents?: string; fundingSoughtCents?: string; returns?: Record<string, unknown> };
  compliance?: { documentStatuses?: Array<{ scan_status: string; count: number }> };
  documents?: Array<Record<string, unknown>>;
  analytics?: { total?: number; completed?: number };
  impact?: Record<string, unknown>;
};

export function SharedPassportPage({ token }: { token: string }) {
  const [data, setData] = useState<SharedPassport | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    fetch(`${API}/public/passport/${encodeURIComponent(token)}`)
      .then(async r => { const body = await r.json().catch(() => ({})); if (!r.ok) throw new Error(body.error || 'Share unavailable'); return body as SharedPassport; })
      .then(body => { if (!cancelled) setData(body); })
      .catch((e: Error) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [token]);

  return <div className={shell} data-testid="shared-passport">
    <PublicHeader />
    <main className={wrap}>
      {error && <div role="alert" className="rounded bg-red-50 p-4 text-red-800 max-w-2xl">This Growth Passport link is not available. It may have expired or been revoked by the business.</div>}
      {!data && !error && <p role="status">Loading shared Growth Passport…</p>}
      {data && <article className="max-w-3xl space-y-5">
        <div>
          <p className="text-xs uppercase tracking-wide text-gray-500">Shared Growth Passport · version {data.version}</p>
          <h1 className="text-3xl font-bold">{data.businessName}</h1>
          <p className="text-sm text-gray-500">Shared sections: {(data.sharedScopes || []).join(', ')}</p>
        </div>
        {data.profile && <section className="border rounded-xl p-5"><h2 className="font-semibold">Profile</h2>
          <p className="text-sm text-gray-600 mt-2">{data.profile.summary}</p>
          <p className="text-sm mt-2">Sector: {data.profile.sector} · Province: {data.profile.province} · Employees: {data.profile.employees}</p></section>}
        {data.financials && <section className="border rounded-xl p-5"><h2 className="font-semibold">Financials</h2>
          <p className="text-sm mt-2">Annual revenue: {money(data.financials.passportRevenueCents)} · Funding sought: {money(data.financials.fundingSoughtCents)}</p>
          {data.financials.returns && <p className="text-sm text-gray-600">Reported returns: revenue {money(data.financials.returns.revenue_cents as string)}, expenses {money(data.financials.returns.expenses_cents as string)}, jobs {String(data.financials.returns.jobs ?? 0)} across {String(data.financials.returns.periods ?? 0)} periods.</p>}</section>}
        {data.compliance && <section className="border rounded-xl p-5"><h2 className="font-semibold">Compliance evidence</h2>
          <ul className="text-sm mt-2">{(data.compliance.documentStatuses || []).map(s => <li key={s.scan_status}>{s.scan_status}: {s.count} documents</li>)}</ul></section>}
        {data.documents && <section className="border rounded-xl p-5"><h2 className="font-semibold">Verified documents</h2>
          <ul className="text-sm mt-2 space-y-1">{data.documents.map(d => <li key={String(d.id)}>{String(d.filename)} <span className="text-gray-500">({String(d.category)})</span></li>)}</ul>
          <p className="text-xs text-gray-500 mt-2">Only malware-scanned clean documents are listed. Downloads require workspace access.</p></section>}
        {data.analytics && <section className="border rounded-xl p-5"><h2 className="font-semibold">Programme analytics</h2>
          <p className="text-sm mt-2">Tasks completed: {data.analytics.completed} of {data.analytics.total}</p></section>}
        {data.impact && <section className="border rounded-xl p-5"><h2 className="font-semibold">Impact</h2>
          <pre className="text-sm mt-2 whitespace-pre-wrap">{JSON.stringify(data.impact, null, 2)}</pre></section>}
      </article>}
    </main>
    <PublicFooter />
  </div>;
}
