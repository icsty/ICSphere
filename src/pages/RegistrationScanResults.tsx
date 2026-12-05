import { useEffect, useId, useRef, useState } from 'react'
import UnassignedMeetingEvidence from '../components/UnassignedMeetingEvidence'
import { classroomState, formatStudentName, reviewMeetingSchedule, type Field, type ScanResult, type Subject } from '../lib/scanner/registrationForm'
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

  return <img className="scanner-photo" ref={image} alt="Your selected registration form" draggable={false} />
}

export function ViewForm({ file, disabled }: { file: File; disabled?: boolean }) {
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [zoomed, setZoomed] = useState(false)

  function showForm() {
    dialog.current?.showModal()
    setOpen(true)
  }

  function closeForm() {
    setOpen(false)
    setZoomed(false)
    trigger.current?.focus()
  }

  return <>
    <button ref={trigger} type="button" className="secondary-button" disabled={disabled} aria-haspopup="dialog" onClick={showForm}>View form</button>
    <dialog ref={dialog} className="scanner-form-dialog scanner-photo-dialog" aria-labelledby={titleId} onClose={closeForm}>
      <form method="dialog" className="scanner-result-header">
        <h3 id={titleId}>Registration form</h3>
        <div className="scanner-view-actions">
          <button type="button" className="secondary-button" onClick={() => setZoomed(value => !value)}>{zoomed ? 'Zoom out' : 'Zoom in'}</button>
          <button className="secondary-button">Close</button>
        </div>
      </form>
      {open && <div className="scanner-form-viewport" data-zoomed={zoomed || undefined} role="region" aria-label="Scrollable photo of your form" tabIndex={0}>
        <PhotoPreview file={file} />
      </div>}
    </dialog>
  </>
}

function EditField({ label, value, needsReview, hint, rawText, onChange }: {
  label: string; value: string; needsReview?: boolean; hint?: string; rawText?: string; onChange: (value: string) => void
}) {
  const id = useId()
  const [correcting, setCorrecting] = useState(Boolean(needsReview || !value))
  return <div className="scanner-edit-field">
    <label htmlFor={id}>{label}</label>
    <input id={id} value={value} readOnly={!correcting} aria-invalid={needsReview || undefined}
      aria-describedby={hint || rawText ? `${id}-hint` : undefined} onChange={event => onChange(event.target.value)} />
    {!correcting && <button type="button" className="text-button" onClick={() => { setCorrecting(true); document.getElementById(id)?.focus() }}>Correct {label.toLowerCase()}</button>}
    {(hint || rawText) && <div id={`${id}-hint`}>
      {hint && <p className="scanner-review-note">{hint}</p>}
      {rawText && <p className="scanner-caption">OCR reading <span className="font-mono">{rawText}</span></p>}
    </div>}
  </div>
}

function edited(field: Field | undefined, value: string): Field {
  return { value, rawText: field?.rawText ?? '', confidence: field?.confidence ?? 0 }
}

const rawSchedule = (meeting: Subject['meetings'][number]) => [...new Set(meeting.scheduleReadings.map(reading => reading.rawText))].join(' / ')

function scheduleReview(meeting: EditableMeeting, scanned: Subject['meetings'][number]) {
  return reviewMeetingSchedule(meeting.schedule.value, scanned.schedule.value, meeting.confirmedAgainstForm, scanned.scheduleStatus === 'review')
}

function roomStatus(meeting: EditableMeeting, scanned: Subject['meetings'][number]) {
  return meeting.classroom.value === scanned.classroom.value ? scanned.classroomStatus : classroomState(meeting.classroom.value)
}

function subjectReview(subject: EditableSubject, original: Subject) {
  const review = original.review.filter(key => subject[key].value === original[key].value)
  if (!rules.patterns.subjectUnits.test(subject.units.value.trim()) && !review.includes('units')) review.push('units')
  if (!subject.description.value.trim() && !review.includes('description')) review.push('description')
  return review
}

