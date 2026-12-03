import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { downloadFile, formatDate, money, request } from '../lib/api';

type Row = Record<string, unknown>;
type Props = { tenant: string; role: string };

const input = 'w-full rounded-md border p-2 text-sm';
const label = 'block text-sm space-y-1';
const primaryBtn = 'rounded-md bg-gray-900 text-white px-4 py-2 text-sm disabled:opacity-50';
const ghostBtn = 'rounded-md border px-3 py-2 text-sm disabled:opacity-50';

function str(value: unknown): string { return value == null ? '' : String(value); }
function num(value: unknown): number { const n = Number(value); return Number.isFinite(n) ? n : 0; }

function Panel({ title, children, testId }: { title: string; children: React.ReactNode; testId: string }) {
  return <section data-testid={testId} className="space-y-4">
    <h3 className="text-lg font-semibold">{title}</h3>
    {children}
  </section>;
}

function useLoader<T>(loader: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true); setError('');
    try { setData(await loader()); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { void load(); }, [load]);
  return { data, error, busy, load, setError };
}

function ErrorNote({ message }: { message: string }) {
  return message ? <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-800">{message}</p> : null;
}
function OkNote({ message }: { message: string }) {
  return message ? <p role="status" className="rounded bg-green-50 p-3 text-sm text-green-800">{message}</p> : null;
}

/* ---------------- Investor ---------------- */

type Analytics = Row & {
  programmes?: number; applications?: number; enrolled?: number; completed_tasks?: number; total_tasks?: number;
  sessions?: number; jobs?: number; taskCompletionRate?: number; clean_documents?: number; quarantined_documents?: number;
  revenueCents?: string; expensesCents?: string; netCents?: string; approvedCents?: string;
  applicationStatuses?: Array<{ status: string; count: number }>;
  monthlyTrend?: Array<Row>;
};

