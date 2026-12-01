import { useMemo, useState, type FormEvent } from 'react';
import { PageHeader } from '../../common/PageHeader';
import { Button } from '../../common/Button';
import { FormField } from '../../common/FormField';
import { usePlatform } from '../../../contexts/PlatformContext';
import { useMentorScope } from '../../../hooks/useMentorScope';
import { useToast } from '../../../contexts/ToastContext';
import { courses } from '../../../data/courses';
import { todayISO } from '../../../utils/format';

export function TrainingCataloguePage() {
  const { courseAssignments, assignCourse, getCourse, getBeneficiary } = usePlatform();
  const { mentor, enrollments } = useMentorScope();
  const { notify } = useToast();
  const [courseId, setCourseId] = useState(courses[0]?.id || '');
  const [beneficiaryId, setBeneficiaryId] = useState(enrollments[0]?.beneficiaryId || '');
  const [dueDate, setDueDate] = useState(todayISO());
  const [notes, setNotes] = useState('');

  const mine = useMemo(
    () => courseAssignments.filter((a) => a.mentorId === mentor.id),
    [courseAssignments, mentor.id]
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const enrollment = enrollments.find((item) => item.beneficiaryId === beneficiaryId);
    if (!enrollment || !courseId) {
      notify('Select a beneficiary and course before assigning.', 'error');
      return;
    }
    assignCourse({
      courseId,
      beneficiaryId,
      mentorId: mentor.id,
      programmeId: enrollment.programmeId,
      dueDate,
      notes
    });
    notify('Course assigned to beneficiary.');
    setNotes('');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Training hub"
        description="Assign catalogue courses to your beneficiaries and track outstanding learning work."
      />
      <section className="rounded-lg border bg-white p-5">
        <h2 className="font-semibold text-gray-900 mb-4">Assign a course</h2>
        <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField label="Beneficiary" htmlFor="assign-beneficiary">
            <select
              id="assign-beneficiary"
              className="w-full rounded-md border border-gray-300 p-2 text-sm"
              value={beneficiaryId}
              onChange={(e) => setBeneficiaryId(e.target.value)}
              required
            >
              {enrollments.map((enrollment) => (
                <option key={enrollment.id} value={enrollment.beneficiaryId}>
                  {getBeneficiary(enrollment.beneficiaryId)?.businessName || enrollment.beneficiaryId}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Course" htmlFor="assign-course">
            <select
              id="assign-course"
              className="w-full rounded-md border border-gray-300 p-2 text-sm"
              value={courseId}
              onChange={(e) => setCourseId(e.target.value)}
              required
            >
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Due date" htmlFor="assign-due">
            <input
              id="assign-due"
              type="date"
              className="w-full rounded-md border border-gray-300 p-2 text-sm"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Notes" htmlFor="assign-notes">
            <input
              id="assign-notes"
              className="w-full rounded-md border border-gray-300 p-2 text-sm"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional mentor guidance"
            />
          </FormField>
          <div className="md:col-span-2">
            <Button role="mentor" type="submit">
              Assign course
            </Button>
          </div>
        </form>
      </section>
      <section className="rounded-lg border bg-white p-5 space-y-3">
        <h2 className="font-semibold text-gray-900">Assignments you own</h2>
        {mine.length === 0 ? (
          <p className="text-sm text-gray-600">No assignments yet.</p>
        ) : (
          <ul className="divide-y">
            {mine.map((assignment) => (
              <li key={assignment.id} className="py-3 flex flex-col sm:flex-row sm:justify-between gap-2">
                <div>
                  <p className="font-medium text-gray-900">{getCourse(assignment.courseId)?.title}</p>
                  <p className="text-xs text-gray-500">
                    {getBeneficiary(assignment.beneficiaryId)?.businessName} · Due {assignment.dueDate} ·{' '}
                    {assignment.progress}% complete
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