function SubjectRow({ subject, original, blockSection, editing, onChange }: {
  subject: EditableSubject; original: Subject; blockSection?: string; editing: boolean; onChange: (next: EditableSubject) => void;
}) {
  const availableSection = subject.section.value.trim()
  const units = subject.units.value.trim()
  const validUnits = rules.patterns.subjectUnits.test(units)
  const review = subjectReview(subject, original)

  if (editing) return <li className="scanner-subject scanner-subject-edit">
    <fieldset className="scanner-edit-grid">
      <legend>{original.code.value}</legend>
      {subjectKeys.map(key => <EditField key={key} label={subjectFields[key]} value={subject[key].value}
        needsReview={review.includes(key)} hint={key === 'units' && !validUnits ? 'Enter 1.00, 2.00, 3.00, 4.00, or 5.00.' : undefined}
        rawText={subject[key].rawText !== subject[key].value ? subject[key].rawText : undefined}
        onChange={value => onChange({ ...subject, [key]: edited(subject[key], value) })} />)}
    </fieldset>
    {subject.meetings.map((meeting, index) => {
      const scanned = original.meetings[index]
      const schedule = scheduleReview(meeting, scanned)
      const updateMeeting = (next: EditableMeeting) => onChange({
        ...subject, meetings: subject.meetings.map((item, position) => position === index ? next : item),
      })
      return <fieldset key={index} className="scanner-edit-grid">
        <legend>Meeting {index + 1}</legend>
        <EditField label="Schedule" value={meeting.schedule.value} needsReview={schedule.needsReview}
          rawText={rawSchedule(scanned)}
          hint={schedule.needsReview ? 'Compare the schedule with the photo. Enter N/A if it is pending.' : undefined}
          onChange={value => updateMeeting({ ...meeting, schedule: edited(meeting.schedule, value), confirmedAgainstForm: false })} />
        <EditField label="Classroom" value={meeting.classroom.value}
          needsReview={roomStatus(meeting, scanned) === 'review'}
          rawText={scanned.classroom.rawText !== meeting.classroom.value ? scanned.classroom.rawText : undefined}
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
      {availableSection && (availableSection !== blockSection || review.includes('section')) && <p>
        {review.includes('section') ? 'Section OCR candidate' : 'Section'} <span className="font-mono">{availableSection}</span>
      </p>}
      {review.length > 0 && <p className="scanner-review-note">Check {review.map(key => subjectFields[key].toLowerCase()).join(', ')} against the form.</p>}
    </div>
    {validUnits && <p className="scanner-subject-units">{units} {units === '1.00' ? 'unit' : 'units'}</p>}
    <ul className="scanner-meetings" aria-label={`Meetings for ${subject.code.value.trim() || original.code.value}`}>
      {subject.meetings.map((meeting, index) => {
        const scanned = original.meetings[index]
        const { schedule, unscheduled, needsReview } = scheduleReview(meeting, scanned)
        const room = meeting.classroom.value.trim()
        const roomState = roomStatus(meeting, scanned)
        return <li key={index} className="scanner-meeting">
          {needsReview ? <span className="scanner-review-note">{scanned.scheduleIssue === 'conflicting' ? 'Schedule readings disagree.' : 'Schedule needs review.'}</span>
            : schedule ? <><span aria-hidden="true">{schedule.formatted}</span><span className="sr-only">{schedule.day} {schedule.time}</span></>
            : unscheduled && <span>Schedule Pending</span>}
          {roomState === 'assigned' && <span className="scanner-room">{room}</span>}
          {roomState === 'unassigned' && <span className="scanner-room">Classroom Unassigned</span>}
          {roomState === 'review' && <span className="scanner-review-note">Check classroom against the form.</span>}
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
  const [submissionLocked, setSubmissionLocked] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const check = (id: string) => result.checks.find(item => item.id === id)
  const name = formatStudentName(details.studentName?.value ?? '')
  const number = result.extracted.studentNumber?.value
  const identity = check('identity')
  const recognition = check('ocr')
  const numberStatus = identity && (!identity.passed || expectedNumber) ? identity.reason : ''
  const formChecks = ['university', 'form', 'program'].map(check)
  const passedPrescreen = Boolean(expectedNumber && number === expectedNumber && identity?.passed && formChecks.every(item => item?.passed))
  const canEdit = Boolean(name || details.subjects.length || summaryKeys.some(key => details[key]?.value))
  const reviewName = !check('name')?.passed && details.studentName?.value === result.extracted.studentName?.value
  const reviewTerm = !check('term')?.passed && details.schoolYear?.value === result.extracted.schoolYear?.value && details.semester?.value === result.extracted.semester?.value
  const reviewTotal = !check('printed-units')?.passed && details.totalUnits?.value === result.extracted.totalUnits?.value
  const unreadableSchedules = details.subjects.some((subject, index) => subject.meetings.some((meeting, slot) =>
    scheduleReview(meeting, result.extracted.subjects[index].meetings[slot]).needsReview))
  const subjectWarnings = details.subjects.some((subject, index) => {
    const original = result.extracted.subjects[index]
    return subjectReview(subject, original).length > 0 || subject.meetings.some((meeting, slot) => roomStatus(meeting, original.meetings[slot]) === 'review')
  })
  const warnings = [
    ...formChecks.flatMap(item => item && !item.passed ? [item.reason] : []),
    !number && numberStatus,
    recognition?.passed === false && recognition.reason,
    reviewName && 'Check the full name against the form.',
    reviewTerm && 'Check the school year and semester against the form.',
    reviewTotal && 'Check the printed total units against the form.',
    check('course-number')?.passed === false && 'Check that the course number is visible on the form.',
    result.confidence < rules.minScore && 'The overall form match is too low. Review the fields or retake the photo.',
    check('units')?.passed === false && 'The scanned subject units differ from the printed total. Compare both with the form.',
    !details.subjects.length && 'The subject list could not be read. Include the full table in your photo.',
    details.subjects.length > 0 && result.unassignedRows > 0 && 'Some rows could not be assigned to a subject. Compare the subject list with the form.',
    unreadableSchedules && 'Some schedules need review. Compare the OCR readings with your form.',
  ].filter(Boolean)
  const needsReview = warnings.length > 0 || subjectWarnings || identity?.passed === false

  useEffect(() => { heading.current?.focus() }, [])

  return <section className="scanner-workspace scanner-results" aria-labelledby="scan-result">
    <header className="scanner-result-overview">
      <div className="scanner-result-heading">
        <span className={`badge ${needsReview ? 'badge--warning' : 'badge--success'}`} id="scan-outcome">{needsReview ? 'Some details need review' : 'Scan completed'}</span>
        <h2 id="scan-result" aria-describedby="scan-outcome" ref={heading} tabIndex={-1}>{editing ? 'Edit scan details' : name || 'Registration scan'}</h2>
        <p className="scanner-caption">Compare the scanned details with your registration form.</p>
      </div>
      <div className="scanner-result-actions">
        <ViewForm file={file} />
        {canEdit && <button type="button" className="secondary-button" onClick={() => setEditing(value => !value)}>{editing ? 'Done editing' : 'Edit details'}</button>}
        <button type="button" className="text-button" disabled={submissionLocked} onClick={onReset}>Scan another photo</button>
      </div>
    </header>

    <div className="scanner-results-body" role="region" aria-label="Scanned details and subjects" tabIndex={0}>
      {editing && <EditField label="Full name" value={details.studentName?.value ?? ''} needsReview={reviewName} rawText={details.studentName?.rawText}
        onChange={value => setDetails(previous => ({ ...previous, studentName: edited(previous.studentName, value) }))} />}
      {(number || editing || summaryKeys.some(key => details[key]?.value)) && <dl className="scanner-summary">
        {number && <div className="scanner-number"><dt>Student number</dt><dd className="font-mono">{number}</dd>
          {numberStatus && <dd className={identity?.passed ? 'scanner-match' : 'scanner-review-note'}>{numberStatus}</dd>}
        </div>}
        {summaryKeys.map(key => {
          const value = details[key]?.value ?? ''
          const needsReview = key === 'totalUnits' ? reviewTotal : (key === 'schoolYear' || key === 'semester') && reviewTerm
          if (!editing && !value.trim()) return null
          return <div key={key}>
            <dt className={editing ? 'sr-only' : undefined}>{summaryFields[key]}</dt>
            <dd className={key === 'blockSection' ? 'font-mono' : undefined}>{editing
              ? <EditField label={summaryFields[key]} needsReview={needsReview} value={value} rawText={details[key]?.rawText}
                onChange={value => setDetails(previous => ({ ...previous, [key]: edited(previous[key], value) }))} />
              : key === 'semester' ? semesterNames[value.trim().toUpperCase()] ?? value.trim() : value.trim()}</dd>
          </div>
        })}
      </dl>}

      {warnings.length > 0 && <ul className="scanner-feedback scanner-warnings">{warnings.map(message => <li key={String(message)}>{message}</li>)}</ul>}
    <UnassignedMeetingEvidence scan={result} />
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

    {submission && (passedPrescreen
      ? <RegistrationSubmission {...submission} file={file} scannedName={details.studentName} onLockChange={locked => {
        setSubmissionLocked(locked)
        submission.onLockChange(locked)
      }} />
      : <p className="scanner-feedback" role="alert">Scan another photo showing the RTU form title, your matching student number, and the BSIT program before submitting.</p>)}
  </section>
}