export function InvestorPanel({ tenant, role }: Props) {
  const admin = ['owner', 'admin'].includes(role);
  const analytics = useLoader(() => request<{ analytics: Analytics }>(`/organisations/${tenant}/investor/analytics`), [tenant]);
  const workspaces = useLoader(() => request<{ data: Row[] }>(`/organisations/${tenant}/investor/workspaces`), [tenant]);
  const documents = useLoader(() => request<{ data: Row[] }>(`/organisations/${tenant}/documents`), [tenant]);
  const [wsName, setWsName] = useState('');
  const [grantEmail, setGrantEmail] = useState('');
  const [grantRole, setGrantRole] = useState('viewer');
  const [selectedWs, setSelectedWs] = useState('');
  const [ddTitle, setDdTitle] = useState('');
  const [ddCategory, setDdCategory] = useState('financials');
  const [ddDoc, setDdDoc] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const dd = useLoader(
    () => selectedWs ? request<{ data: Row[] }>(`/organisations/${tenant}/investor/workspaces/${selectedWs}/due-diligence`) : Promise.resolve({ data: [] as Row[] }),
    [tenant, selectedWs]);

  const a = analytics.data?.analytics;
  const cards: Array<[string, string]> = a ? [
    ['Programmes', String(a.programmes ?? 0)],
    ['Applications', String(a.applications ?? 0)],
    ['Enrolled SMEs', String(a.enrolled ?? 0)],
    ['Task completion', `${a.taskCompletionRate ?? 0}%`],
    ['Mentor sessions', String(a.sessions ?? 0)],
    ['Jobs supported', String(a.jobs ?? 0)],
    ['Revenue reported', money(a.revenueCents)],
    ['Net position', money(a.netCents)],
    ['Approved funding', money(a.approvedCents)],
    ['Clean documents', String(a.clean_documents ?? 0)],
    ['Quarantined documents', String(a.quarantined_documents ?? 0)]
  ] : [];

  const createWorkspace = async (e: FormEvent) => {
    e.preventDefault(); setActionError('');
    try {
      await request(`/organisations/${tenant}/investor/workspaces`, { method: 'POST', body: JSON.stringify({ name: wsName }) });
      setWsName(''); setNotice('Investor workspace created.'); await workspaces.load();
    } catch (err) { setActionError((err as Error).message); }
  };
  const grant = async (workspaceId: string) => {
    setActionError('');
    try {
      await request(`/organisations/${tenant}/investor/workspaces/${workspaceId}/access`, {
        method: 'POST', body: JSON.stringify({ email: grantEmail, accessRole: grantRole, scopes: ['profile', 'financials', 'compliance', 'documents', 'analytics', 'impact'] })
      });
      setGrantEmail(''); setNotice('Investor access granted with full due-diligence scopes.');
    } catch (err) { setActionError((err as Error).message); }
  };
  const addItem = async (e: FormEvent) => {
    e.preventDefault(); setActionError('');
    try {
      await request(`/organisations/${tenant}/investor/workspaces/${selectedWs}/due-diligence`, {
        method: 'POST', body: JSON.stringify({ category: ddCategory, title: ddTitle, ...(ddDoc ? { documentId: ddDoc } : {}) })
      });
      setDdTitle(''); setDdDoc(''); await dd.load();
    } catch (err) { setActionError((err as Error).message); }
  };
  const setStatus = async (itemId: string, status: string) => {
    setActionError('');
    try {
      await request(`/organisations/${tenant}/investor/due-diligence/${itemId}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      await dd.load();
    } catch (err) { setActionError((err as Error).message); }
  };

  return <Panel title="Investor due diligence & institutional analytics" testId="investor-panel">
    <ErrorNote message={analytics.error || workspaces.error || actionError} /><OkNote message={notice} />
    {a && <>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
        {cards.map(([k, v]) => <div key={k} className="rounded-lg border p-3"><p className="text-xs text-gray-500">{k}</p><p className="text-lg font-semibold">{v}</p></div>)}
      </div>
      {!!a.applicationStatuses?.length && <p className="text-sm text-gray-600">Applications: {a.applicationStatuses.map(s => `${s.status} ${s.count}`).join(' · ')}</p>}
      {!!a.monthlyTrend?.length && <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead><tr className="text-left text-gray-500"><th className="py-1">Period</th><th>Revenue</th><th>Expenses</th><th>Jobs</th></tr></thead>
        <tbody>{a.monthlyTrend.map(row => <tr key={str(row.period)} className="border-t"><td className="py-1">{str(row.period)}</td><td>{money(row.revenue_cents as string)}</td><td>{money(row.expenses_cents as string)}</td><td>{num(row.jobs)}</td></tr>)}</tbody>
      </table></div>}
      <div className="flex gap-2">
        <button className={ghostBtn} onClick={() => void downloadFile(`/organisations/${tenant}/investor/reports/pdf`, 'institutional-analytics.pdf').catch(e => setActionError((e as Error).message))}>Download PDF report</button>
        <button className={ghostBtn} onClick={() => void downloadFile(`/organisations/${tenant}/investor/reports/xlsx`, 'institutional-analytics.xlsx').catch(e => setActionError((e as Error).message))}>Download Excel report</button>
      </div>
    </>}
    <div className="border-t pt-4 space-y-3">
      <h4 className="font-medium">Due-diligence workspaces</h4>
      {admin && <form onSubmit={createWorkspace} className="flex gap-2 flex-wrap">
        <input aria-label="Workspace name" className="border rounded p-2 flex-1 min-w-52" required minLength={2} value={wsName} onChange={e => setWsName(e.target.value)} placeholder="e.g. Q3 funding review — Investor name" />
        <button className={primaryBtn}>Create workspace</button>
      </form>}
      {!workspaces.data?.data.length ? <p className="text-sm text-gray-500">No workspaces yet.</p> :
        <ul className="divide-y">{workspaces.data.data.map(ws => <li key={str(ws.id)} className="py-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-medium">{str(ws.name)} <span className="text-xs text-gray-500">({str(ws.status)})</span></p>
            <button className={ghostBtn} onClick={() => setSelectedWs(str(ws.id))}>{selectedWs === str(ws.id) ? 'Selected' : 'Open due diligence'}</button>
          </div>
          {admin && <div className="flex gap-2 flex-wrap">
            <input aria-label="Investor email" type="email" className="border rounded p-2 flex-1 min-w-52" placeholder="investor@example.com" value={grantEmail} onChange={e => setGrantEmail(e.target.value)} />
            <select aria-label="Access role" className="border rounded p-2" value={grantRole} onChange={e => setGrantRole(e.target.value)}>
              <option value="lead">Lead</option><option value="analyst">Analyst</option><option value="viewer">Viewer</option>
            </select>
            <button className={ghostBtn} disabled={!grantEmail} onClick={() => void grant(str(ws.id))}>Grant access</button>
          </div>}
        </li>)}</ul>}
    </div>
    {selectedWs && <div className="border-t pt-4 space-y-3">
      <h4 className="font-medium">Due-diligence checklist</h4>
      <form onSubmit={addItem} className="flex gap-2 flex-wrap">
        <input aria-label="Checklist item" className="border rounded p-2 flex-1 min-w-52" required minLength={2} value={ddTitle} onChange={e => setDdTitle(e.target.value)} placeholder="e.g. Audited financial statements 2025" />
        <input aria-label="Category" className="border rounded p-2 w-36" value={ddCategory} onChange={e => setDdCategory(e.target.value)} />
        <select aria-label="Attach clean document" className="border rounded p-2 max-w-64" value={ddDoc} onChange={e => setDdDoc(e.target.value)}>
          <option value="">No document attached</option>
          {(documents.data?.data || []).filter(d => d.scan_status === 'clean').map(d => <option key={str(d.id)} value={str(d.id)}>{str(d.filename)}</option>)}
        </select>
        <button className={primaryBtn}>Add item</button>
      </form>
      {!dd.data?.data.length ? <p className="text-sm text-gray-500">No checklist items yet.</p> :
        <ul className="divide-y">{dd.data.data.map(item => <li key={str(item.id)} className="py-2 flex flex-wrap items-center justify-between gap-2">
          <div><p className="font-medium text-sm">{str(item.title)}</p>
            <p className="text-xs text-gray-500">{str(item.category)} · {str(item.status)}{item.filename ? ` · ${str(item.filename)} (${str(item.scan_status)})` : ''}</p></div>
          <div className="flex gap-1 flex-wrap">
            {['under_review', 'approved', 'rejected'].map(s => <button key={s} className={ghostBtn} onClick={() => void setStatus(str(item.id), s)}>{s.replace('_', ' ')}</button>)}
          </div>
        </li>)}</ul>}
      <p className="text-xs text-gray-500">Approval is blocked by the API unless the attached document has passed malware scanning.</p>
    </div>}
  </Panel>;
}

/* ---------------- Growth Passports ---------------- */

const allScopes = ['profile', 'financials', 'compliance', 'documents', 'analytics', 'impact'] as const;

export function PassportsPanel({ tenant, role }: Props) {
  const admin = ['owner', 'admin'].includes(role);
  const { data, error, busy, load } = useLoader(() => request<{ data: Row[] }>(`/organisations/${tenant}/passports`), [tenant]);
  const [form, setForm] = useState({ businessName: '', sector: '', province: '', summary: '', employees: '0', revenue: '0', funding: '0', beneficiaryId: '' });
  const [shareForms, setShareForms] = useState<Record<string, { email: string; scopes: string[]; days: string }>>({});
  const [shares, setShares] = useState<Record<string, Row[]>>({});
  const [issuedLink, setIssuedLink] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  const create = async (e: FormEvent) => {
    e.preventDefault(); setActionError('');
    try {
      await request(`/organisations/${tenant}/passports`, {
        method: 'POST',
        body: JSON.stringify({
          businessName: form.businessName, sector: form.sector, province: form.province, summary: form.summary,
          employees: Number(form.employees), annualRevenueCents: Math.round(Number(form.revenue) * 100),
          fundingSoughtCents: Math.round(Number(form.funding) * 100),
          ...(admin && form.beneficiaryId ? { beneficiaryId: form.beneficiaryId } : {})
        })
      });
      setForm({ businessName: '', sector: '', province: '', summary: '', employees: '0', revenue: '0', funding: '0', beneficiaryId: '' });
      setNotice('Growth Passport draft created.'); await load();
    } catch (err) { setActionError((err as Error).message); }
  };
  const setStatus = async (id: string, status: string) => {
    setActionError('');
    try { await request(`/organisations/${tenant}/passports/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }); await load(); }
    catch (err) { setActionError((err as Error).message); }
  };
  const loadShares = async (id: string) => {
    try { const r = await request<{ data: Row[] }>(`/organisations/${tenant}/passports/${id}/shares`); setShares(s => ({ ...s, [id]: r.data })); }
    catch (err) { setActionError((err as Error).message); }
  };
  const share = async (id: string) => {
    const f = shareForms[id] || { email: '', scopes: ['profile'], days: '30' };
    setActionError(''); setIssuedLink('');
    try {
      const result = await request<Row>(`/organisations/${tenant}/passports/${id}/shares`, {
        method: 'POST', body: JSON.stringify({ recipientEmail: f.email, scopes: f.scopes, expiresInDays: Number(f.days) })
      });
      setIssuedLink(`${window.location.origin}${str(result.publicPath)}`);
      setNotice('Share link issued. It is shown once — copy it now.'); await loadShares(id);
    } catch (err) { setActionError((err as Error).message); }
  };
  const revoke = async (passportId: string, shareId: string) => {
    setActionError('');
    try { await request(`/organisations/${tenant}/passports/${passportId}/shares/${shareId}`, { method: 'DELETE' }); await loadShares(passportId); }
    catch (err) { setActionError((err as Error).message); }
  };

  return <Panel title="Growth Passports & granular sharing" testId="passports-panel">
    <p className="text-sm text-gray-600">Publish a verified business profile, then share exactly the sections an investor needs — for a limited time, with revocation and access tracking.</p>
    <ErrorNote message={error || actionError} /><OkNote message={notice} />
    {issuedLink && <div className="rounded bg-blue-50 p-3 text-sm break-all"><p className="font-medium">One-time share link:</p><a className="text-blue-800 underline" href={issuedLink}>{issuedLink}</a></div>}
    <form onSubmit={create} className="grid md:grid-cols-2 gap-3 border rounded-lg p-4">
      <label className={label}>Business name<input className={input} required minLength={2} value={form.businessName} onChange={e => setForm({ ...form, businessName: e.target.value })} /></label>
      <label className={label}>Sector<input className={input} value={form.sector} onChange={e => setForm({ ...form, sector: e.target.value })} /></label>
      <label className={label}>Province<input className={input} value={form.province} onChange={e => setForm({ ...form, province: e.target.value })} /></label>
      <label className={label}>Employees<input className={input} type="number" min="0" value={form.employees} onChange={e => setForm({ ...form, employees: e.target.value })} /></label>
      <label className={label}>Annual revenue (ZAR)<input className={input} type="number" min="0" step="0.01" value={form.revenue} onChange={e => setForm({ ...form, revenue: e.target.value })} /></label>
      <label className={label}>Funding sought (ZAR)<input className={input} type="number" min="0" step="0.01" value={form.funding} onChange={e => setForm({ ...form, funding: e.target.value })} /></label>
      {admin && <label className={label}>Beneficiary user ID (admin only)<input className={input} value={form.beneficiaryId} onChange={e => setForm({ ...form, beneficiaryId: e.target.value })} placeholder="Leave blank for your own passport" /></label>}
      <label className={`${label} md:col-span-2`}>Summary<textarea className={input} rows={3} value={form.summary} onChange={e => setForm({ ...form, summary: e.target.value })} /></label>
      <div><button className={primaryBtn} disabled={busy}>Create draft passport</button></div>
    </form>
    {!data?.data.length ? <p className="text-sm text-gray-500">No passports yet.</p> :
      <ul className="space-y-4">{data.data.map(p => {
        const id = str(p.id);
        const f = shareForms[id] || { email: '', scopes: ['profile'], days: '30' };
        return <li key={id} className="border rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap justify-between gap-2">
            <div><p className="font-semibold">{str(p.business_name)} <span className="text-xs font-normal text-gray-500">v{num(p.version)} · {str(p.status)}</span></p>
              <p className="text-xs text-gray-500">{str(p.sector)} · {str(p.province)} · Revenue {money(p.annual_revenue_cents as string)} · Seeking {money(p.funding_sought_cents as string)}</p></div>
            <div className="flex gap-2">
              {p.status !== 'published' && <button className={ghostBtn} onClick={() => void setStatus(id, 'published')}>Publish</button>}
              {p.status === 'published' && <button className={ghostBtn} onClick={() => void setStatus(id, 'archived')}>Archive</button>}
              <button className={ghostBtn} onClick={() => void loadShares(id)}>View shares</button>
            </div>
          </div>
          {p.status === 'published' && <div className="flex flex-wrap gap-2 items-end">
            <label className={label}>Recipient email<input className={input} type="email" value={f.email} onChange={e => setShareForms(s => ({ ...s, [id]: { ...f, email: e.target.value } }))} /></label>
            <label className={label}>Expires (days)<input className={input} type="number" min="1" max="90" value={f.days} onChange={e => setShareForms(s => ({ ...s, [id]: { ...f, days: e.target.value } }))} /></label>
            <fieldset className="flex gap-2 flex-wrap items-center text-sm">
              <legend className="sr-only">Shared sections</legend>
              {allScopes.map(scope => <label key={scope} className="flex items-center gap-1 border rounded px-2 py-1">
                <input type="checkbox" checked={f.scopes.includes(scope)} onChange={e => setShareForms(s => ({ ...s, [id]: { ...f, scopes: e.target.checked ? [...f.scopes, scope] : f.scopes.filter(x => x !== scope) } }))} />{scope}
              </label>)}
            </fieldset>
            <button className={primaryBtn} disabled={!f.email || !f.scopes.length} onClick={() => void share(id)}>Create share link</button>
          </div>}
          {!!shares[id]?.length && <ul className="text-sm divide-y">
            {shares[id].map(s => <li key={str(s.id)} className="py-2 flex flex-wrap justify-between gap-2">
              <span>{str(s.recipient_email)} · {(s.scopes as string[]).join(', ')} · expires {formatDate(str(s.expires_at))} · {num(s.access_count)} views{str(s.revoked_at) ? ' · revoked' : ''}</span>
              {!s.revoked_at && <button className="text-red-700 underline" onClick={() => void revoke(id, str(s.id))}>Revoke</button>}
            </li>)}
          </ul>}
        </li>;
      })}</ul>}
  </Panel>;
}

