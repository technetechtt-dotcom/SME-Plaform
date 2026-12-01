import { useState } from 'react';
import { PageHeader } from '../../common/PageHeader';
import { Button } from '../../common/Button';
import { FormField } from '../../common/FormField';
import { useBeneficiaryScope } from '../../../hooks/useBeneficiaryScope';
import { useToast } from '../../../contexts/ToastContext';

interface BeneficiaryProfilePageProps {
  onLogout: () => void;
}

export function BeneficiaryProfilePage({ onLogout }: BeneficiaryProfilePageProps) {
  const { me, enrollments } = useBeneficiaryScope();
  const { notify } = useToast();
  const [founder, setFounder] = useState(me.founder);
  const [email, setEmail] = useState(`${me.founder.split(' ')[0].toLowerCase()}@${me.businessName.toLowerCase().replace(/\s+/g, '')}.co.za`);
  const [phone, setPhone] = useState('+27 82 000 0000');

  const save = () => {
    notify('Profile preferences saved for this session.');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Business profile"
        description="Contact details and programme membership for your beneficiary account."
      />
      <section className="rounded-lg border bg-white p-5 space-y-4">
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <dt className="text-sm text-gray-500">Business name</dt>
            <dd className="font-medium text-gray-900">{me.businessName}</dd>
          </div>
          <div>
            <dt className="text-sm text-gray-500">Sector</dt>
            <dd className="font-medium text-gray-900">{me.sector}</dd>
          </div>
          <div>
            <dt className="text-sm text-gray-500">Province</dt>
            <dd className="font-medium text-gray-900">{me.province}</dd>
          </div>
          <div>
            <dt className="text-sm text-gray-500">Active enrolments</dt>
            <dd className="font-medium text-gray-900">{enrollments.length}</dd>
          </div>
        </dl>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField label="Founder / contact" htmlFor="ben-founder">
            <input
              id="ben-founder"
              className="w-full rounded-md border border-gray-300 p-2 text-sm"
              value={founder}
              onChange={(e) => setFounder(e.target.value)}
            />
          </FormField>
          <FormField label="Email" htmlFor="ben-email">
            <input
              id="ben-email"
              type="email"
              className="w-full rounded-md border border-gray-300 p-2 text-sm"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </FormField>
          <FormField label="Phone" htmlFor="ben-phone">
            <input
              id="ben-phone"
              className="w-full rounded-md border border-gray-300 p-2 text-sm"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </FormField>
        </div>
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Password changes and multi-factor authentication are available in the authenticated API portal. This demo
          profile does not claim 2FA is enabled.
        </div>
        <div className="flex flex-wrap gap-2">
          <Button role="beneficiary" onClick={save}>
            Save preferences
          </Button>
          <Button role="beneficiary" variant="secondary" onClick={onLogout}>
            Sign out
          </Button>
        </div>
      </section>
    </div>
  );
}
