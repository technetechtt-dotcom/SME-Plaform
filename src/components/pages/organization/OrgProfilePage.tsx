import { useState } from 'react';
import { PageHeader } from '../../common/PageHeader';
import { Button } from '../../common/Button';
import { useOrgScope } from '../../../hooks/useOrgScope';
import { useToast } from '../../../contexts/ToastContext';

interface OrgProfilePageProps {
  onLogout: () => void;
}

export function OrgProfilePage({ onLogout }: OrgProfilePageProps) {
  const { organization, programmes, applications, appointments, pendingReports, pendingSignoffs } = useOrgScope();
  const { notify } = useToast();
  const [contactEmail, setContactEmail] = useState(`programmes@${organization.shortName.toLowerCase()}.org.za`);
  const [mandate, setMandate] = useState(organization.mandate);

  const save = () => {
    notify('Organisation profile preferences saved for this session.');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Organisation profile"
        description="Programme authority details and portal preferences for your enterprise development organisation."
      />
      <section className="rounded-lg border bg-white p-5 space-y-4">
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <dt className="text-sm text-gray-500">Organisation</dt>
            <dd className="font-medium text-gray-900">{organization.name}</dd>
          </div>
          <div>
            <dt className="text-sm text-gray-500">Short name</dt>
            <dd className="font-medium text-gray-900">{organization.shortName}</dd>
          </div>
          <div className="sm:col-span-2">
            <label className="text-sm text-gray-500 block mb-1" htmlFor="org-mandate">
              Mandate
            </label>
            <textarea
              id="org-mandate"
              className="w-full rounded-md border border-gray-300 p-2 text-sm"
              rows={3}
              value={mandate}
              onChange={(e) => setMandate(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="text-sm text-gray-500 block mb-1" htmlFor="org-email">
              Programme contact email
            </label>
            <input
              id="org-email"
              type="email"
              className="w-full rounded-md border border-gray-300 p-2 text-sm"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
            />
          </div>
        </dl>
        <div className="flex flex-wrap gap-2">
          <Button onClick={save}>Save preferences</Button>
          <Button variant="secondary" onClick={onLogout}>
            Sign out
          </Button>
        </div>
        <p className="text-xs text-gray-500">
          Multi-factor authentication and directory sync ship with the authenticated API portal. This page stores session
          preferences only.
        </p>
      </section>
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          ['Active programmes', programmes.length],
          ['Applications', applications.length],
          ['Provider appointments', appointments.length],
          ['Pending reviews', pendingReports.length + pendingSignoffs.length]
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-lg border bg-white p-4">
            <p className="text-sm text-gray-500">{label}</p>
            <p className="text-2xl font-semibold text-gray-900">{value}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
