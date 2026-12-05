import type { Application, Subject } from '../lib/registration';
import RecordedMeetings from '../components/RecordedMeetings';
import { useEffect, useState, type FormEvent } from 'react';
import { usePortalData } from '../hooks/usePortalData';
import { portalApi } from '../lib/portalApi';
import { overlappingCourses, upcomingMeetings, type ScheduleState } from '../lib/studentSchedule';
import { ReminderSettings, type ReminderPreferences } from '../components/ReminderSettings';
const subjectFields = [
    ['section', 'Section'],
    ['units', 'Units'],
] as const;

function SubjectName({ subject }: { subject: Subject }) {
    return <>
        <span className="approved-schedule-name">{subject.description}</span>
        <span className="approved-schedule-code font-mono">{subject.code}</span>
    </>;
}

export function ApprovedSchedule({ application, token }: { application: Application; token?: string }) {
    const { academic } = application;
    const saved = usePortalData<ScheduleState>('schedule', token);
    const [edit, setEdit] = useState<{ index: number; schedule: string; classroom: string; acknowledged: boolean; reset?: boolean }>();
    const [busy, setBusy] = useState(false);
    const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
    const corrections = saved.data?.corrections ?? {};
    const conflicts = edit ? overlappingCourses(academic.subjects, {
        ...corrections, [edit.index]: { schedule: edit.schedule, classroom: edit.classroom, overlapAcknowledged: false, updatedAt: '' },
    }, edit.index) : [];

    function open(index: number) {
        const effective = corrections[index] ?? academic.subjects[index];
        setEdit({ index, schedule: effective.schedule ?? '', classroom: effective.classroom ?? '', acknowledged: false });
        setFeedback(undefined);
    }

    async function save(event: FormEvent) {
        event.preventDefault();
        if (!token || !edit || !saved.data || busy) return;
        setBusy(true);
        try {
            await portalApi('schedule', token, {
                index: edit.index, schedule: edit.schedule, classroom: edit.classroom,
                revision: saved.data.revision, acknowledgeOverlap: edit.acknowledged, reset: edit.reset,
            });
            setEdit(undefined);
            setFeedback({ text: edit.reset ? 'Original schedule restored.' : 'Schedule correction saved.' });
            saved.reload();
        } catch (failure) {
            setFeedback({ text: failure instanceof Error ? failure.message : 'The correction could not be saved.', error: true });
        } finally { setBusy(false); }
    }

    const meetingDisplay = (subject: Subject, index: number) => <>
        <RecordedMeetings subject={corrections[index] ?? subject} />
        {corrections[index] && <details><summary>View original meetings</summary><RecordedMeetings subject={subject} /></details>}
        {saved.data && <button type="button" className="text-button" onClick={() => open(index)} disabled={busy}>Correct {subject.code}</button>}
    </>;

    return <div className="approved-schedule">
        <header className="page-heading approved-schedule-heading">
            <h1>My schedule</h1>
            <p>{academic.schoolYearSemester}{academic.section ? ` · ${academic.section}` : ''} · {academic.subjects.length} {academic.subjects.length === 1 ? 'subject' : 'subjects'} · {academic.totalUnits} units</p>
        </header>
        {academic.subjects.length > 0 ? <>
            <p className="approved-schedule-note">Your approved registration is the source for this schedule. Personal corrections are saved separately.</p>
            {saved.loading && <p role="status">Checking saved corrections…</p>}
            {saved.error && <p role="alert">{saved.error} <button type="button" className="text-button" onClick={saved.reload}>Retry</button></p>}
            {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
            {edit && <form className="registration-panel" onSubmit={event => void save(event)}>
                <h2>{edit.reset ? 'Restore' : 'Correct'} {academic.subjects[edit.index].code}</h2>
                <fieldset className="registration-name-grid" disabled={busy || edit.reset}>
                    <label>Schedule<input required maxLength={200} value={edit.schedule}
                        onChange={event => setEdit({ ...edit, schedule: event.target.value, acknowledged: false })} /></label>
                    <label>Classrooms<input maxLength={80} value={edit.classroom}
                        onChange={event => setEdit({ ...edit, classroom: event.target.value, acknowledged: false })} /></label>
                </fieldset>
                <p>Enter meeting times as M 9:00a - 10:00a or N/A. Separate multiple meetings and classrooms with semicolons.</p>
                {conflicts.length > 0 && <label className="scanner-edit-confirmation"><input type="checkbox" checked={edit.acknowledged}
                    onChange={event => setEdit({ ...edit, acknowledged: event.target.checked })} /> I acknowledge the overlap with {conflicts.join(', ')}.</label>}
                <div className="registration-actions">
                    <button className="primary-button" disabled={busy || (conflicts.length > 0 && !edit.acknowledged)}>{edit.reset ? 'Confirm restore' : 'Save correction'}</button>
                    {corrections[edit.index] && !edit.reset && <button type="button" className="secondary-button" disabled={busy}
                        onClick={() => {
                            const original = academic.subjects[edit.index];
                            setEdit({ index: edit.index, schedule: original.schedule, classroom: original.classroom, acknowledged: false, reset: true });
                        }}>Restore original</button>}
                    <button type="button" className="text-button" disabled={busy} onClick={() => setEdit(undefined)}>Cancel</button>
                </div>
            </form>}
            <div className="table-scroll approved-schedule-scroll" role="region" aria-label="Enrolled subjects" tabIndex={0}>
                <table className="approved-schedule-table">
                    <thead><tr>
                        <th scope="col">Subject</th>
                        <th scope="col">Meeting details</th>
                        {subjectFields.map(([field, label]) => <th key={field} scope="col">{label}</th>)}
                    </tr></thead>
                    <tbody>{academic.subjects.map((subject, index) => <tr key={index}>
                        <th scope="row"><SubjectName subject={subject} /></th>
                        <td>{meetingDisplay(subject, index)}</td>
                        {subjectFields.map(([field]) => <td key={field}>{subject[field] || '—'}</td>)}
                    </tr>)}</tbody>
                </table>
                <ul className="approved-schedule-list" role="list">
                    {academic.subjects.map((subject, index) => <li key={index}>
                        <SubjectName subject={subject} />
                        <dl>{subjectFields.map(([field, label]) => <div key={field}>
                            <dt>{label}</dt>
                            <dd>{subject[field] || '—'}</dd>
                        </div>)}</dl>
                        {meetingDisplay(subject, index)}
                    </li>)}
                </ul>
            </div>
        </> : <p className="approved-schedule-note">No enrolled subjects were found in your approved registration.</p>}
        {token && <ReminderSettings token={token} />}
    </div>;
}

const meetingDate = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric' });

export function UpcomingClasses({ application, token }: { application: Application; token: string }) {
    const saved = usePortalData<ScheduleState>('schedule', token);
    const reminders = usePortalData<ReminderPreferences>('reminders', token);
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        const interval = window.setInterval(() => setNow(Date.now()), 30000);
        return () => window.clearInterval(interval);
    }, []);
    const next = upcomingMeetings(application.academic.subjects, saved.data?.corrections ?? {}, now).slice(0, 4);
    return <section className="dashboard-upcoming" aria-labelledby="upcoming-classes">
        <div className="section-title-row"><h2 id="upcoming-classes">Upcoming classes</h2><a className="text-link" href="/schedule">My schedule</a></div>
        {saved.loading ? <p role="status">Loading your schedule…</p> : <>
            {saved.error && <p role="alert">Showing your approved schedule while saved corrections are unavailable. <button type="button" className="text-button" onClick={saved.reload}>Retry</button></p>}
            {next.length ? <ul>{next.map(meeting => <li key={`${meeting.index}-${meeting.slot}-${meeting.timestamp}`}>
                <strong>{meeting.subject.description}</strong> <span className="font-mono">{meeting.subject.code}</span>
                {reminders.data?.inApp && meeting.timestamp - now <= reminders.data.leadMinutes * 60000 &&
                    <span className="badge badge--warning">Class soon</span>}
                <p>{meetingDate.format(meeting.timestamp)} · {meeting.time}{meeting.classroom && ` · ${meeting.classroom}`}</p>
            </li>)}</ul> : <p>No timed classes are scheduled this week.</p>}
        </>}
    </section>;
}
