import type { Application, Subject } from '../lib/registration';
import RecordedMeetings from '../components/RecordedMeetings';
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

export function ApprovedSchedule({ application }: { application: Application }) {
    const { academic } = application;

    return <div className="approved-schedule">
        <header className="page-heading approved-schedule-heading">
            <h1>My schedule</h1>
            <p>{academic.schoolYearSemester}{academic.section ? ` · ${academic.section}` : ''} · {academic.subjects.length} {academic.subjects.length === 1 ? 'subject' : 'subjects'} · {academic.totalUnits} units</p>
        </header>
        {academic.subjects.length > 0 ? <>
            <p className="approved-schedule-note">Schedule and classroom details are shown as submitted in your approved registration.</p>
            <div className="table-scroll approved-schedule-scroll" role="region" aria-label="Enrolled subjects" tabIndex={0}>
                <table className="approved-schedule-table">
                    <thead><tr>
                        <th scope="col">Subject</th>
                        <th scope="col">Meeting details</th>
                        {subjectFields.map(([field, label]) => <th key={field} scope="col">{label}</th>)}
                    </tr></thead>
                    <tbody>{academic.subjects.map((subject, index) => <tr key={index}>
                        <th scope="row"><SubjectName subject={subject} /></th>
                        <td><RecordedMeetings subject={subject} /></td>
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
                        <RecordedMeetings subject={subject} />
                    </li>)}
                </ul>
            </div>
        </> : <p className="approved-schedule-note">No enrolled subjects were found in your approved registration.</p>}
    </div>;
}
