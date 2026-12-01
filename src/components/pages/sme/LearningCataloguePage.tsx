import { useMemo, useState } from 'react';
import { BookOpenIcon, PlayIcon } from 'lucide-react';
import { PageHeader } from '../../common/PageHeader';
import { Button } from '../../common/Button';
import { ProgressBar } from '../../common/ProgressBar';
import { usePlatform } from '../../../contexts/PlatformContext';
import { useBeneficiaryScope } from '../../../hooks/useBeneficiaryScope';
import { useToast } from '../../../contexts/ToastContext';
import { courses } from '../../../data/courses';

export function LearningCataloguePage() {
  const { courseAssignments, getCourse } = usePlatform();
  const { me } = useBeneficiaryScope();
  const { notify } = useToast();
  const [filter, setFilter] = useState('all');

  const mine = useMemo(
    () => courseAssignments.filter((a) => a.beneficiaryId === me.id),
    [courseAssignments, me.id]
  );

  const catalogue = filter === 'all' ? courses : courses.filter((c) => c.category === filter);
  const categories = ['all', ...Array.from(new Set(courses.map((c) => c.category)))];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Learning hub"
        description="Assigned courses and the shared catalogue used by your programme mentors."
      />
      <section className="rounded-lg border bg-white p-5 space-y-4">
        <h2 className="font-semibold text-gray-900">My assignments</h2>
        {mine.length === 0 ? (
          <p className="text-sm text-gray-600">No courses assigned yet. Browse the catalogue below while you wait.</p>
        ) : (
          <ul className="divide-y">
            {mine.map((assignment) => {
              const course = getCourse(assignment.courseId);
              return (
                <li key={assignment.id} className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <p className="font-medium text-gray-900">{course?.title || 'Course'}</p>
                    <p className="text-xs text-gray-500">
                      Due {assignment.dueDate} · {assignment.notes || 'No mentor notes'}
                    </p>
                    <div className="mt-2 max-w-xs">
                      <ProgressBar value={assignment.progress} tone="blue" label="Course progress" />
                    </div>
                  </div>
                  <Button
                    role="beneficiary"
                    size="sm"
                    onClick={() => notify(`Opened “${course?.title || 'course'}” — module player connects in the next release.`)}
                  >
                    <PlayIcon className="w-4 h-4" /> Continue
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className="rounded-lg border bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold text-gray-900">Catalogue</h2>
          <div className="flex flex-wrap gap-2">
            {categories.map((category) => (
              <button
                key={category}
                type="button"
                onClick={() => setFilter(category)}
                className={`rounded-full px-3 py-1 text-xs font-medium capitalize ${
                  filter === category ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700'
                }`}
              >
                {category}
              </button>
            ))}
          </div>
        </div>
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {catalogue.map((course) => (
            <li key={course.id} className="rounded-lg border border-gray-200 p-4">
              <div className="flex items-start gap-3">
                <span className="rounded-full bg-blue-50 p-2">
                  <BookOpenIcon className="w-5 h-5 text-blue-700" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="font-medium text-gray-900">{course.title}</p>
                  <p className="text-xs text-gray-500 mt-1">
                    {course.category} · {course.level} · {course.duration}
                  </p>
                  <p className="text-sm text-gray-600 mt-2">{course.description}</p>
                  <p className="text-xs text-gray-500 mt-2">{course.modules.length} modules · Rating {course.rating}</p>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
