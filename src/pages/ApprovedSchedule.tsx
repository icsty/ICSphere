import type { Application, Subject } from '../lib/registration';
import { RTU_PROGRAM_NAME } from '../lib/registrationValidation';

export function ApprovedProfile({application,email}:{application:Application;email?:string}) {
    const {personal,academic}=application;
    return <><header className="page-heading"><h1>My profile</h1><p>Your approved registration details.</p></header><dl className="registration-identity">
      <div><dt>Last name</dt><dd>{personal.lastName}</dd></div><div><dt>First name</dt><dd>{personal.firstName}</dd></div><div><dt>Middle name</dt><dd>{personal.middleName || '—'}</dd></div><div><dt>Suffix</dt><dd>{personal.suffix || '—'}</dd></div>
      <div><dt>Google account</dt><dd>{email}</dd></div><div><dt>Student number</dt><dd className="font-mono">{personal.studentNumber}</dd></div><div><dt>Program</dt><dd>{RTU_PROGRAM_NAME}</dd></div><div><dt>School year / semester</dt><dd>{academic.schoolYearSemester}</dd></div><div><dt>Block / section</dt><dd>{academic.section || '—'}</dd></div>
    </dl><a className="text-link" href="/verification">View application status</a></>;
}
const subjectFields = [
    ['schedule', 'Schedule'],
    ['classroom', 'Classroom'],
    ['section', 'Section'],
    ['units', 'Units'],
] as const;

function SubjectName({ subject }: { subject: Subject }) {
    return <>
        <span className="approved-schedule-name">{subject.description}</span>
        <span className="approved-schedule-code font-mono">{subject.code}</span>
    </>;
}

export function ApprovedSchedule({ application, dashboard }: { application: Application; dashboard: boolean }) {
    const { academic } = application;

    return <div className="approved-schedule">
        <header className="page-heading approved-schedule-heading">
            <h1>{dashboard ? 'Your academic schedule' : 'My schedule'}</h1>
            <p>{academic.schoolYearSemester}{academic.section ? ` · ${academic.section}` : ''} · {academic.totalUnits} units</p>
        </header>
        {academic.subjects.length > 0 ? <>
            <p className="approved-schedule-note">Schedule and classroom details are shown as submitted in your approved registration.</p>
            <div key={dashboard ? 'dashboard' : 'schedule'} className="table-scroll approved-schedule-scroll" role="region" aria-label="Enrolled subjects" tabIndex={0}>
                <table className="approved-schedule-table">
                    <thead><tr>
                        <th scope="col">Subject</th>
                        {subjectFields.map(([field, label]) => <th key={field} scope="col">{label}</th>)}
                    </tr></thead>
                    <tbody>{academic.subjects.map((subject, index) => <tr key={index}>
                        <th scope="row"><SubjectName subject={subject} /></th>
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
                    </li>)}
                </ul>
            </div>
        </> : <p className="approved-schedule-note">No enrolled subjects were found in your approved registration.</p>}
    </div>;
}
