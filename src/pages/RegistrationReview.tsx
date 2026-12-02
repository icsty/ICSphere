import { useEffect, useRef, useState } from 'react'
import RecordedMeetings from '../components/RecordedMeetings'
import type { AuthState } from '../hooks/useAuth'
import { navigate } from '../lib/navigation'
import { formatRegistrationTimestamp, registrationQueue, registrationRequest, RegistrationRequestError, validateAcademic,
  type AccountStatus, type Application, type RegistrationQueue } from '../lib/registration'
import { addReviewScan, emptyReviewDraft, matchingReviewDraft, meetingNeedsReview, serializeReviewAcademic,
  type ReviewDraftSession } from '../lib/registrationMeetings'
import { RTU_PROGRAM_CODE } from '../lib/registrationValidation'
import RegistrationReviewEditor from './RegistrationReviewEditor'

type Detail = { application: Application; documentUrl: string; photo?: Blob }
type DraftSessions = Record<string, ReviewDraftSession>
const statuses: AccountStatus[] = ['pending', 'approved', 'rejected', 'deactivated']

function updateDraftSession(sessions: DraftSessions, application: Application, update: (session: ReviewDraftSession) => ReviewDraftSession) {
  const current = matchingReviewDraft(sessions[application.id], application.version) ?? { version: application.version, draft: emptyReviewDraft() }
  return { ...sessions, [application.id]: update(current) }
}

function OriginalPhoto({ photo }: { photo: Blob }) {
  const image = useRef<HTMLImageElement>(null)
  const [zoomed, setZoomed] = useState(false)
  useEffect(() => {
    const element = image.current
    if (!element) return
    const url = URL.createObjectURL(photo)
    element.src = url
    return () => { element.removeAttribute('src'); URL.revokeObjectURL(url) }
  }, [photo])
  return <aside className="registration-review-document" aria-label="Original form">
    <button type="button" className="text-button" onClick={() => setZoomed(value => !value)}>{zoomed ? 'Fit form to panel' : 'Zoom in on form'}</button>
    <div className="registration-review-photo" data-zoomed={zoomed || undefined} role="region" aria-label="Scrollable registration form" tabIndex={0}>
      <img ref={image} alt="Original submitted registration form" />
    </div>
  </aside>
}

function RecordedAcademic({ academic }: { academic: Application['academic'] }) {
  if (!academic.subjects?.length) return null
  return <>
    <h3>Academic details</h3>
    <p>{academic.schoolYearSemester} · {academic.section} · {academic.totalUnits} units</p>
    <div className="table-scroll"><table>
      <thead><tr><th>Subject</th><th>Units</th><th>Section</th><th>Meeting details</th></tr></thead>
      <tbody>{academic.subjects.map((subject, index) => <tr key={index}>
        <th scope="row">{subject.code}<br />{subject.description}</th>
        <td>{subject.units}</td><td>{subject.section}</td><td><RecordedMeetings subject={subject} /></td>
      </tr>)}</tbody>
    </table></div>
  </>
}

