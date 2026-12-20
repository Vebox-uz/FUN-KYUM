import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import useSWR from 'swr';
import { api } from '../lib/api';
import { ACCEPTED_IMAGE_ATTR, createPreviewUrl, revokePreviewUrl, uploadImage } from '../lib/images';
import { useAuth } from '../state/auth';
import { useI18n } from '../i18n/useI18n';
import type { ApiList, HomeworkAssignment, Quiz, Student, StudentEvent } from '../types';
import { Avatar } from '../components/Media';
import { Icon } from '../components/Icon';
import { Button, EmptyState, PageTitle } from '../components/UI';
import { CustomSelect } from '../components/CustomSelect';

type Tab = 'students' | 'homework';

export default function TeacherPage() {
  const { user } = useAuth();
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>('students');
  const studentsKey = user ? '/teacher/students' : null;
  const assignmentsKey = user ? '/teacher/assignments' : null;
  const { data: studentData, mutate: mutateStudents } = useSWR<{ items: Student[] }>(studentsKey, api.students, { fallbackData: { items: [] } });
  const { data: assignmentData, mutate: mutateAssignments } = useSWR<{ items: HomeworkAssignment[] }>(assignmentsKey, api.assignments, { fallbackData: { items: [] } });
  const students = useMemo(() => studentData?.items ?? [], [studentData]);
  const assignments = useMemo(() => assignmentData?.items ?? [], [assignmentData]);

  const [studentName, setStudentName] = useState('');
  const [studentUsername, setStudentUsername] = useState('');
  const [studentGrade, setStudentGrade] = useState('');
  const [studentNotes, setStudentNotes] = useState('');
  const [studentAvatar, setStudentAvatar] = useState('');
  const [studentBusy, setStudentBusy] = useState(false);
  const [studentError, setStudentError] = useState('');
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [activity, setActivity] = useState<StudentEvent[] | null>(null);
  const [activityBusy, setActivityBusy] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);

  const resetStudentForm = () => {
    setStudentName('');
    setStudentUsername('');
    setStudentGrade('');
    setStudentNotes('');
    setStudentAvatar('');
    setEditingStudent(null);
    setStudentError('');
  };

  const submitStudent = async (event: FormEvent) => {
    event.preventDefault();
    if (studentBusy) return;
    setStudentError('');
    setStudentBusy(true);
    try {
      const payload = {
        displayName: studentName.trim(),
        username: studentUsername.trim() || undefined,
        avatarUrl: studentAvatar.trim() || undefined,
        grade: studentGrade.trim(),
        notes: studentNotes.trim()
      };
      if (editingStudent) {
        await api.updateStudent(editingStudent.id, payload);
      } else {
        await api.createStudent(payload);
      }
      await mutateStudents();
      resetStudentForm();
    } catch (cause) {
      setStudentError(cause instanceof Error ? cause.message : t('Could not save this student.'));
    } finally {
      setStudentBusy(false);
    }
  };

  const editStudent = (student: Student) => {
    setEditingStudent(student);
    setStudentName(student.displayName);
    setStudentUsername(student.username ?? '');
    setStudentGrade(student.grade ?? '');
    setStudentNotes(student.notes ?? '');
    setStudentAvatar(student.avatarUrl ?? '');
    setStudentError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const removeStudent = async (student: Student) => {
    if (!window.confirm(t('Remove {name} from your class list?', { name: student.displayName }))) return;
    try {
      await api.deleteStudent(student.id);
      await mutateStudents();
      if (selectedStudent?.id === student.id) { setSelectedStudent(null); setActivity(null); }
    } catch (cause) {
      setStudentError(cause instanceof Error ? cause.message : t('Could not remove this student.'));
    }
  };

  const uploadStudentAvatar = async (file: File | undefined) => {
    if (!file) return;
    const preview = createPreviewUrl(file);
    if (preview) setStudentAvatar(preview);
    try {
      const uploaded = await uploadImage(file, 'avatar');
      setStudentAvatar(uploaded.url);
    } catch (cause) {
      revokePreviewUrl(preview);
      setStudentAvatar('');
      setStudentError(cause instanceof Error ? cause.message : t('Could not upload that image.'));
    } finally {
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  };

  const openActivity = async (student: Student) => {
    setSelectedStudent(student);
    setActivity(null);
    setActivityBusy(true);
    try {
      const result = await api.studentActivity(student.id, 30);
      setActivity(result.items);
    } catch (cause) {
      setActivity([]);
      setStudentError(cause instanceof Error ? cause.message : t('Could not load this activity.'));
    } finally {
      setActivityBusy(false);
    }
  };

  return (
    <section className="teacher-page">
      <PageTitle
        eyebrow={t('TEACHER WORKSPACE')}
        title={t('Your class, in one place.')}
        description={t('Create students, review their last 30 days of activity, and assign homework with live completion tracking.')}
        action={<Link to="/create"><Button variant="secondary"><Icon name="plus" size={16} /> {t('Make a quiz')}</Button></Link>}
      />
      <div className="teacher-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'students'} onClick={() => setTab('students')}>
          <Icon name="users" size={17} /> {t('Students')} <span>{students.length}</span>
        </button>
        <button role="tab" aria-selected={tab === 'homework'} onClick={() => setTab('homework')}>
          <Icon name="book" size={17} /> {t('Homework')} <span>{assignments.length}</span>
        </button>
      </div>

      {tab === 'students' && (
        <div className="teacher-layout">
          <div className="teacher-column">
            <form className="settings-card teacher-student-form" onSubmit={(event) => void submitStudent(event)}>
              <div className="teacher-card-head">
                <span className="eyebrow">{editingStudent ? t('EDIT STUDENT') : t('NEW STUDENT')}</span>
                <h2>{editingStudent ? t('Update {name}', { name: editingStudent.displayName }) : t('Add a student')}</h2>
              </div>
              <div className="teacher-avatar-row">
                <Avatar name={studentName || 'S'} src={studentAvatar || undefined} className="teacher-avatar-preview" />
                <div>
                  <input
                    ref={avatarInputRef}
                    id="student-avatar-input"
                    type="file"
                    accept={ACCEPTED_IMAGE_ATTR}
                    className="sr-only-input"
                    aria-label={t('Upload student photo')}
                    onChange={(event) => void uploadStudentAvatar(event.target.files?.[0])}
                  />
                  <label htmlFor="student-avatar-input" className="button button-secondary">
                    <Icon name="camera" size={16} /> {t('Upload photo')}
                  </label>
                  {studentAvatar && (
                    <Button type="button" variant="quiet" onClick={() => setStudentAvatar('')}><Icon name="trash" size={15} /> {t('Remove photo')}</Button>
                  )}
                </div>
              </div>
              <label>{t('Student name')}<input value={studentName} onChange={(event) => setStudentName(event.target.value)} maxLength={60} required placeholder={t('e.g. Ali Karimov')} /></label>
              <div className="two-col-fields">
                <label>{t('Username (optional)')}<input value={studentUsername} onChange={(event) => setStudentUsername(event.target.value)} maxLength={40} placeholder={t('ali.karimov')} /></label>
                <label>{t('Class or grade (optional)')}<input value={studentGrade} onChange={(event) => setStudentGrade(event.target.value)} maxLength={40} placeholder={t('9B')} /></label>
              </div>
              <label>{t('Notes (optional)')}<textarea value={studentNotes} onChange={(event) => setStudentNotes(event.target.value)} maxLength={400} rows={2} placeholder={t('Anything you want to remember')} /></label>
              {studentError && <p className="form-error" role="alert">{studentError}</p>}
              <div className="form-actions-row">
                <Button disabled={studentBusy || studentName.trim().length < 2}>{studentBusy ? t('Saving…') : editingStudent ? t('Save changes') : t('Add student')}</Button>
                {(editingStudent || studentName) && <Button type="button" variant="quiet" onClick={resetStudentForm}>{t('Cancel')}</Button>}
              </div>
            </form>

            {selectedStudent && (
              <section className="settings-card teacher-activity-card" aria-live="polite">
                <div className="teacher-card-head">
                  <span className="eyebrow">{t('LAST 30 DAYS')}</span>
                  <h2>{selectedStudent.displayName}</h2>
                </div>
                {activityBusy && <p className="field-hint">{t('Loading activity…')}</p>}
                {!activityBusy && activity && activity.length === 0 && <p className="field-hint">{t('No activity recorded in the last 30 days yet.')}</p>}
                {!activityBusy && activity && activity.length > 0 && (
                  <ol className="activity-timeline">
                    {activity.map((event) => (
                      <li key={event.id}>
                        <span className="activity-dot" />
                        <div>
                          <strong>{event.summary || t('Activity')}</strong>
                          <span>{new Date(event.createdAt).toLocaleString()}</span>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            )}
          </div>

          <div className="teacher-column">
            {students.length === 0 ? (
              <EmptyState title={t('No students yet.')}>{t('Add your first student with the form on the left. You can upload a photo and a username too.')}</EmptyState>
            ) : (
              <ul className="student-list">
                {students.map((student) => (
                  <li key={student.id} className="student-row">
                    <Avatar name={student.displayName} src={student.avatarUrl ?? undefined} className="student-avatar" />
                    <div className="student-info">
                      <strong>{student.displayName}</strong>
                      <span>
                        {[student.username ? `@${student.username}` : null, student.grade, student.lastActivityAt ? t('Active {when}', { when: new Date(student.lastActivityAt).toLocaleDateString() }) : t('No activity yet')]
                          .filter(Boolean).join(' · ')}
                      </span>
                    </div>
                    <div className="student-metrics" aria-label={t('Student summary')}>
                      <span>{student.assignmentCount ?? 0} {t('assigned')}</span>
                      <span>{student.completedCount ?? 0} {t('done')}</span>
                    </div>
                    <div className="student-actions">
                      <Button type="button" variant="quiet" onClick={() => void openActivity(student)}><Icon name="clock" size={15} /> {t('History')}</Button>
                      <Button type="button" variant="quiet" onClick={() => editStudent(student)}><Icon name="edit" size={15} /> {t('Edit')}</Button>
                      <Button type="button" variant="quiet" onClick={() => void removeStudent(student)}><Icon name="trash" size={15} /> {t('Remove')}</Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {tab === 'homework' && (
        <HomeworkPanel students={students} assignments={assignments} mutateAssignments={mutateAssignments} />
      )}
    </section>
  );
}

function HomeworkPanel({ students, assignments, mutateAssignments }: {
  students: Student[];
  assignments: HomeworkAssignment[];
  mutateAssignments: () => Promise<unknown>;
}) {
  const { t } = useI18n();
  const { data: quizData } = useSWR<ApiList<Quiz>>('/me/quizzes/teacher', api.myQuizzes, { fallbackData: { items: [], nextCursor: null } });
  const { data: publicQuizData } = useSWR<ApiList<Quiz>>('/quizzes?limit=100', () => api.quizzes('?limit=100'), { fallbackData: { items: [], nextCursor: null } });
  const quizzes = quizData?.items ?? [];
  const publicQuizzes = (publicQuizData?.items ?? []).filter((quiz) => !quizzes.some((owned) => owned.id === quiz.id));
  const [quizId, setQuizId] = useState('');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);

  const togglePicked = (id: string) => setPicked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (!quizId) { setError(t('Pick a quiz for this homework.')); return; }
    if (picked.length === 0) { setError(t('Pick at least one student.')); return; }
    setBusy(true);
    try {
      await api.createAssignment({
        quizId,
        title: title.trim() || quizzes.find((quiz) => quiz.id === quizId)?.title || t('Homework'),
        instructions: instructions.trim(),
        dueAt: dueAt ? new Date(dueAt).toISOString() : null,
        studentIds: picked
      });
      await mutateAssignments();
      setTitle(''); setInstructions(''); setDueAt(''); setPicked([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not create this homework.'));
    } finally { setBusy(false); }
  };

  return (
    <div className="teacher-layout">
      <form className="settings-card teacher-student-form" onSubmit={(event) => void create(event)}>
        <div className="teacher-card-head">
          <span className="eyebrow">{t('ASSIGN HOMEWORK')}</span>
          <h2>{t('Send a quiz home')}</h2>
        </div>
        <CustomSelect
          label={t('Quiz')}
          value={quizId}
          onChange={setQuizId}
          placeholder={t('Choose a quiz')}
          searchable
          searchPlaceholder={t('Search')}
          options={[
            ...quizzes.map((quiz) => ({ value: quiz.id, label: quiz.title, description: t('My quizzes') })),
            ...publicQuizzes.map((quiz) => ({ value: quiz.id, label: quiz.title, description: t('Public') }))
          ]}
        />

        <label>{t('Assignment title')}<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={90} placeholder={t('e.g. Chapter 4 review')} /></label>
        <label>{t('Instructions (optional)')}<textarea value={instructions} onChange={(event) => setInstructions(event.target.value)} maxLength={500} rows={2} placeholder={t('Read the chapter first, then answer at your own pace.')} /></label>
        <label>{t('Due date (optional)')}<input type="datetime-local" value={dueAt} onChange={(event) => setDueAt(event.target.value)} /></label>
        <fieldset className="student-picker">
          <legend>{t('Assign to')}</legend>
          {students.length === 0 ? <p className="field-hint">{t('Add students first, then come back to assign homework.')}</p> : (
            <div className="student-picker-grid">
              {students.map((student) => (
                <label key={student.id} className={`student-pick ${picked.includes(student.id) ? 'is-picked' : ''}`}>
                  <input type="checkbox" checked={picked.includes(student.id)} onChange={() => togglePicked(student.id)} />
                  <span>{student.displayName}</span>
                </label>
              ))}
            </div>
          )}
        </fieldset>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="form-actions-row">
          <Button disabled={busy || !quizId || picked.length === 0}>{busy ? t('Assigning…') : t('Assign homework')}</Button>
        </div>
      </form>

      <div className="teacher-column">
        {assignments.length === 0 ? (
          <EmptyState title={t('No homework yet.')}>{t('Create an assignment on the left. Students open the share link, pick their name, and their progress appears here automatically.')}</EmptyState>
        ) : (
          <ul className="assignment-list">
            {assignments.map((assignment) => (
              <li key={assignment.id} className="assignment-row">
                <div className="assignment-head">
                  <div>
                    <strong>{assignment.title}</strong>
                    <span>{assignment.quizTitle} · {assignment.createdAt ? new Date(assignment.createdAt).toLocaleDateString() : ''}</span>
                  </div>
                  {assignment.dueAt && <span className="due-chip">{t('Due {date}', { date: new Date(assignment.dueAt).toLocaleDateString() })}</span>}
                </div>
                <div className="assignment-progress">
                  <span className="status-pill status-done">{assignment.completedCount ?? 0} {t('done')}</span>
                  <span className="status-pill status-partial">{assignment.inProgressCount ?? 0} {t('in progress')}</span>
                  <span className="status-pill status-idle">{assignment.notStartedCount ?? 0} {t('not started')}</span>
                </div>
                <div className="assignment-actions">
                  <Button type="button" variant="quiet" onClick={() => setDetailId(detailId === assignment.id ? null : assignment.id)}>
                    <Icon name="users" size={15} /> {detailId === assignment.id ? t('Hide students') : t('See students')}
                  </Button>
                  {assignment.shareToken && (
                    <Button type="button" variant="quiet" onClick={() => { void navigator.clipboard?.writeText(`${window.location.origin}/classwork/${assignment.shareToken}`); }}>
                      <Icon name="link" size={15} /> {t('Copy share link')}
                    </Button>
                  )}
                </div>
                {detailId === assignment.id && <AssignmentDetail id={assignment.id} />}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function AssignmentDetail({ id }: { id: string }) {
  const { t } = useI18n();
  const { data } = useSWR(`/teacher/assignments/${id}`, () => api.assignment(id));
  if (!data) return <p className="field-hint">{t('Loading students…')}</p>;
  return (
    <ul className="assignment-students">
      {data.students.map((student) => {
        const label = student.status === 'completed' ? t('Done') : student.status === 'in_progress' ? t('In progress') : t('Not started');
        return (
          <li key={student.studentId} className={`assignment-student status-${student.status}`}>
            <Avatar name={student.displayName} src={student.avatarUrl ?? undefined} className="student-avatar student-avatar-sm" />
            <span>{student.displayName}</span>
            <span className="status-pill">{label}</span>
            {student.status !== 'not_started' && <span className="student-score">{student.correctCount}/{student.totalCount}</span>}
          </li>
        );
      })}
    </ul>
  );
}
