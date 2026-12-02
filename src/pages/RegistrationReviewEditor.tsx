import { useId, useState } from 'react'
import UnassignedMeetingEvidence from '../components/UnassignedMeetingEvidence'
import { emptyReviewMeeting, emptyReviewSubject, meetingFieldLabel, meetingNeedsReview, type MeetingField, type ReviewDraft,
  type ReviewMeeting, type ReviewSubject } from '../lib/registrationMeetings'
import { RTU_PROGRAM_CODE } from '../lib/registrationValidation'
import { classroomState, meetingScheduleCandidates, type Field, type Meeting, type ScanResult } from '../lib/scanner/registrationForm'

const academicFields = { schoolYearSemester: 'School year and semester', courseNumber: 'Course number',
  section: 'Block or section', totalUnits: 'Total units' } as const
const subjectFields = { code: 'Subject code', description: 'Description', units: 'Units', section: 'Section' } as const
const meetingFields = ['schedule', 'classroom'] as const

function ReviewField({ label, value, reading, needsReview = false, maxLength, onChange }: {
  label: string; value: string; reading?: Field; needsReview?: boolean; maxLength?: number; onChange: (value: string) => void
}) {
  const id = useId()
  const [editing, setEditing] = useState(false)
  const canEdit = editing || needsReview || !value
  return <div className="scanner-edit-field">
    <label htmlFor={id}>{label}</label>
    <input id={id} value={value} readOnly={!canEdit} maxLength={maxLength} onChange={event => onChange(event.target.value)} />
    {!canEdit && <button type="button" className="text-button"
      onClick={() => { setEditing(true); document.getElementById(id)?.focus() }}>Correct {label.toLowerCase()}</button>}
    {reading?.rawText && <details className="scanner-caption">
      <summary>OCR reading</summary><span>{reading.rawText}</span>
    </details>}
  </div>
}

function ReadingList({ label, readings }: { label: string; readings: { rawText: string; pass: number }[] }) {
  const passesByText = new Map<string, Set<number>>()
  for (const reading of readings) {
    const passes = passesByText.get(reading.rawText) ?? new Set<number>()
    passes.add(reading.pass)
    passesByText.set(reading.rawText, passes)
  }
  if (!passesByText.size) return null
  return <div>
    <strong>{label}</strong>
    <ul>{[...passesByText].map(([rawText, passes]) => <li key={rawText}>
      {rawText} · {passes.size === 1 ? 'Pass' : 'Passes'} {[...passes].sort((a, b) => a - b).join(', ')}
    </li>)}</ul>
  </div>
}

function MeetingEvidence({ meeting }: { meeting: Meeting }) {
  if (!meeting.scheduleReadings.length && !meeting.classroomReadings.length) return null
  return <details className="scanner-caption">
    <summary>OCR readings</summary>
    <ReadingList label="Schedule" readings={meeting.scheduleReadings} />
    <ReadingList label="Classroom" readings={meeting.classroomReadings} />
  </details>
}

function classroomCandidates(meeting: Meeting) {
  const values = new Map<string, string>()
  for (const { value } of meeting.classroomReadings) {
    const status = classroomState(value)
    if (status === 'review') continue
    const candidate = status === 'unassigned' ? 'N/A' : value
    const key = candidate.toUpperCase().replace(/\s+/g, ' ')
    if (!values.has(key)) values.set(key, candidate)
  }
  return [...values.values()]
}

function MeetingEditor({ meeting, source, index, onChange, onRemove }: {
  meeting: ReviewMeeting; source?: Meeting; index: number; onChange: (meeting: ReviewMeeting) => void; onRemove?: () => void
}) {
  function verify(field: MeetingField, value: string, button: HTMLButtonElement) {
    button.parentElement?.querySelector('input')?.focus()
    onChange({ ...meeting, [field]: value, verified: { ...meeting.verified, [field]: true } })
  }

  return <fieldset className="registration-meeting">
    <legend>Meeting {index + 1}</legend>
    <div className="registration-name-grid">
      {meetingFields.map(field => {
        const label = field === 'schedule' ? 'Schedule' : 'Classroom'
        const needsReview = meetingNeedsReview(meeting, field)
        const formatted = meetingFieldLabel(field, meeting[field])
        const candidates = needsReview && source
          ? field === 'schedule' ? meetingScheduleCandidates(source) : classroomCandidates(source)
          : []
        const status = needsReview
          ? field === 'schedule' && source?.scheduleIssue === 'conflicting' ? 'Schedule readings disagree' : 'Needs review'
          : meeting.verified[field] ? 'Verified' : 'Read from form'
        return <div className="registration-meeting-value" key={field}>
          <ReviewField label={label} value={meeting[field]} needsReview={needsReview} maxLength={field === 'schedule' ? 200 : 80}
            onChange={value => onChange({ ...meeting, [field]: value,
              needsReview: { ...meeting.needsReview, [field]: true }, verified: { ...meeting.verified, [field]: false } })} />
          <p className="scanner-caption">{formatted !== meeting[field] && meeting[field] && <>{formatted} · </>}{status}</p>
          {needsReview && candidates.map(value => <button key={value} type="button" className="text-button"
            onClick={event => verify(field, value, event.currentTarget)}>Use {meetingFieldLabel(field, value)} from the form</button>)}
          {needsReview && meeting[field].trim() && <button type="button" className="text-button"
            onClick={event => verify(field, meeting[field], event.currentTarget)}>Verify {field} against the form</button>}
        </div>
      })}
    </div>
    {source && <MeetingEvidence meeting={source} />}
    {onRemove && <button type="button" className="text-button" onClick={onRemove}>Remove meeting {index + 1}</button>}
  </fieldset>
}