/* ---------------- Billing & branding ---------------- */

export function BillingPanel({ tenant }: { tenant: string }) {
  const plans = useLoader(() => request<{ data: Row[] }>('/subscription-plans'), []);
  const subscription = useLoader(() => request<Row | null>(`/organisations/${tenant}/subscription`), [tenant]);
  const invoices = useLoader(() => request<{ data: Row[] }>(`/organisations/${tenant}/invoices`), [tenant]);
  const branding = useLoader(() => request<Row>(`/organisations/${tenant}/branding`), [tenant]);
  const [billingEmail, setBillingEmail] = useState('');
  const [brand, setBrand] = useState<Row>({});
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  useEffect(() => { if (branding.data) setBrand(branding.data); }, [branding.data]);

  const subscribe = async (planCode: string) => {
    setActionError('');
    try {
      await request(`/organisations/${tenant}/subscription`, { method: 'POST', body: JSON.stringify({ planCode, ...(billingEmail ? { billingEmail } : {}) }) });
      setNotice('Subscription updated and invoice issued.'); await subscription.load(); await invoices.load();
    } catch (e) { setActionError((e as Error).message); }
  };
  const toggleCancel = async () => {
    const sub = subscription.data; if (!sub) return;
    setActionError('');
    try {
      await request(`/organisations/${tenant}/subscription/${str(sub.id)}`, { method: 'PATCH', body: JSON.stringify({ cancelAtPeriodEnd: !sub.cancel_at_period_end }) });
      await subscription.load();
    } catch (e) { setActionError((e as Error).message); }
  };
  const saveBrand = async (e: FormEvent) => {
    e.preventDefault(); setActionError('');
    try {
      await request(`/organisations/${tenant}/branding`, {
        method: 'PATCH',
        body: JSON.stringify({
          brandName: str(brand.brand_name) || undefined, logoUrl: str(brand.logo_url) || undefined,
          primaryColor: str(brand.primary_color) || undefined, accentColor: str(brand.accent_color) || undefined,
          supportEmail: str(brand.support_email), websiteUrl: str(brand.website_url) || undefined
        })
      });
      setNotice('Branding saved. Reload the workspace to see it applied.'); await branding.load();
    } catch (err) { setActionError((err as Error).message); }
  };

  const sub = subscription.data;
  return <Panel title="Subscription, billing & branding" testId="billing-panel">
    <ErrorNote message={plans.error || subscription.error || invoices.error || actionError} /><OkNote message={notice} />
    <div className="grid md:grid-cols-3 gap-3">
      {(plans.data?.data || []).map(plan => <div key={str(plan.code)} className="border rounded-lg p-4 space-y-2">
        <p className="font-semibold">{str(plan.name)}</p>
        <p className="text-2xl font-bold">{money(plan.price_cents as string)}<span className="text-sm font-normal text-gray-500"> / {str(plan.billing_interval)}</span></p>
        <ul className="text-sm text-gray-600 list-disc pl-5">{((plan.features as string[]) || []).map(f => <li key={f}>{f}</li>)}</ul>
        <button className={primaryBtn} onClick={() => void subscribe(str(plan.code))}>{sub?.plan_code === plan.code ? 'Current plan — reissue' : 'Subscribe'}</button>
      </div>)}
    </div>
    <label className={label}>Billing email for invoices
      <input className={input} type="email" value={billingEmail} onChange={e => setBillingEmail(e.target.value)} placeholder="Defaults to your account email" />
    </label>
    {sub ? <div className="border rounded-lg p-4 flex flex-wrap justify-between gap-3">
      <div><p className="font-medium">Current: {str(sub.plan_name)} ({str(sub.status)})</p>
        <p className="text-sm text-gray-500">Period ends {formatDate(str(sub.current_period_end))}{sub.cancel_at_period_end ? ' · cancels at period end' : ''}</p></div>
      <button className={ghostBtn} onClick={() => void toggleCancel()}>{sub.cancel_at_period_end ? 'Keep subscription' : 'Cancel at period end'}</button>
    </div> : <p className="text-sm text-gray-500">No subscription yet — the organisation runs on platform grace access.</p>}
    <div>
      <h4 className="font-medium mb-2">Invoices</h4>
      {!invoices.data?.data.length ? <p className="text-sm text-gray-500">No invoices yet.</p> :
        <ul className="divide-y">{invoices.data.data.map(inv => <li key={str(inv.id)} className="py-2 flex flex-wrap justify-between gap-2 text-sm">
          <span>{str(inv.number)} · {str(inv.status)} · {money(inv.total_cents as string)} · issued {formatDate(str(inv.issued_at))}</span>
          <span className="flex gap-2">
            <button className="underline" onClick={() => void downloadFile(`/organisations/${tenant}/invoices/${str(inv.id)}.pdf`, `${str(inv.number)}.pdf`).catch(e => setActionError((e as Error).message))}>PDF</button>
            {inv.status === 'open' && <button className="underline" onClick={async () => { try { await request(`/organisations/${tenant}/invoices/${str(inv.id)}/record-payment`, { method: 'POST' }); await invoices.load(); } catch (e) { setActionError((e as Error).message); } }}>Record manual payment</button>}
          </span>
        </li>)}</ul>}
    </div>
    <form onSubmit={saveBrand} className="border rounded-lg p-4 grid md:grid-cols-2 gap-3">
      <h4 className="font-medium md:col-span-2">Organisation branding</h4>
      <label className={label}>Brand name<input className={input} value={str(brand.brand_name)} onChange={e => setBrand({ ...brand, brand_name: e.target.value })} /></label>
      <label className={label}>Logo URL<input className={input} value={str(brand.logo_url)} onChange={e => setBrand({ ...brand, logo_url: e.target.value })} placeholder="https://…" /></label>
      <label className={label}>Primary colour<input className={input} type="color" value={/^#[0-9a-fA-F]{6}$/.test(str(brand.primary_color)) ? str(brand.primary_color) : '#111827'} onChange={e => setBrand({ ...brand, primary_color: e.target.value })} /></label>
      <label className={label}>Accent colour<input className={input} type="color" value={/^#[0-9a-fA-F]{6}$/.test(str(brand.accent_color)) ? str(brand.accent_color) : '#2563eb'} onChange={e => setBrand({ ...brand, accent_color: e.target.value })} /></label>
      <label className={label}>Support email<input className={input} type="email" value={str(brand.support_email)} onChange={e => setBrand({ ...brand, support_email: e.target.value })} /></label>
      <label className={label}>Website<input className={input} value={str(brand.website_url)} onChange={e => setBrand({ ...brand, website_url: e.target.value })} placeholder="https://…" /></label>
      <div><button className={primaryBtn}>Save branding</button></div>
    </form>
  </Panel>;
}

/* ---------------- Support & onboarding ---------------- */

export function SupportPanel({ tenant }: { tenant: string }) {
  const tickets = useLoader(() => request<{ data: Row[] }>(`/organisations/${tenant}/support`), [tenant]);
  const [form, setForm] = useState({ subject: '', category: 'general', priority: 'normal', message: '' });
  const [selected, setSelected] = useState('');
  const [reply, setReply] = useState('');
  const [actionError, setActionError] = useState('');
  const messages = useLoader(
    () => selected ? request<{ data: Row[] }>(`/organisations/${tenant}/support/${selected}/messages`) : Promise.resolve({ data: [] as Row[] }),
    [tenant, selected]);

  const create = async (e: FormEvent) => {
    e.preventDefault(); setActionError('');
    try {
      const ticket = await request<Row>(`/organisations/${tenant}/support`, { method: 'POST', body: JSON.stringify(form) });
      setForm({ subject: '', category: 'general', priority: 'normal', message: '' });
      setSelected(str(ticket.id)); await tickets.load();
    } catch (err) { setActionError((err as Error).message); }
  };
  const send = async (e: FormEvent) => {
    e.preventDefault(); setActionError('');
    try {
      await request(`/organisations/${tenant}/support/${selected}/messages`, { method: 'POST', body: JSON.stringify({ body: reply }) });
      setReply(''); await messages.load(); await tickets.load();
    } catch (err) { setActionError((err as Error).message); }
  };

  return <Panel title="Customer support" testId="support-panel">
    <ErrorNote message={tickets.error || actionError} />
    <form onSubmit={create} className="border rounded-lg p-4 grid md:grid-cols-2 gap-3">
      <label className={label}>Subject<input className={input} required minLength={3} value={form.subject} onChange={e => setForm({ ...form, subject: e.target.value })} /></label>
      <label className={label}>Category<select className={input} value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}>
        {['general', 'billing', 'technical', 'privacy', 'onboarding', 'investor'].map(c => <option key={c}>{c}</option>)}</select></label>
      <label className={label}>Priority<select className={input} value={form.priority} onChange={e => setForm({ ...form, priority: e.target.value })}>
        {['low', 'normal', 'high', 'urgent'].map(c => <option key={c}>{c}</option>)}</select></label>
      <label className={`${label} md:col-span-2`}>How can we help?<textarea className={input} required rows={3} value={form.message} onChange={e => setForm({ ...form, message: e.target.value })} /></label>
      <div><button className={primaryBtn}>Open ticket</button></div>
    </form>
    {!tickets.data?.data.length ? <p className="text-sm text-gray-500">No tickets yet.</p> :
      <ul className="divide-y">{tickets.data.data.map(t => <li key={str(t.id)} className="py-2">
        <button className="text-left w-full" onClick={() => setSelected(str(t.id))}>
          <span className="font-medium text-sm">{str(t.subject)}</span>
          <span className="block text-xs text-gray-500">{str(t.category)} · {str(t.priority)} · {str(t.status)} · updated {formatDate(str(t.updated_at))}</span>
        </button>
      </li>)}</ul>}
    {selected && <div className="border rounded-lg p-4 space-y-3">
      <h4 className="font-medium">Conversation</h4>
      {!messages.data?.data.length ? <p className="text-sm text-gray-500">No messages.</p> :
        <ul className="space-y-2">{messages.data.data.map(m => <li key={str(m.id)} className="rounded bg-gray-50 p-3 text-sm">
          <p className="whitespace-pre-wrap">{str(m.body)}</p><p className="text-xs text-gray-500 mt-1">{formatDate(str(m.created_at))}</p>
        </li>)}</ul>}
      <form onSubmit={send} className="flex gap-2">
        <input aria-label="Reply" className="border rounded p-2 flex-1" required value={reply} onChange={e => setReply(e.target.value)} placeholder="Write a reply…" />
        <button className={primaryBtn}>Send</button>
      </form>
    </div>}
  </Panel>;
}

export function OnboardingPanel({ tenant }: { tenant: string }) {
  const { data, error, load } = useLoader(() => request<{ data: Row[]; progress: number }>(`/organisations/${tenant}/onboarding`), [tenant]);
  const [actionError, setActionError] = useState('');
  const setStatus = async (key: string, status: string) => {
    setActionError('');
    try { await request(`/organisations/${tenant}/onboarding/${key}`, { method: 'PATCH', body: JSON.stringify({ status }) }); await load(); }
    catch (e) { setActionError((e as Error).message); }
  };
  return <Panel title="Onboarding checklist" testId="onboarding-panel">
    <ErrorNote message={error || actionError} />
    <div className="flex items-center gap-3">
      <div className="flex-1 h-3 rounded bg-gray-200 overflow-hidden"><div className="h-full bg-green-600" style={{ width: `${data?.progress ?? 0}%` }} /></div>
      <span className="text-sm font-medium">{data?.progress ?? 0}%</span>
    </div>
    <ul className="divide-y">{(data?.data || []).map(task => <li key={str(task.task_key)} className="py-3 flex flex-wrap justify-between gap-2">
      <div><p className="font-medium text-sm">{str(task.title)}</p><p className="text-xs text-gray-500">{str(task.description)}</p></div>
      <div className="flex gap-2 items-center">
        <span className="text-xs capitalize">{str(task.status)}</span>
        {task.status !== 'completed' && <button className={ghostBtn} onClick={() => void setStatus(str(task.task_key), 'completed')}>Mark done</button>}
        {task.status === 'pending' && <button className={ghostBtn} onClick={() => void setStatus(str(task.task_key), 'skipped')}>Skip</button>}
      </div>
    </li>)}</ul>
  </Panel>;
}


/* ---------------- Mandatory MFA gate + privacy requests ---------------- */

export type MfaState = { required: boolean; enrolled: boolean; verified: boolean; setupRequired: boolean };

export function MfaGate({ onVerified }: { onVerified: () => void }) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    request<{ enabled: boolean; available: boolean }>('/auth/mfa/status')
      .then(s => { if (!cancelled) setAvailable(s.available); })
      .catch(() => { if (!cancelled) setAvailable(false); });
    return () => { cancelled = true; };
  }, []);

  const setup = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const result = await request<{ secret: string }>('/auth/mfa/setup', { method: 'POST', body: JSON.stringify({ password }) });
      setSecret(result.secret);
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };
  const enable = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const result = await request<{ recoveryCodes: string[] }>('/auth/mfa/enable', { method: 'POST', body: JSON.stringify({ code, password }) });
      setRecoveryCodes(result.recoveryCodes); setPassword(''); setCode('');
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };

  if (recoveryCodes.length) {
    return <div data-testid="mfa-recovery" className="space-y-3">
      <h2 className="font-semibold">Save your recovery codes</h2>
      <p className="text-sm text-gray-600">Each code works once at sign-in if you lose your authenticator. Store them in a password manager — they will not be shown again.</p>
      <ul className="grid grid-cols-1 gap-2 font-mono text-xs break-all">{recoveryCodes.map(c => <li key={c} className="border rounded p-2">{c}</li>)}</ul>
      <button className={primaryBtn} onClick={onVerified}>I have saved my codes — continue</button>
    </div>;
  }
  return <div data-testid="mfa-setup" className="space-y-3">
    <h2 className="font-semibold">Set up mandatory multi-factor authentication</h2>
    <p className="text-sm text-gray-600">Your account has privileged access (owner, admin or platform administrator), so MFA enrolment is required before you can use the workspace. At every future sign-in you will enter an authenticator or recovery code with your password.</p>
    <ErrorNote message={error} />
    {available === false
      ? <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-800">MFA is not configured on this server. Contact the platform administrator — privileged access stays locked until the MFA encryption key is set.</p>
      : !secret ? <form onSubmit={setup} className="space-y-2">
          <label className={label}>Confirm your password
            <input data-testid="mfa-password" className={input} type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} />
          </label>
          <button className={primaryBtn} disabled={busy || available === null}>Generate authenticator secret</button>
        </form>
      : <form onSubmit={enable} className="space-y-2">
          <label className={label}>Authenticator secret (enter in your app, time-based, 6 digits)
            <input data-testid="mfa-secret" className={`${input} font-mono`} readOnly value={secret} onFocus={e => e.target.select()} />
          </label>
          <label className={label}>Code from your authenticator
            <input data-testid="mfa-code" className={input} inputMode="numeric" autoComplete="one-time-code" required maxLength={6} value={code} onChange={e => setCode(e.target.value)} placeholder="6-digit code" />
          </label>
          <button className={primaryBtn} disabled={busy || code.length !== 6}>Enable MFA</button>
        </form>}
  </div>;
}