export default function RegistrationReview({ auth, requestedId }: { auth: AuthState; requestedId: string | null }) {
  const token = auth.session?.access_token || ''
  const [status, setStatus] = useState<AccountStatus>('pending')
  const [queue, setQueue] = useState<RegistrationQueue>({ applications: [], more: false })
  const [queueLoading, setQueueLoading] = useState(true)
  const [queueError, setQueueError] = useState('')
  const [queueRevision, setQueueRevision] = useState(0)
  const [offset, setOffset] = useState(0)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [detailRevision, setDetailRevision] = useState(0)
  const [opening, setOpening] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [scanError, setScanError] = useState('')
  const [decisionError, setDecisionError] = useState('')
  const [saving, setSaving] = useState(false)
  const [drafts, setDrafts] = useState<DraftSessions>({})
  const [reason, setReason] = useState({ id: '', version: 0, value: '' })
  const detailHeading = useRef<HTMLHeadingElement>(null)

  /* oxlint-disable react/set-state-in-effect -- Synchronize loading with remote queue and detail requests. */
  useEffect(() => {
    const controller = new AbortController()
    setQueueLoading(true)
    setQueueError('')
    registrationQueue(token, status, offset, controller.signal).then(result => {
      if (controller.signal.aborted) return
      if (offset > 0 && !result.applications.length) setOffset(value => Math.max(0, value - 50))
      else setQueue(result)
    }).catch(failure => {
      if (!controller.signal.aborted) setQueueError(failure instanceof Error ? failure.message : 'Applications could not be loaded.')
    }).finally(() => {
      if (!controller.signal.aborted) setQueueLoading(false)
    })
    return () => controller.abort()
  }, [token, status, offset, queueRevision])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setDetailError('')
    setScanError('')
    setScanning(false)
    setOpening(Boolean(requestedId))
    if (!requestedId) {
      setDetail(null)
      return
    }
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestedId)) {
      setDetail(null)
      setOpening(false)
      setDetailError('Choose a valid application.')
      return
    }
    const id = requestedId

    async function load(retryStale = true): Promise<void> {
      try {
        const { application, documentUrl } = await registrationRequest<Detail>(token, { action: 'detail', id }, signal)
        if (signal.aborted) return
        setDetail(previous => ({
          application, documentUrl,
          photo: previous?.application.id === application.id && previous.application.version === application.version ? previous.photo : undefined,
        }))
        setDrafts(previous => {
          const existing = previous[application.id]
          if (!existing || (existing.version === application.version && application.status === 'pending')) return previous
          const remaining = { ...previous }
          delete remaining[application.id]
          return remaining
        })
        setOpening(false)
        if (!application.manual_submission_id || application.status !== 'pending') return
        setScanning(true)
        try {
          const { readReviewPhoto } = await import('../lib/scanner/reviewPhoto')
          const { draft, scan } = await readReviewPhoto(token, application, signal, photo => {
            if (!signal.aborted) setDetail({ application, documentUrl, photo })
          })
          if (signal.aborted) return
          setDrafts(previous => updateDraftSession(previous, application, session => addReviewScan(session, draft, scan)))
        } catch (failure) {
          if (signal.aborted) return
          if (failure instanceof RegistrationRequestError && failure.status === 409) {
            setDetail(null)
            if (retryStale) {
              setOpening(true)
              await load(false)
            } else {
              setDetailError(failure.message)
            }
            return
          }
          setScanError(failure instanceof DOMException && failure.name === 'TimeoutError'
            ? 'Reading the photo took too long.' : 'The photo could not be read automatically.')
        }
      } catch (failure) {
        if (!signal.aborted) {
          setDetail(null)
          setDetailError(failure instanceof Error ? failure.message : 'Application could not be opened.')
        }
      } finally {
        if (!signal.aborted) {
          setOpening(false)
          setScanning(false)
        }
      }
    }

    void load()
    return () => controller.abort()
  }, [token, requestedId, detailRevision])
  /* oxlint-enable react/set-state-in-effect */

  const activeDetail = detail?.application.id === requestedId?.toLowerCase() ? detail : null
  const selected = activeDetail?.application
  const selectedVersion = selected?.version
  useEffect(() => { detailHeading.current?.focus() }, [requestedId, selectedVersion])

  const session = selected && matchingReviewDraft(drafts[selected.id], selected.version)
  const draft = session?.draft ?? emptyReviewDraft()
  const currentReason = selected && reason.id === selected.id && reason.version === selected.version ? reason.value : ''
  const manualPending = Boolean(selected?.manual_submission_id && selected.status === 'pending')
  const busy = opening || scanning || saving
  let approvalIssue = ''
  if (manualPending && !busy) {
    if (draft.corStudentNumber.trim() !== selected?.personal.studentNumber) {
      approvalIssue = draft.corStudentNumber.trim() ? 'The student number on the COR must match the applicant’s student number.' : 'The student number on the COR is missing.'
    } else if (draft.corProgramCode.trim().toUpperCase() !== RTU_PROGRAM_CODE) {
      approvalIssue = draft.corProgramCode.trim() ? `The program code on the COR must be ${RTU_PROGRAM_CODE}.` : 'The program code on the COR is missing.'
    } else {
      try { validateAcademic(serializeReviewAcademic(draft.academic)) }
      catch (failure) { approvalIssue = failure instanceof Error ? failure.message : 'Check the academic details.' }
    }
  }

  function open(id: string) {
    setDecisionError('')
    if (id === requestedId) setDetailRevision(value => value + 1)
    else navigate(`/admin/registrations?application=${encodeURIComponent(id)}`)
  }

  async function review(decision: 'approved' | 'rejected' | 'deactivated') {
    if (!selected || busy) return
    const manualApproval = manualPending && decision === 'approved'
    if (manualApproval && approvalIssue) return
    if (decision !== 'approved' && currentReason.trim().length < 5) {
      setDecisionError('Provide a clear reason for this decision.')
      return
    }
    setSaving(true)
    setDecisionError('')
    try {
      const evidence = manualApproval ? {
        corStudentNumber: draft.corStudentNumber, corProgramCode: draft.corProgramCode,
        academic: serializeReviewAcademic(draft.academic), confirmedAgainstForm: true,
      } : {}
      await registrationRequest(token, { action: 'review', id: selected.id, version: selected.version,
        decision, reason: currentReason, ...evidence })
      setDrafts(previous => {
        const remaining = { ...previous }
        delete remaining[selected.id]
        return remaining
      })
      if (new URLSearchParams(window.location.search).get('application')?.toLowerCase() === selected.id) navigate('/admin/registrations', true)
      setQueueRevision(value => value + 1)
    } catch (failure) {
      setDecisionError(failure instanceof Error ? failure.message : 'The decision could not be saved.')
      if (failure instanceof RegistrationRequestError && failure.status === 409) setDetailRevision(value => value + 1)
    } finally {
      setSaving(false)
    }
  }

  const unresolvedMeetings = draft.academic.subjects.reduce((count, subject) => count + subject.meetings.filter(meeting =>
    meetingNeedsReview(meeting, 'schedule') || meetingNeedsReview(meeting, 'classroom')).length, 0)
  const unassignedRows = session?.scan?.unassignedRows || session?.scan?.unassignedMeetingReadings.length

  return <>
    <header className="applicant-heading"><h1>Review student applications</h1>
      <p>Compare the original form with the submitted details before deciding.</p>
    </header>
    <div className="registration-review-toolbar">
      <label>Application status<select value={status} disabled={queueLoading || saving}
        onChange={event => { setStatus(event.target.value as AccountStatus); setOffset(0) }}>
        {statuses.map(value => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}
      </select></label>
      <button className="secondary-button" disabled={queueLoading || saving}
        onClick={() => setQueueRevision(value => value + 1)}>Refresh applications</button>
    </div>
    {queueError && <p role="alert" className="registration-feedback">{queueError}</p>}
    {queueLoading ? <p role="status">Loading applications…</p> : !queueError && <>
      {queue.applications.length ? <ul className="registration-review-list">{queue.applications.map(application => <li key={application.id}>
        <div><strong>{application.personal.lastName}, {application.personal.firstName}</strong>
          <p className="font-mono">{application.personal.studentNumber}</p>
          <span className="muted">Submitted {formatRegistrationTimestamp(application.submitted_at)}</span></div>
        <button className="secondary-button" disabled={saving} onClick={() => open(application.id)}>Review application</button>
      </li>)}</ul> : <p>No {status} applications.</p>}
      <div className="registration-actions">
        <button className="text-button" disabled={offset === 0 || saving} onClick={() => setOffset(value => Math.max(0, value - 50))}>Previous page</button>
        <button className="text-button" disabled={!queue.more || saving} onClick={() => setOffset(value => value + 50)}>Next page</button>
      </div>
    </>}
    {opening && <p role="status">Opening application…</p>}
    {detailError && <div className="registration-feedback"><p role="alert">{detailError}</p>
      <button className="text-button" onClick={() => setDetailRevision(value => value + 1)}>Retry opening application</button></div>}
    {activeDetail && selected && <section className="registration-panel" aria-labelledby="review-heading">
      <h2 id="review-heading" ref={detailHeading} tabIndex={-1}>{selected.personal.lastName}, {selected.personal.firstName} {selected.personal.middleName} {selected.personal.suffix}</h2>
      <p className="font-mono">{selected.personal.studentNumber}</p><p>Status · {selected.status}</p>
      <a className="secondary-button" href={activeDetail.documentUrl} target="_blank" rel="noopener noreferrer">Open original registration form</a>
      <p className="muted">Document links expire after two minutes. Reopen the application to refresh the link.</p>
      {manualPending && scanning && <p role="status">Reading the saved registration photo…</p>}
      {manualPending && <div className="registration-review-comparison">
        {activeDetail.photo && <OriginalPhoto photo={activeDetail.photo} />}
        {(!scanning || session) && <div>
          {scanError && <div className="registration-feedback"><p role="status">{scanError}</p>
            <button type="button" className="secondary-button" disabled={busy} onClick={() => open(selected.id)}>Retry auto-fill</button>
          </div>}
          <RegistrationReviewEditor key={`${selected.id}/${selected.version}`} draft={draft} scan={session?.scan} retryScans={session?.retryScans}
            disabled={busy} onChange={next => setDrafts(previous => updateDraftSession(previous, selected,
              current => ({ ...current, draft: next, edited: true })))} />
        </div>}
      </div>}
      <RecordedAcademic academic={selected.academic} />
      {Object.keys(selected.original).length > 0 && <details className="registration-original">
        <summary>{selected.manual_submission_id ? 'Recorded COR verification' : 'Original submitted document data'}</summary>
        <pre>{JSON.stringify(selected.original, null, 2)}</pre>
      </details>}
      {(selected.status === 'pending' || selected.status === 'approved') && <>
        <label className="registration-reason">Decision reason{selected.status === 'pending' && <span className="muted">Required when rejecting</span>}
          <textarea rows={3} value={currentReason} maxLength={1000} disabled={busy}
            onChange={event => setReason({ id: selected.id, version: selected.version, value: event.target.value })} />
        </label>
        {manualPending && <div id="review-approval-note" role="status">
          {!scanning && unresolvedMeetings > 0 && <p className="registration-feedback">
            {unresolvedMeetings} {unresolvedMeetings === 1 ? 'meeting has' : 'meetings have'} a schedule or classroom to check against the form.
          </p>}
          {!scanning && Boolean(unassignedRows) && <p className="registration-feedback">Compare the unassigned OCR rows with the original form.</p>}
          <p className={approvalIssue ? 'registration-feedback' : 'muted'}>
            {scanning ? 'Approval is available after the form scan finishes.' : approvalIssue || 'By approving, you confirm that the details match the original registration form.'}
          </p>
        </div>}
        <div className="registration-actions">
          {selected.status === 'pending' ? <>
            <button className="secondary-button" disabled={busy} onClick={() => void review('rejected')}>Reject application</button>
            <button className="primary-button" disabled={busy || Boolean(approvalIssue)}
              aria-describedby={manualPending ? 'review-approval-note' : undefined}
              onClick={() => void review('approved')}>Approve student account</button>
          </> : <button className="secondary-button" disabled={busy} onClick={() => void review('deactivated')}>Deactivate student account</button>}
        </div>
      </>}
      {selected.review_reason && <p>Decision reason · {selected.review_reason}</p>}
      {decisionError && <p role="alert" className="registration-feedback">{decisionError}</p>}
    </section>}
  </>
}
