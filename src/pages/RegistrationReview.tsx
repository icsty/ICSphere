import { useEffect, useId, useRef, useState } from 'react';
import type { AuthState } from '../hooks/useAuth';
import { registrationRequest, validateAcademic, type AcademicDetails, type Application, type AccountStatus, type Subject } from '../lib/registration';
import { RTU_PROGRAM_CODE } from '../lib/registrationValidation';
import type { Extracted } from '../lib/scanner/registrationForm';

const emptySubject: Subject = { code: '', description: '', units: '', section: '', schedule: '', classroom: '' };
const emptyAcademic: AcademicDetails = { schoolYearSemester: '', courseNumber: '', section: '', totalUnits: '', subjects: [emptySubject] };
const academicFields = { schoolYearSemester: 'School year and semester', courseNumber: 'Course number', section: 'Block or section', totalUnits: 'Total units' } as const;
const subjectFields = { code: 'Subject code', description: 'Description', units: 'Units', section: 'Section', schedule: 'Schedule', classroom: 'Classroom' } as const;

function ReviewField({ label, value, readings = [], needsReview = false, maxLength, onChange }: {
    label: string; value: string; readings?: string[]; needsReview?: boolean; maxLength?: number; onChange: (value: string) => void;
}) {
    const id = useId();
    const [editing, setEditing] = useState(false);
    const canEdit = editing || needsReview || !value;
    return <div className="scanner-edit-field">
        <label htmlFor={id}>{label}</label>
        <input id={id} value={value} readOnly={!canEdit} maxLength={maxLength} aria-describedby={readings.length ? `${id}-ocr` : undefined}
            onChange={event => { setEditing(true); onChange(event.target.value); }}/>
        {!canEdit && <button type="button" className="text-button" onClick={() => { setEditing(true); document.getElementById(id)?.focus(); }}>Correct {label.toLowerCase()}</button>}
        {readings.length > 0 && <details id={`${id}-ocr`} className="scanner-caption"><summary>OCR readings</summary><ul>{readings.map((reading, index) => <li key={index}>{reading}</li>)}</ul></details>}
    </div>;
}

function OriginalPhoto({ photo }: { photo: Blob }) {
    const image = useRef<HTMLImageElement>(null);
    const [zoomed, setZoomed] = useState(false);
    useEffect(() => {
        const element = image.current;
        if (!element) return;
        const url = URL.createObjectURL(photo);
        element.src = url;
        return () => { element.removeAttribute('src'); URL.revokeObjectURL(url); };
    }, [photo]);
    return <aside className="registration-review-document" aria-label="Original form">
        <button type="button" className="text-button" onClick={() => setZoomed(value => !value)}>{zoomed ? 'Fit form to panel' : 'Zoom in on form'}</button>
        <div className="registration-review-photo" data-zoomed={zoomed || undefined} role="region" aria-label="Scrollable registration form" tabIndex={0}>
            <img ref={image} alt="Original submitted registration form" />
        </div>
    </aside>;
}

function subjectReadings(subject: Extracted['subjects'][number] | undefined, key: keyof Subject) {
    if (!subject) return [];
    if (key === 'schedule' || key === 'classroom') return subject.meetings.flatMap((meeting, index) => {
        const raw = key === 'schedule' ? meeting.scheduleReadings.map(reading => reading.rawText) : [meeting.classroom.rawText];
        const status = key === 'schedule' ? meeting.scheduleStatus : meeting.classroomStatus;
        const label = status === 'pending' ? 'Schedule pending' : status === 'unassigned' ? 'Classroom unassigned' : status === 'review' ? 'Needs review' : '';
        const readings = [...new Set(raw)].filter(Boolean);
        return (readings.length ? readings : ['No readable text']).map(reading => `Meeting ${index + 1} · ${[label, reading].filter(Boolean).join(' · ')}`);
    });
    return subject[key].rawText ? [subject[key].rawText] : [];
}

