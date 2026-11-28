import { useEffect, useId, useRef, useState } from 'react'
import { formatStudentName, reviewMeetingSchedule, type Field, type ScanResult, type Subject } from '../lib/scanner/registrationForm'
import { rules } from '../lib/scanner/registrationFormRules'
import RegistrationSubmission, { type RegistrationSubmissionProps } from './RegistrationSubmission'

const semesterNames: Record<string, string> = {
  '1S': 'First semester', '2S': 'Second semester', '3S': 'Third semester',
  SUM: 'Summer', SUMMER: 'Summer', MIDYEAR: 'Midyear',
}
const summaryFields = { schoolYear: 'School year', semester: 'Semester', totalUnits: 'Total units', blockSection: 'Block section' } as const
const subjectFields = { code: 'Subject code', description: 'Description', units: 'Units', section: 'Section code' } as const
const summaryKeys = Object.keys(summaryFields) as (keyof typeof summaryFields)[]
const subjectKeys = Object.keys(subjectFields) as (keyof typeof subjectFields)[]

type EditableMeeting = Subject['meetings'][number] & { confirmedAgainstForm?: boolean }
type EditableSubject = Omit<Subject, 'meetings'> & { meetings: EditableMeeting[] }
type EditableDetails = Omit<ScanResult['extracted'], 'subjects'> & { subjects: EditableSubject[] }

export function PhotoPreview({ file }: { file: File }) {
  const image = useRef<HTMLImageElement>(null)

  useEffect(() => {
    const element = image.current
    if (!element) return
    const url = URL.createObjectURL(file)
    element.src = url
    return () => {
      element.removeAttribute('src')
      URL.revokeObjectURL(url)
    }
  }, [file])

  return <img className="scanner-photo" ref={image} alt="Your selected registration form" />
}

function EditField({ label, value, needsReview, hint, onChange }: { label: string; value: string; needsReview?: boolean; hint?: string; onChange: (value: string) => void }) {
  const id = useId()
  return <label className="scanner-edit-field">
    <span id={`${id}-label`}>{label}</span>
    <input value={value} aria-labelledby={`${id}-label`} aria-invalid={needsReview || undefined}
      aria-describedby={hint ? `${id}-hint` : undefined} onChange={event => onChange(event.target.value)} />
    {hint && <span id={`${id}-hint`} className="scanner-review-note">{hint}</span>}
  </label>
}

function edited(field: Field | undefined, value: string): Field {
  return { value, confidence: field?.confidence ?? 0 }
}

