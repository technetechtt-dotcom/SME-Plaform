import { useMemo, useState } from 'react';
import { PageHeader } from '../../common/PageHeader';
import { Button } from '../../common/Button';
import { ProgressBar } from '../../common/ProgressBar';
import { useMentorScope } from '../../../hooks/useMentorScope';
import { usePlatform } from '../../../contexts/PlatformContext';
import { ViewDevelopmentPlanPage } from './ViewDevelopmentPlanPage';

export function DevelopmentPlansLivePage() {
  const { enrollments } = useMentorScope();
  const { getProgramme, getBeneficiary } = usePlatform();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const plans = useMemo(
    () =>
      enrollments.map((enrollment) => {
        const beneficiary = getBeneficiary(enrollment.beneficiaryId);
        const programme = getProgramme(enrollment.programmeId);
        return {
          id: enrollment.id,
          smeName: beneficiary?.businessName || 'Beneficiary',
          programmeName: programme?.name || 'Programme',
          progress: enrollment.progress,
          risk: enrollment.risk,
          milestonesDone: enrollment.milestonesDone,
          jobsCreated: enrollment.jobsCreated,
          revenueGrowth: enrollment.revenueGrowth
        };
      }),
    [enrollments, getBeneficiary, getProgramme]
  );

  if (selectedId) {
    return <ViewDevelopmentPlanPage plan={plans.find(p => p.id === selectedId)} onBack={() => setSelectedId(null)} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Development plans"
        description="Live plans derived from your assigned enrolments. Open a plan to review the structured development workspace."
      />
      {plans.length === 0 ? (
        <p className="rounded-lg border bg-white p-6 text-sm text-gray-600">No assigned beneficiaries yet.</p>
      ) : (
        <ul className="space-y-3">
          {plans.map((plan) => (
            <li key={plan.id} className="rounded-lg border bg-white p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-gray-900">{plan.smeName}</p>
                <p className="text-sm text-gray-500">{plan.programmeName}</p>
                <div className="mt-3 max-w-sm flex items-center gap-3">
                  <ProgressBar value={plan.progress} tone="green" label="Plan progress" />
                  <span className="text-xs font-medium text-gray-700">{plan.progress}%</span>
                </div>
                <p className="text-xs text-gray-500 mt-2">
                  Risk: {plan.risk} · Milestones done: {plan.milestonesDone} · Jobs: {plan.jobsCreated} · Revenue growth:{' '}
                  {plan.revenueGrowth}%
                </p>
              </div>
              <Button role="mentor" onClick={() => setSelectedId(plan.id)}>
                View plan
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