function SubjectEvidence({ subject }: { subject: ScanResult['extracted']['subjects'][number] }) {
  return <li>
    <strong>{subject.code.rawText || subject.code.value}</strong>
    <p>{[subject.description.rawText, subject.units.rawText, subject.section.rawText].filter(Boolean).join(' · ')}</p>
    {subject.meetings.map((meeting, index) => <div key={index}>
      <span>Meeting {index + 1}</span><MeetingEvidence meeting={meeting} />
    </div>)}
  </li>
}

export default function RegistrationReviewEditor({ draft, scan, retryScans, disabled, onChange }: {
  draft: ReviewDraft; scan?: ScanResult; retryScans?: ScanResult[]; disabled: boolean; onChange: (draft: ReviewDraft) => void
}) {
  const extracted = scan?.extracted
  const academic = draft.academic
  const academicOcr = { schoolYearSemester: extracted?.term, courseNumber: extracted?.courseNumber,
    section: extracted?.blockSection, totalUnits: extracted?.totalUnits }
  const removedSubjects = extracted?.subjects.filter((_, index) => !academic.subjects.some(subject => subject.sourceIndex === index)) ?? []
  const changeAcademic = (next: ReviewDraft['academic']) => onChange({ ...draft, academic: next })
  const changeSubject = (index: number, next: ReviewSubject) => changeAcademic({
    ...academic, subjects: academic.subjects.map((subject, i) => i === index ? next : subject),
  })

  return <fieldset className="registration-reason" disabled={disabled}>
    <legend>Verify and record the COR details</legend>
    <p className="muted">Approval requires the printed student number to match the account and the program code to match {RTU_PROGRAM_CODE}.</p>
    <div className="registration-name-grid">
      <ReviewField label="Student number on the COR" value={draft.corStudentNumber} maxLength={11} reading={extracted?.studentNumber}
        onChange={corStudentNumber => onChange({ ...draft, corStudentNumber })} />
      <ReviewField label="Program code on the COR" value={draft.corProgramCode} maxLength={40} reading={extracted?.program}
        onChange={corProgramCode => onChange({ ...draft, corProgramCode })} />
      {(Object.keys(academicFields) as (keyof typeof academicFields)[]).map(field => <ReviewField key={field}
        label={academicFields[field]} value={academic[field]} reading={academicOcr[field]}
        onChange={value => changeAcademic({ ...academic, [field]: value })} />)}
    </div>
    {scan && <UnassignedMeetingEvidence scan={scan} />}
    {academic.subjects.map((subject, index) => {
      const source = subject.sourceIndex === undefined ? undefined : extracted?.subjects[subject.sourceIndex]
      const removedMeetings = source?.meetings.flatMap((meeting, slot) => subject.meetings.some(row => row.sourceIndex === slot)
        ? [] : [{ meeting, slot }]) ?? []
      return <fieldset key={index} className="registration-review-subject">
        <legend>{subject.code || `Subject ${index + 1}`}</legend>
        <div className="registration-name-grid">
          {(Object.keys(subjectFields) as (keyof typeof subjectFields)[]).map(field => <ReviewField key={field}
            label={subjectFields[field]} value={subject[field]} reading={source?.[field]}
            needsReview={source?.review.includes(field) && !subject[field]}
            onChange={value => changeSubject(index, { ...subject, [field]: value })} />)}
        </div>
        {subject.meetings.map((meeting, slot) => <MeetingEditor key={meeting.id} meeting={meeting} index={slot}
          source={meeting.sourceIndex === undefined ? undefined : source?.meetings[meeting.sourceIndex]}
          onChange={next => changeSubject(index, { ...subject, meetings: subject.meetings.map(row => row.id === next.id ? next : row) })}
          onRemove={subject.meetings.length > 1
            ? () => changeSubject(index, { ...subject, meetings: subject.meetings.filter(row => row.id !== meeting.id) }) : undefined} />)}
        <button type="button" className="secondary-button" onClick={() => changeSubject(index, {
          ...subject, meetings: [...subject.meetings, emptyReviewMeeting(crypto.randomUUID())],
        })}>Add meeting</button>
        {removedMeetings.length > 0 && <details className="scanner-caption">
          <summary>Readings for removed meetings</summary>
          {removedMeetings.map(({ meeting, slot }) => <div key={slot}><span>Scan meeting {slot + 1}</span>
            <MeetingEvidence meeting={meeting} /></div>)}
        </details>}
      </fieldset>
    })}
    <div className="registration-actions">
      <button type="button" className="secondary-button" disabled={academic.subjects.length >= 40}
        onClick={() => changeAcademic({ ...academic, subjects: [...academic.subjects, emptyReviewSubject()] })}>Add subject</button>
      <button type="button" className="text-button" disabled={academic.subjects.length === 1}
        onClick={() => changeAcademic({ ...academic, subjects: academic.subjects.slice(0, -1) })}>Remove last subject</button>
    </div>
    {removedSubjects.length > 0 && <details className="scanner-caption">
      <summary>Readings for removed subjects</summary>
      <ul>{removedSubjects.map((subject, index) => <SubjectEvidence key={index} subject={subject} />)}</ul>
    </details>}
    {retryScans?.map((retryScan, index) => <details key={index} className="scanner-caption">
      <summary>OCR readings from retry {index + 1}</summary>
      <UnassignedMeetingEvidence scan={retryScan} />
      <ul>{retryScan.extracted.subjects.map((subject, index) => <SubjectEvidence key={index} subject={subject} />)}</ul>
    </details>)}
  </fieldset>
}