function SubjectRow({ subject, original, blockSection, editing, onChange }: {
  subject: EditableSubject; original: Subject; blockSection?: string; editing: boolean; onChange: (next: EditableSubject) => void;
}) {
  const availableSection = subject.section.value.trim()
  const units = subject.units.value.trim()
  const validUnits = rules.patterns.subjectUnits.test(units)
  const review = subject.review.filter(key => subject[key].value === original[key].value)
  if (!validUnits && !review.includes('units')) review.push('units')

  if (editing) return <li className="scanner-subject scanner-subject-edit">
    <fieldset className="scanner-edit-grid">
      <legend>{original.code.value}</legend>
      {subjectKeys.map(key => <EditField key={key} label={subjectFields[key]} value={subject[key].value}
        needsReview={key !== 'code' && review.includes(key)} hint={key === 'units' && !validUnits ? 'Enter 1.00, 2.00, 3.00, 4.00, or 5.00.' : undefined}
        onChange={value => onChange({ ...subject, [key]: edited(subject[key], value) })} />)}
    </fieldset>
    {subject.meetings.map((meeting, index) => {
      const scanned = original.meetings[index]
      const schedule = reviewMeetingSchedule(meeting.schedule.value, scanned.schedule.value, meeting.confirmedAgainstForm)
      const updateMeeting = (next: EditableMeeting) => onChange({
        ...subject, meetings: subject.meetings.map((item, position) => position === index ? next : item),
      })
      return <fieldset key={index} className="scanner-edit-grid">
        <legend>Meeting {index + 1}</legend>
        <EditField label="Schedule" value={meeting.schedule.value} needsReview={schedule.needsReview}
          hint={schedule.valid ? undefined : 'The scanner could not read this schedule. Compare it with the photo if you want to correct it here.'}
          onChange={value => updateMeeting({ ...meeting, schedule: edited(meeting.schedule, value), confirmedAgainstForm: false })} />
        <EditField label="Classroom" value={meeting.classroom.value}
          needsReview={meeting.review.includes('classroom') && meeting.classroom.value === scanned.classroom.value}
          onChange={value => updateMeeting({ ...meeting, classroom: edited(meeting.classroom, value) })} />
        {schedule.needsConfirmation && <label className="scanner-edit-confirmation">
          <input type="checkbox" checked={Boolean(meeting.confirmedAgainstForm)}
            onChange={event => updateMeeting({ ...meeting, confirmedAgainstForm: event.target.checked })} />
          This schedule matches the registration form.
        </label>}
      </fieldset>
    })}
  </li>

  return <li className="scanner-subject">
    <div className="scanner-subject-info">
      {subject.code.value.trim() && <span className="scanner-subject-code font-mono">{subject.code.value.trim()}</span>}
      {subject.description.value.trim() && <h4>{subject.description.value.trim()}</h4>}
      {availableSection && availableSection !== blockSection && <p>Section <span className="font-mono">{availableSection}</span></p>}
      {review.length > 0 && <p className="scanner-review-note">Check {review.map(key => subjectFields[key].toLowerCase()).join(', ')} against the form.</p>}
    </div>
    {validUnits && <p className="scanner-subject-units">{units} {units === '1.00' ? 'unit' : 'units'}</p>}
    <ul className="scanner-meetings" aria-label={`Meetings for ${subject.code.value.trim() || original.code.value}`}>
      {subject.meetings.map((meeting, index) => {
        const { schedule, unscheduled, valid, needsReview } = reviewMeetingSchedule(meeting.schedule.value, original.meetings[index].schedule.value, meeting.confirmedAgainstForm)
        const room = meeting.classroom.value.trim()
        const checkRoom = meeting.review.includes('classroom') && meeting.classroom.value === original.meetings[index].classroom.value
        return <li key={index} className="scanner-meeting">
          {schedule ? <><span aria-hidden="true">{schedule.formatted}</span><span className="sr-only">{schedule.day} {schedule.time}</span></>
            : unscheduled && <span>Unscheduled</span>}
          {needsReview && <span className="scanner-review-note">{valid ? 'Check the edited schedule against the form.' : 'Schedule unreadable.'}</span>}
          {room && !rules.patterns.unscheduled.test(room) && <span className="scanner-room">{room}</span>}
          {checkRoom && <span className="scanner-review-note">Check classroom against the form.</span>}
        </li>
      })}
    </ul>
  </li>
}

