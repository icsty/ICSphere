import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { UserRound } from 'lucide-react'
import { formatRegistrationTimestamp, readOwnRegistrationDocument, registrationRequest, type Application } from '../lib/registration'
import { maxPreferredNameLength, RTU_PROGRAM_CODE, RTU_PROGRAM_NAME, validatePreferredName } from '../lib/registrationValidation'

type ProfileProps =
  | { preview: true; application?: never; email?: never }
  | { preview?: false; application: Application; email?: string; token?: string; preferredName?: string; refresh?: () => void }

function recordedText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : undefined
}

function programName(evidence?: Application['original']) {
  const manualCode = recordedText(evidence?.programCode)?.trim().toUpperCase()
  const legacyCode = recordedText(evidence?.programField)?.trim().split(/[\s:]/, 1)[0].toUpperCase()
  return (manualCode ?? legacyCode) === RTU_PROGRAM_CODE ? RTU_PROGRAM_NAME : undefined
}

function ProfileField({ label, children, identifier = false }: { label: string; children: ReactNode; identifier?: boolean }) {
  return <div>
    <dt>{label}</dt>
    <dd className={identifier && children ? 'font-mono' : undefined}>{children ?? 'Not recorded'}</dd>
  </div>
}

function ProfileEditor({ token, preferredName, refresh }: { token: string; preferredName?: string; refresh: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const attempt = useRef<AbortController | null>(null)
  const [draft, setDraft] = useState('')
  const [invalid, setInvalid] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => () => attempt.current?.abort(), [])

  function open() {
    setDraft(preferredName ?? '')
    setInvalid('')
    setError('')
    setSaved(false)
    dialog.current?.showModal()
    field.current?.focus()
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (attempt.current) return
    setError('')
    const preference = validatePreferredName(draft)
    if (preference.error) {
      setInvalid(preference.error)
      field.current?.focus()
      return
    }
    const controller = new AbortController()
    attempt.current = controller
    setBusy(true)
    try {
      const result = await registrationRequest<{ preferredName: string }>(token, {
        action: 'update-profile', preferredName: preference.value,
      }, controller.signal)
      if (controller.signal.aborted) return
      if (result.preferredName !== preference.value) throw new Error('Your change could not be confirmed. Please try again.')
      setSaved(true)
      dialog.current?.close()
      refresh()
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Your preferred name could not be saved.')
    } finally {
      attempt.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return <>
    <button ref={trigger} className="secondary-button" type="button" onClick={open}>Edit profile</button>
    <p className="profile-feedback" role="status">{saved ? 'Profile changes saved.' : ''}</p>
    <dialog ref={dialog} className="profile-dialog" aria-labelledby="profile-edit-heading"
      onCancel={event => { if (attempt.current) event.preventDefault() }} onClose={() => trigger.current?.focus()}>
      <form className="profile-dialog-content" onSubmit={event => void save(event)}>
        <h2 id="profile-edit-heading">Edit profile</h2>
        <label className="profile-edit-field" htmlFor="preferred-name">Preferred name (optional)
          <input ref={field} id="preferred-name" autoComplete="nickname" value={draft} maxLength={maxPreferredNameLength}
            disabled={busy} aria-invalid={Boolean(invalid)} aria-describedby={invalid ? 'preferred-name-error preferred-name-note' : 'preferred-name-note'}
            onChange={event => { setDraft(event.target.value); setInvalid('') }} />
        </label>
        <p className="muted" id="preferred-name-note">Leave blank to clear your preferred name.</p>
        {invalid && <p className="profile-error" id="preferred-name-error" role="alert">{invalid}</p>}
        {error && <p className="profile-error" role="alert">{error}</p>}
        <div className="profile-actions">
          <button className="primary-button" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
          <button className="secondary-button" type="button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
        </div>
      </form>
    </dialog>
  </>
}

type DocumentState = { url: string; pdf: boolean } | { error: string } | null

function ProfileDocument({ token }: { token: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const attempt = useRef<AbortController | null>(null)
  const objectUrl = useRef('')
  const [documentState, setDocumentState] = useState<DocumentState>(null)

  useEffect(() => () => {
    attempt.current?.abort()
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
  }, [])

  async function load() {
    attempt.current?.abort()
    const controller = new AbortController()
    attempt.current = controller
    setDocumentState(null)
    try {
      const file = await readOwnRegistrationDocument(token, controller.signal)
      if (controller.signal.aborted) return
      objectUrl.current = URL.createObjectURL(file)
      setDocumentState({ url: objectUrl.current, pdf: file.type === 'application/pdf' })
    } catch (failure) {
      if (!controller.signal.aborted) setDocumentState({ error: failure instanceof Error ? failure.message : 'Your registration document could not be loaded.' })
    }
  }

  function close() {
    attempt.current?.abort()
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    objectUrl.current = ''
    setDocumentState(null)
    trigger.current?.focus()
  }

  return <>
    <button ref={trigger} className="secondary-button" type="button" onClick={() => { dialog.current?.showModal(); void load() }}>
      View submitted document
    </button>
    <dialog ref={dialog} className="profile-dialog profile-document" aria-labelledby="profile-document-heading" onClose={close}>
      <div className="profile-dialog-content">
        <div className="profile-document-heading">
          <h2 id="profile-document-heading">Submitted registration form</h2>
          <button className="secondary-button" type="button" onClick={() => dialog.current?.close()}>Close</button>
        </div>
        {!documentState ? <p role="status">Loading your document…</p> : 'error' in documentState ? <>
          <p className="profile-error" role="alert">{documentState.error}</p>
          <button className="secondary-button" type="button" onClick={() => void load()}>Retry document</button>
        </> : documentState.pdf ? <a className="text-link" href={documentState.url} target="_blank" rel="noopener noreferrer">Open PDF in a new tab</a>
          : <img src={documentState.url} alt="Your submitted Certificate of Registration" />}
      </div>
    </dialog>
  </>
}

export default function ApprovedProfile(props: ProfileProps) {
  const application = props.preview ? undefined : props.application
  const email = props.preview ? undefined : props.email
  const personal = application?.personal
  const academic = application?.academic
  const middleName = recordedText(personal?.middleName)
  const suffix = recordedText(personal?.suffix)
  const firstName = recordedText(personal?.firstName)
  const lastName = recordedText(personal?.lastName)
  const studentNumber = recordedText(personal?.studentNumber)
  const fullName = [firstName, middleName, lastName, suffix].filter(Boolean).join(' ')
  const initials = [firstName, lastName].map(name => name?.match(/\p{L}\p{M}*/u)?.[0]).join('').toUpperCase()
  const program = programName(application?.original)
  const approved = application?.status === 'approved'
  const linkPrefix = props.preview ? '/preview' : ''

  return <div className="approved-profile">
    <header className="page-heading">
      <h1>My profile</h1>
    </header>
    <div className="profile-header">
      <div className="profile-avatar" aria-hidden="true">{initials || <UserRound className="ui-icon" />}</div>
      <div className="profile-header-details">
        <p className="profile-name">{fullName || 'Name not recorded'}</p>
        {studentNumber && <p className="font-mono">{studentNumber}</p>}
        {program && <p>{program}</p>}
        {approved && <span className="registration-status registration-status--approved">Active student account</span>}
      </div>
    </div>
    <div className="profile-sections">
      <section aria-labelledby="profile-identity">
        <h2 id="profile-identity">Personal information</h2>
        <dl className="profile-details">
          <ProfileField label="First name">{firstName}</ProfileField>
          {middleName && <ProfileField label="Middle name">{middleName}</ProfileField>}
          <ProfileField label="Last name">{lastName}</ProfileField>
          {suffix && <ProfileField label="Suffix">{suffix}</ProfileField>}
          <ProfileField label="Student number" identifier>{studentNumber}</ProfileField>
          <ProfileField label="Preferred name">{props.preview ? undefined : recordedText(props.preferredName)}</ProfileField>
        </dl>
        {!props.preview && approved && props.token && props.refresh && <ProfileEditor token={props.token} preferredName={props.preferredName} refresh={props.refresh} />}
      </section>
      <section aria-labelledby="profile-academic">
        <h2 id="profile-academic">Academic record</h2>
        <dl className="profile-details">
          <ProfileField label="Program">{program}</ProfileField>
          <ProfileField label="School year / semester">{recordedText(academic?.schoolYearSemester)}</ProfileField>
          <ProfileField label="Block / section">{recordedText(academic?.section)}</ProfileField>
          <ProfileField label="Course number" identifier>{recordedText(academic?.courseNumber)}</ProfileField>
          <ProfileField label="Total units">{recordedText(academic?.totalUnits)}</ProfileField>
        </dl>
        <a className="text-link" href={`${linkPrefix}/schedule`}>View subjects in My Schedule</a>
      </section>
      <section aria-labelledby="profile-account">
        <h2 id="profile-account">Account information</h2>
        <dl className="profile-details">
          <ProfileField label="RTU Google email">{recordedText(email)}</ProfileField>
          <ProfileField label="Google email verification">{approved && recordedText(email) ? 'Verified' : undefined}</ProfileField>
        </dl>
      </section>
      <section aria-labelledby="profile-verification">
        <h2 id="profile-verification">Registration and verification</h2>
        <dl className="profile-details">
          <ProfileField label="Application status">
            {approved ? <span className="registration-status registration-status--approved">Approved</span> : undefined}
          </ProfileField>
          <ProfileField label="Submitted">{formatRegistrationTimestamp(application?.submitted_at)}</ProfileField>
          <ProfileField label="Approved on">{formatRegistrationTimestamp(application?.reviewed_at)}</ProfileField>
        </dl>
        <div className="profile-actions">
          {!props.preview && approved && props.token && <ProfileDocument key={application.version} token={props.token} />}
          <a className="text-link" href={`${linkPrefix}/verification`}>View application status</a>
        </div>
      </section>
    </div>
  </div>
}
