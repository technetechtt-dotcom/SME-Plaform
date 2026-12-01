import { PageHeader } from '../../common/PageHeader';
import { ProgressBar } from '../../common/ProgressBar';
import { StatusBadge } from '../../common/StatusBadge';
import { useMentorScope } from '../../../hooks/useMentorScope';
import { usePlatform } from '../../../contexts/PlatformContext';

export function ProgressTrackingLivePage() {
  const { enrollments, tasks, sessions } = useMentorScope();
  const { getProgramme, getBeneficiary } = usePlatform();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Progress tracking"
        description="Enrolment progress, open tasks and completed sessions for your assigned beneficiaries."
      />
      {enrollments.length === 0 ? (
        <p className="rounded-lg border bg-white p-6 text-sm text-gray-600">No assigned beneficiaries yet.</p>
      ) : (
        <ul className="space-y-4">
          {enrollments.map((enrollment) => {
            const beneficiary = getBeneficiary(enrollment.beneficiaryId);
            const programme = getProgramme(enrollment.programmeId);
            const openTasks = tasks.filter(
              (task) =>
                task.beneficiaryId === enrollment.beneficiaryId &&
                (task.status === 'Assigned' || task.status === 'Returned' || task.status === 'Overdue' || task.status === 'Submitted')
            ).length;
            const completedSessions = sessions.filter(
              (session) => session.beneficiaryId === enrollment.beneficiaryId && session.status === 'Completed'
            ).length;
            return (
              <li key={enrollment.id} className="rounded-lg border bg-white p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-gray-900">{beneficiary?.businessName}</p>
                    <p className="text-sm text-gray-500">{programme?.name}</p>
                  </div>
                  <StatusBadge status={enrollment.risk} />
                </div>
                <div className="flex items-center gap-3 max-w-md">
                  <ProgressBar value={enrollment.progress} tone="green" label="Progress" />
                  <span className="text-sm font-medium text-gray-700">{enrollment.progress}%</span>
                </div>
                <p className="text-xs text-gray-500">
                  Open tasks: {openTasks} · Completed sessions: {completedSessions} · Milestones done:{' '}
                  {enrollment.milestonesDone} · Jobs created: {enrollment.jobsCreated} · Revenue growth:{' '}
                  {enrollment.revenueGrowth}%
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