export default function RegistrationScanResults({ result, file, expectedNumber, onReset, submission }: {
  result: ScanResult; file: File; expectedNumber?: string; onReset: () => void; submission?: RegistrationSubmissionProps;
}) {
  const [details, setDetails] = useState<EditableDetails>(result.extracted)
  const [editing, setEditing] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const viewForm = useRef<HTMLButtonElement>(null)
  const check = (id: string) => result.checks.find(item => item.id === id)
  const name = formatStudentName(details.studentName?.value ?? '')
  const number = result.extracted.studentNumber?.value
  const identity = check('identity')
  const numberStatus = identity && (!identity.passed || expectedNumber) ? identity.reason : ''
  const canEdit = Boolean(name || details.subjects.length || summaryKeys.some(key => details[key]?.value))
  const reviewName = !check('name')?.passed && details.studentName?.value === result.extracted.studentName?.value
  const reviewTerm = !check('term')?.passed && details.schoolYear?.value === result.extracted.schoolYear?.value && details.semester?.value === result.extracted.semester?.value
  const reviewTotal = !check('printed-units')?.passed && details.totalUnits?.value === result.extracted.totalUnits?.value
  const unreadableSchedules = details.subjects.some(subject => subject.meetings.some(meeting =>
    meeting.review.includes('schedule') && !reviewMeetingSchedule(meeting.schedule.value, '').valid))
  const warnings = [
    (!check('university')?.passed || !check('form')?.passed || !check('program')?.passed) && 'Use a clear photo of your RTU BSIT registration form.',
    !number && numberStatus,
    reviewName && 'Check the full name against the form.',
    reviewTerm && 'Check the school year and semester against the form.',
    reviewTotal && 'Check the printed total units against the form.',
    check('units')?.passed === false && 'The scanned subject units differ from the printed total. Compare both with the form.',
    !details.subjects.length && 'The subject list could not be read. Include the full table in your photo.',
    details.subjects.length > 0 && result.unassignedRows > 0 && 'Some rows could not be assigned to a subject. Compare the subject list with the form.',
    unreadableSchedules && 'Some schedules are still unreadable. Scan a clearer photo to try them all again.',
  ].filter(Boolean)

  useEffect(() => { heading.current?.focus() }, [])

  return <section className="scanner-workspace scanner-results" aria-labelledby="scan-result">
    <header className="scanner-result-header">
      <h2 id="scan-result" ref={heading} tabIndex={-1}>{editing ? 'Edit scan details' : name || 'Registration scan'}</h2>
      <div className="scanner-result-actions">
        <button ref={viewForm} type="button" className="text-button" onClick={() => dialog.current?.showModal()}>View form</button>
        {canEdit && <button type="button" className="text-button" onClick={() => setEditing(value => !value)}>{editing ? 'Done editing' : 'Edit details'}</button>}
        <button type="button" className="secondary-button" onClick={onReset}>Scan another photo</button>
      </div>
    </header>

    <div className="scanner-results-body" role="region" aria-label="Scanned details and subjects" tabIndex={0}>
      {editing && <EditField label="Full name" value={details.studentName?.value ?? ''} needsReview={reviewName} onChange={value => setDetails(previous => ({ ...previous, studentName: edited(previous.studentName, value) }))} />}
      {(number || editing || summaryKeys.some(key => details[key]?.value)) && <dl className="scanner-summary">
        {number && <div className="scanner-number"><dt>Student number</dt><dd className="font-mono">{number}</dd>
          {numberStatus && <dd className={identity?.passed ? 'scanner-match' : 'scanner-review-note'}>{numberStatus}</dd>}
        </div>}
        {summaryKeys.map(key => {
          const value = details[key]?.value ?? ''
          const needsReview = key === 'totalUnits' ? reviewTotal : (key === 'schoolYear' || key === 'semester') && reviewTerm
          if (!editing && !value.trim()) return null
          return <div key={key}>
            <dt>{summaryFields[key]}</dt>
            <dd className={key === 'blockSection' ? 'font-mono' : undefined}>{editing
              ? <input aria-label={summaryFields[key]} aria-invalid={needsReview || undefined} value={value} onChange={event => setDetails(previous => ({ ...previous, [key]: edited(previous[key], event.target.value) }))} />
              : key === 'semester' ? semesterNames[value.trim().toUpperCase()] ?? value.trim() : value.trim()}</dd>
          </div>
        })}
      </dl>}

      {warnings.length > 0 && <ul className="scanner-feedback scanner-warnings">{warnings.map(message => <li key={String(message)}>{message}</li>)}</ul>}
      {details.subjects.length > 0 && <section className="scanner-subject-section" aria-labelledby="scanned-subjects">
        <h3 id="scanned-subjects">Subjects</h3>
        <ul className="scanner-subjects">
          {details.subjects.map((subject, index) => <SubjectRow key={index} subject={subject} original={result.extracted.subjects[index]}
            blockSection={details.blockSection?.value.trim()} editing={editing} onChange={next => setDetails(previous => ({
              ...previous, subjects: previous.subjects.map((row, position) => position === index ? next : row),
            }))} />)}
        </ul>
      </section>}
    </div>

    {submission && <RegistrationSubmission {...submission} file={file} scannedName={name} />}
    <dialog ref={dialog} className="scanner-form-dialog" aria-labelledby="scanner-form-title" onClose={() => viewForm.current?.focus()}>
      <form method="dialog" className="scanner-result-header">
        <h3 id="scanner-form-title">Registration form</h3>
        <button className="secondary-button">Close</button>
      </form>
      <PhotoPreview file={file} />
    </dialog>
  </section>
}