export function PrivacyPanel() {
  const privacy = useLoader(() => request<{ data: Row[] }>('/privacy/requests'), []);
  const [type, setType] = useState('access');
  const [details, setDetails] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  const submitPrivacy = async (e: FormEvent) => {
    e.preventDefault(); setActionError('');
    try {
      await request('/privacy/requests', { method: 'POST', body: JSON.stringify({ requestType: type, details }) });
      setDetails(''); setNotice('Privacy request submitted. Our privacy team will respond within the statutory period.'); await privacy.load();
    } catch (err) { setActionError((err as Error).message); }
  };

  return <section className="space-y-3 border-t pt-4" data-testid="privacy-panel">
    <h3 className="font-semibold">Privacy requests (POPIA)</h3>
    <p className="text-sm text-gray-600">Request access to, export, correction, restriction, objection or erasure of your personal information. Requests are tracked by the platform privacy office with statutory due dates.</p>
    <ErrorNote message={privacy.error || actionError} /><OkNote message={notice} />
    <form onSubmit={submitPrivacy} className="flex flex-wrap gap-2">
      <select aria-label="Request type" className="border rounded p-2" value={type} onChange={e => setType(e.target.value)}>
        {['access', 'export', 'correction', 'erasure', 'objection', 'restriction'].map(t => <option key={t}>{t}</option>)}
      </select>
      <input aria-label="Details" className="border rounded p-2 flex-1 min-w-52" value={details} onChange={e => setDetails(e.target.value)} placeholder="Optional details" />
      <button className={primaryBtn}>Submit request</button>
    </form>
    {!privacy.data?.data.length ? <p className="text-sm text-gray-500">No privacy requests yet.</p> :
      <ul className="divide-y text-sm">{privacy.data.data.map(r => <li key={str(r.id)} className="py-2 flex flex-wrap justify-between gap-2">
        <span className="capitalize">{str(r.request_type)} — {str(r.status)}</span>
        <span className="text-gray-500">submitted {formatDate(str(r.created_at))} · due {formatDate(str(r.due_at))}</span>
      </li>)}</ul>}
  </section>;
}