export default function RegistrationReview({ auth }: {
    auth: AuthState;
}) {
    const token = auth.session?.access_token || '';
    const [status, setStatus] = useState<AccountStatus>('pending');
    const [applications, setApplications] = useState<Application[]>([]);
    const [selected, setSelected] = useState<Application | null>(null);
    const [documentUrl, setDocumentUrl] = useState('');
    const [reason, setReason] = useState('');
    const [corStudentNumber, setCorStudentNumber] = useState('');
    const [corProgramCode, setCorProgramCode] = useState('');
    const [academic, setAcademic] = useState(emptyAcademic);
    const [photo, setPhoto] = useState<Blob | null>(null);
    const [extracted, setExtracted] = useState<Extracted | null>(null);
    const [autoFill, setAutoFill] = useState<'loading-photo' | 'reading' | 'filled' | 'unreadable' | null>(null);
    const [autoFillError, setAutoFillError] = useState('');
    const opening = useRef<AbortController | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [revision, setRevision] = useState(0);
    const [offset, setOffset] = useState(0);
    const [more, setMore] = useState(false);
    /* oxlint-disable react/set-state-in-effect -- Synchronize selection and loading with a new server queue query. */
    useEffect(() => {
        // Synchronize loading/selection with a new remote queue query.
        const controller = new AbortController();
        setBusy(true);
        setError('');
        setApplications([]);
        setSelected(null);
        setDocumentUrl('');
        setPhoto(null);
        setExtracted(null);
        registrationRequest<{
            applications: Application[];
            more: boolean;
        }>(token, { action: 'queue', status, offset }, controller.signal).then(result => { setApplications(result.applications); setMore(result.more); }).catch(failure => { if (!controller.signal.aborted)
            setError(failure instanceof Error ? failure.message : 'Applications could not be loaded.'); }).finally(() => { if (!controller.signal.aborted)
            setBusy(false); });
        return () => { controller.abort(); opening.current?.abort(); };
    }, [token, status, offset, revision]);
    /* oxlint-enable react/set-state-in-effect */
    async function open(id: string) {
        opening.current?.abort();
        const controller = new AbortController();
        opening.current = controller;
        const signal = controller.signal;
        setBusy(true);
        setError('');
        setSelected(null);
        setDocumentUrl('');
        setReason('');
        setAutoFill(null);
        setAutoFillError('');
        setCorStudentNumber('');
        setCorProgramCode('');
        setAcademic(emptyAcademic);
        setPhoto(null);
        setExtracted(null);
        try {
            const { application, documentUrl } = await registrationRequest<{
                application: Application;
                documentUrl: string;
            }>(token, { action: 'detail', id }, signal);
            if (signal.aborted) return;
            setSelected(application);
            setDocumentUrl(documentUrl);
            if (!application.manual_submission_id || application.status !== 'pending') return;
            setAutoFill('loading-photo');
            try {
                const { readReviewPhoto } = await import('../lib/scanner/reviewPhoto');
                const draft = await readReviewPhoto(token, application, signal, original => { setPhoto(original); setAutoFill('reading'); });
                if (signal.aborted) return;
                setCorStudentNumber(draft.corStudentNumber);
                setCorProgramCode(draft.corProgramCode);
                setAcademic({ ...draft.academic, subjects: draft.academic.subjects.length ? draft.academic.subjects : [emptySubject] });
                setExtracted(draft.extracted);
                setAutoFill('filled');
            } catch (failure) {
                if (!signal.aborted) {
                    setAutoFill('unreadable');
                    setAutoFillError(failure instanceof DOMException && failure.name === 'TimeoutError'
                        ? 'Reading the photo took too long.' : 'The photo could not be read automatically.');
                }
            }
        } catch (failure) {
            if (!signal.aborted) setError(failure instanceof Error ? failure.message : 'Application could not be opened.');
        } finally {
            if (!signal.aborted) setBusy(false);
            if (opening.current === controller) opening.current = null;
        }
    }
    async function review(decision: 'approved' | 'rejected' | 'deactivated') {
        if (!selected || busy)
            return;
        const manualApproval = Boolean(selected.manual_submission_id && decision === 'approved');
        if (manualApproval && approvalIssue) return;
        if (decision !== 'approved' && reason.trim().length < 5) {
            setError('Provide a clear reason for this decision.');
            return;
        }
        setBusy(true);
        setError('');
        try {
            const evidence = manualApproval ? { corStudentNumber, corProgramCode, academic, confirmedAgainstForm: true } : {};
            await registrationRequest(token, { action: 'review', id: selected.id, version: selected.version, decision, reason, ...evidence });
            setSelected(null);
            setDocumentUrl('');
            setPhoto(null);
            setExtracted(null);
            setRevision(value => value + 1);
        }
        catch (failure) {
            setError(failure instanceof Error ? failure.message : 'The decision could not be saved.');
        }
        finally {
            setBusy(false);
        }
    }
    const manualPending = Boolean(selected?.manual_submission_id && selected.status === 'pending');
    const scanning = autoFill === 'loading-photo' || autoFill === 'reading';
    const academicOcr = { schoolYearSemester: extracted?.term, courseNumber: extracted?.courseNumber,
        section: extracted?.blockSection, totalUnits: extracted?.totalUnits };
    let approvalIssue = '';
    if (manualPending && !scanning) {
        if (corStudentNumber.trim() !== selected?.personal.studentNumber) {
            approvalIssue = corStudentNumber.trim() ? 'The student number on the COR must match the applicant’s student number.' : 'The student number on the COR is missing.';
        } else if (corProgramCode.trim().toUpperCase() !== RTU_PROGRAM_CODE) {
            approvalIssue = corProgramCode.trim() ? `The program code on the COR must be ${RTU_PROGRAM_CODE}.` : 'The program code on the COR is missing.';
        } else {
            try { validateAcademic(academic); }
            catch (failure) { approvalIssue = failure instanceof Error ? failure.message : 'Check the academic details.'; }
        }
    }
    return <><header className="applicant-heading"><h1>Review student applications</h1><p>Compare the original form with the submitted details before deciding.</p></header>
    <div className="registration-review-toolbar"><label>Application status<select value={status} disabled={busy} onChange={event => { setStatus(event.target.value as AccountStatus); setOffset(0); }}>{(['pending', 'approved', 'rejected', 'deactivated'] as const).map(value => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}</select></label><button className="secondary-button" disabled={busy} onClick={() => setRevision(value => value + 1)}>Refresh applications</button></div>
    {error && <p role="alert" className="registration-feedback">{error}</p>}{busy && !scanning && <p role="status">Loading…</p>}
    <ul className="registration-review-list">{applications.map(application => <li key={application.id}><div><strong>{application.personal.lastName}, {application.personal.firstName}</strong><p className="font-mono">{application.personal.studentNumber}</p><span className="muted">Submitted {new Date(application.submitted_at).toLocaleString()}</span></div><button className="secondary-button" disabled={busy} onClick={() => void open(application.id)}>Review application</button></li>)}</ul>
    {!busy && !error && applications.length === 0 && <p>No {status} applications.</p>}
    <div className="registration-actions"><button className="text-button" disabled={busy || offset === 0} onClick={() => setOffset(value => Math.max(0, value - 50))}>Previous page</button><button className="text-button" disabled={busy || !more} onClick={() => setOffset(value => value + 50)}>Next page</button></div>
    {selected && <section className="registration-panel" aria-labelledby="review-heading"><h2 id="review-heading">{selected.personal.lastName}, {selected.personal.firstName} {selected.personal.middleName} {selected.personal.suffix}</h2><p className="font-mono">{selected.personal.studentNumber}</p><p>Status: {selected.status}</p><a className="secondary-button" href={documentUrl} target="_blank" rel="noopener noreferrer">Open original registration form</a><p className="muted">Document links expire after two minutes. Reopen this application to refresh the link.</p>
      {manualPending && scanning && <p role="status">{autoFill === 'loading-photo' ? 'Loading the saved registration photo…' : 'Reading the photo. The review fields will appear when the scan finishes.'}</p>}
      {manualPending && <div className="registration-review-comparison">
        {photo && <OriginalPhoto photo={photo} />}
        {!scanning && <div>
        {autoFill === 'unreadable' && <div className="registration-feedback">
          <p role="status">{autoFillError}</p>
          <button type="button" className="secondary-button" disabled={busy} onClick={() => void open(selected.id)}>Retry auto-fill</button>
        </div>}
        {autoFill === 'filled' && <p role="status">Scanned details are filled in. Compare them with the original form.</p>}
        <fieldset disabled={busy} className="registration-reason">
        <legend>Verify and record the COR details</legend>
        <p className="muted">Approval requires the printed student number to match the account and the program code to match {RTU_PROGRAM_CODE}.</p>
        <div className="registration-name-grid">
          <ReviewField label="Student number on the COR" value={corStudentNumber} maxLength={11} onChange={setCorStudentNumber}
            readings={extracted?.studentNumber?.rawText ? [extracted.studentNumber.rawText] : []}/>
          <ReviewField label="Program code on the COR" value={corProgramCode} maxLength={40} onChange={setCorProgramCode}
            readings={extracted?.program?.rawText ? [extracted.program.rawText] : []}/>
          {(Object.keys(academicFields) as (keyof typeof academicFields)[]).map(key => <ReviewField key={key} label={academicFields[key]} value={academic[key]}
            readings={academicOcr[key]?.rawText ? [academicOcr[key].rawText] : []}
            onChange={value => setAcademic(previous => ({ ...previous, [key]: value }))}/>)}
        </div>
        {academic.subjects.map((subject, index) => {
          const source = extracted?.subjects[index];
          const hasMultiple = (source?.meetings.length ?? 0) > 1;
          return <fieldset key={index} className="registration-name-grid">
            <legend>{subject.code || `Subject ${index + 1}`}</legend>
            {hasMultiple && <p className="scanner-caption col-span-full">Keep schedule and classroom entries in the printed order, separated by semicolons.</p>}
            {(Object.keys(subjectFields) as (keyof Subject)[]).map(key => {
              const needsReview = key === 'schedule' || key === 'classroom' ? source?.meetings.some(meeting => meeting.review.includes(key)) : false;
              return <ReviewField key={key} label={subjectFields[key]} value={subject[key]} needsReview={needsReview}
                readings={subjectReadings(source, key)} onChange={value => {
                  setAcademic(previous => ({ ...previous, subjects: previous.subjects.map((row, rowIndex) => rowIndex === index ? { ...row, [key]: value } : row) }));
                }}/>;
            })}
          </fieldset>;
        })}
        <div className="registration-actions">
          <button type="button" className="secondary-button" disabled={academic.subjects.length === 40} onClick={() => setAcademic(previous => ({ ...previous, subjects: [...previous.subjects, emptySubject] }))}>Add subject</button>
          <button type="button" className="text-button" disabled={academic.subjects.length === 1} onClick={() => {
            const count = academic.subjects.length - 1;
            setAcademic(previous => ({ ...previous, subjects: previous.subjects.slice(0, count) }));
            setExtracted(previous => previous && { ...previous, subjects: previous.subjects.slice(0, count) });
          }}>Remove last subject</button>
        </div>
        </fieldset>
        </div>}
      </div>}
      {selected.academic.subjects?.length > 0 && <><h3>Academic details</h3><p>{selected.academic.schoolYearSemester} · {selected.academic.section} · {selected.academic.totalUnits} units</p><div className="table-scroll"><table><thead><tr><th>Subject</th><th>Units</th><th>Section</th><th>Schedule</th><th>Classroom</th></tr></thead><tbody>{selected.academic.subjects.map((subject, index) => <tr key={index}><th scope="row">{subject.code}<br />{subject.description}</th><td>{subject.units}</td><td>{subject.section}</td><td>{subject.schedule}</td><td>{subject.classroom}</td></tr>)}</tbody></table></div></>}
      {Object.keys(selected.original).length > 0 && <details className="registration-original"><summary>{selected.manual_submission_id ? 'Recorded COR verification' : 'Original submitted document data'}</summary><pre>{JSON.stringify(selected.original, null, 2)}</pre></details>}
      {(selected.status === 'pending' || selected.status === 'approved') && <>
        {!scanning && <label className="registration-reason">Decision reason{selected.status === 'pending' && <span className="muted">Required when rejecting</span>}
          <textarea rows={3} value={reason} maxLength={1000} disabled={busy} onChange={event => setReason(event.target.value)}/>
        </label>}
        {manualPending && <p id="review-approval-note" role="status" className={approvalIssue ? 'registration-feedback' : 'muted'}>
          {scanning ? 'Approval is available after the form scan finishes.' : approvalIssue || 'By approving, you confirm that the details match the original registration form.'}
        </p>}
        <div className="registration-actions">
          {selected.status === 'pending' ? <>
            <button className="secondary-button" disabled={busy} onClick={() => void review('rejected')}>Reject application</button>
            <button className="primary-button" disabled={busy || Boolean(approvalIssue)} aria-describedby={manualPending ? 'review-approval-note' : undefined}
              onClick={() => void review('approved')}>Approve student account</button>
          </> : <button className="secondary-button" disabled={busy} onClick={() => void review('deactivated')}>Deactivate student account</button>}
        </div>
      </>}
      {selected.review_reason && <p>Decision reason: {selected.review_reason}</p>}
    </section>}
  </>;
}
