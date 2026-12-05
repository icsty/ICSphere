import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { maxRegistrationPhotoBytes, registrationRequest, RegistrationRequestError, validatePersonal,
  type AccountStatus, type Application, type PersonalDetails, type RegistrationAccount } from '../lib/registration'
import { splitRegistrationName, type Field } from '../lib/scanner/registrationForm'

type ApplicationSnapshot = Pick<Application, 'id' | 'version' | 'submitted_at'>

export type RegistrationReceipt = {
  source: 'submission' | 'status-check'
  status: AccountStatus
}

export type RegistrationSubmissionProps = {
  token: string
  email: string
  eligible: boolean
  previousApplication: ApplicationSnapshot | null
  onConfirmed: (receipt: RegistrationReceipt) => void
  onLockChange: (locked: boolean) => void
}

type PendingSubmission = {
  previous: ApplicationSnapshot | null
  payload: { action: 'submit-for-review'; submissionId: string; personal: PersonalDetails; photo: string }
}

const progressMessages = {
  preparing: 'Preparing your private JPEG…',
  sending: 'Uploading and waiting for confirmation…',
  checking: 'Checking your saved application status…',
} as const

type SubmissionFeedback =
  | { stage: 'idle' | 'ready-to-retry' }
  | { stage: keyof typeof progressMessages }
  | { stage: 'error' | 'unconfirmed'; message: string }

function isAccountStatus(value: unknown): value is AccountStatus {
  return value === 'pending' || value === 'approved' || value === 'rejected' || value === 'deactivated'
}

function matchesPreviousRejection(application: ApplicationSnapshot & { status: AccountStatus }, previous: ApplicationSnapshot | null) {
  return application.status === 'rejected' && previous && application.id === previous.id &&
    application.version === previous.version && application.submitted_at === previous.submitted_at
}

const nameFields = {
  lastName: 'Last name', firstName: 'Given name(s)', middleName: 'Middle name (optional)', suffix: 'Suffix (optional)',
} as const
const nameKeys = Object.keys(nameFields) as (keyof typeof nameFields)[]
type NameReview = { source: Field | undefined; fields: Pick<PersonalDetails, keyof typeof nameFields>; confirmed: boolean }

async function submissionPhoto(file: File) {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error('This photo could not be opened for submission. Replace it with a clear JPEG or PNG of the full form.')
  })
  const canvas = document.createElement('canvas')
  try {
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('This browser could not prepare the photo.')
    // Encode a copy of the whole form so the upload omits camera metadata.
    for (const limit of [3000, 2400, 1800]) {
      const scale = Math.min(1, limit / Math.max(image.width, image.height))
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const encoded = canvas.toDataURL('image/jpeg', 0.9)
      const prefix = 'data:image/jpeg;base64,'
      if (!encoded.startsWith(prefix)) break
      const photo = encoded.slice(prefix.length)
      if (photo.length <= maxRegistrationPhotoBytes / 3 * 4) return photo
    }
    throw new Error('This photo could not be prepared within the upload limit. Choose a smaller photo of the full form.')
  } finally {
    image.close()
    canvas.width = 0
    canvas.height = 0
  }
}

export default function RegistrationSubmission({ token, email, eligible, previousApplication, onConfirmed, onLockChange, file, scannedName }: RegistrationSubmissionProps & {
  file: File
  scannedName?: Field
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const status = useRef<HTMLDivElement>(null)
  const primaryAction = useRef<HTMLButtonElement>(null)
  const restoreActionFocus = useRef(false)
  const attempt = useRef<AbortController | null>(null)
  const submissionId = useRef<string | undefined>(undefined)
  const pending = useRef<PendingSubmission | null>(null)
  const [feedback, setFeedback] = useState<SubmissionFeedback>({ stage: 'idle' })
  const [nameReview, setNameReview] = useState<NameReview | null>(null)
  const nameReviewId = useId()
  const { stage } = feedback
  const busy = stage === 'preparing' || stage === 'sending' || stage === 'checking'
  const needsCheck = stage === 'unconfirmed'
  const canRetry = stage === 'ready-to-retry'
  const review = nameReview?.source === scannedName ? nameReview : null
  const { needsReview: ambiguousName, ...suggestedName } = splitRegistrationName(scannedName)
  const name = review?.fields ?? suggestedName
  const mustConfirmName = ambiguousName && !review?.confirmed
  const nameFieldsDisabled = busy || needsCheck || canRetry || !eligible
  const details = { ...name, studentNumber: email.split('@')[0] }

  useEffect(() => () => attempt.current?.abort(), [])
  useEffect(() => {
    if (busy) {
      restoreActionFocus.current = true
      status.current?.focus()
    } else if (restoreActionFocus.current) {
      restoreActionFocus.current = false
      if (dialog.current?.open) primaryAction.current?.focus()
    }
  }, [busy])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (attempt.current || (canRetry ? !pending.current : !eligible || pending.current)) return
    if (!canRetry && mustConfirmName) {
      setFeedback({ stage: 'error', message: 'Confirm your name fields against the registration form.' })
      return
    }
    const valid = canRetry ? undefined : validatePersonal(details, email)
    if (valid && !valid.valid) {
      setFeedback({ stage: 'error', message: Object.values(valid.errors)[0] || 'Check your name details.' })
      return
    }
    const controller = new AbortController()
    attempt.current = controller
    onLockChange(true)
    let confirmed: RegistrationReceipt | undefined
    try {
      if (valid) {
        const previous = previousApplication && {
          id: previousApplication.id, version: previousApplication.version, submitted_at: previousApplication.submitted_at,
        }
        setFeedback({ stage: 'preparing' })
        const photo = await submissionPhoto(file)
        controller.signal.throwIfAborted()
        submissionId.current ??= crypto.randomUUID()
        pending.current = { previous, payload: {
          action: 'submit-for-review', submissionId: submissionId.current, personal: valid.value, photo,
        } }
      }
      const request = pending.current
      if (!request) return
      setFeedback({ stage: 'sending' })
      const response = await registrationRequest<{ status: unknown }>(token, request.payload, controller.signal)
      if (controller.signal.aborted) return
      if (!isAccountStatus(response.status)) {
        setFeedback({ stage: 'unconfirmed', message: 'The server did not return a recognized application status.' })
        return
      }
      confirmed = { source: 'submission', status: response.status }
    } catch (failure) {
      if (controller.signal.aborted) return
      const rejectedInput = !canRetry && failure instanceof RegistrationRequestError && [400, 413, 415].includes(failure.status)
      if (!pending.current || rejectedInput) {
        pending.current = null
        onLockChange(false)
        setFeedback({ stage: 'error', message: failure instanceof Error ? failure.message : 'The private JPEG could not be prepared. Try again or replace the photo.' })
      } else {
        const message = failure instanceof RegistrationRequestError ? failure.message
          : failure instanceof Error && failure.name === 'TimeoutError' ? 'The server took too long to respond.'
          : 'The request ended before a confirmation was received.'
        setFeedback({ stage: 'unconfirmed', message })
      }
    } finally {
      attempt.current = null
    }
    if (confirmed && !controller.signal.aborted) onConfirmed(confirmed)
  }

  async function checkStatus() {
    const request = pending.current
    if (!request || attempt.current) return
    const controller = new AbortController()
    attempt.current = controller
    setFeedback({ stage: 'checking' })
    let confirmed: RegistrationReceipt | undefined
    try {
      const account = await registrationRequest<RegistrationAccount>(token, undefined, controller.signal)
      if (controller.signal.aborted) return
      const application = account.application
      if (account.role !== 'STUDENT' || (application !== null && (!application || !isAccountStatus(application.status) ||
        typeof application.id !== 'string' || !application.id || !Number.isInteger(application.version) || typeof application.submitted_at !== 'string')))
        throw new Error('The server did not return a usable student application status.')
      if (!application && request.previous) {
        setFeedback({ stage: 'unconfirmed', message: 'Your previous application could not be found. Check your status again.' })
      } else if (!application || matchesPreviousRejection(application, request.previous)) {
        setFeedback({ stage: 'ready-to-retry' })
      } else {
        confirmed = { source: 'status-check', status: application.status }
      }
    } catch (failure) {
      if (!controller.signal.aborted) setFeedback({ stage: 'unconfirmed', message: failure instanceof RegistrationRequestError
        ? failure.message : 'Your saved application status could not be checked. Try checking again when your connection is available.' })
    } finally {
      attempt.current = null
    }
    if (confirmed && !controller.signal.aborted) onConfirmed(confirmed)
  }

  return <>
    {(eligible || busy || needsCheck || canRetry) && <div className="scanner-submit-actions">
      <p className="scanner-caption">{needsCheck || canRetry ? 'Your photo and details are kept for this submission.'
        : 'Use Submit for review to send your application to an administrator.'}</p>
      <div className="scanner-toolbar">
        <button ref={trigger} type="button" className="primary-button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
          {needsCheck || canRetry ? 'Continue submission' : 'Submit for review'}
        </button>
      </div>
    </div>}
    <dialog ref={dialog} className="scanner-form-dialog registration-submit-dialog" aria-labelledby="registration-submit-title"
      onCancel={event => { if (attempt.current) event.preventDefault() }} onClose={() => trigger.current?.focus()}>
      <form className="scanner-workspace" onSubmit={event => void submit(event)}>
        <h3 id="registration-submit-title">Submit your registration</h3>
        <p>Check your name as printed on the form. Submitting sends a private copy of this photo to the administrator, who will verify your registration and schedule.</p>
        <p>Student number <span className="font-mono">{email.split('@')[0]}</span></p>
        {scannedName?.rawText && (ambiguousName || scannedName.rawText !== scannedName.value) &&
          <p className="scanner-caption">OCR name <span>{scannedName.rawText}</span></p>}
        {mustConfirmName && <p className="scanner-feedback" id={nameReviewId}>Check how your name is split. Keep all given names together and enter a middle name only if it appears on your form.</p>}
        <fieldset className="registration-name-grid" disabled={nameFieldsDisabled}>
          <legend className="sr-only">Name on the registration form</legend>
          {nameKeys.map(key => <label key={key}>{nameFields[key]}
            <input value={details[key]} required={key === 'lastName' || key === 'firstName'} maxLength={key === 'suffix' ? 20 : 80}
              onChange={event => setNameReview({ source: scannedName, fields: { ...name, [key]: event.target.value }, confirmed: false })} />
          </label>)}
        </fieldset>
        {ambiguousName && <label className="scanner-edit-confirmation">
          <input type="checkbox" required checked={Boolean(review?.confirmed)} disabled={nameFieldsDisabled}
            aria-describedby={mustConfirmName ? nameReviewId : undefined}
            onChange={event => setNameReview({ source: scannedName, fields: name, confirmed: event.target.checked })} />
          These name fields match my registration form.
        </label>}
        {feedback.stage === 'error' && <p className="scanner-feedback" role="alert">{feedback.message}</p>}
        {feedback.stage === 'unconfirmed' && <div className="scanner-feedback" role="alert">
          <strong>Submission could not be confirmed</strong>
          <p>{feedback.message}</p>
          <p>Check your saved application before retrying. Your selected photo and details are kept here.</p>
        </div>}
        <div className="registration-submission-status" role="status" aria-atomic="true" ref={status} tabIndex={-1}>{busy ? <>
          <strong>{progressMessages[stage]}</strong>
          <div className="scanner-progress-track" aria-hidden="true" />
          {stage === 'sending' && <p>Your application is submitted once the server confirms it.</p>}
        </> : canRetry ? <p>No newer application was found. You can retry with the same photo and details.</p>
          : !eligible && !needsCheck ? <p>Waiting for your account status. Your photo and details are kept here.</p> : null}</div>
        <div className="scanner-toolbar">
          {needsCheck ? <button ref={primaryAction} className="primary-button" type="button" onClick={() => void checkStatus()}>Check application status</button>
            : <button ref={primaryAction} className="primary-button" type="submit" disabled={busy || (!eligible && !canRetry)}>{canRetry ? 'Retry submission' : 'Send to administrator'}</button>}
          <button className="secondary-button" type="button" disabled={busy} onClick={() => { if (!attempt.current) dialog.current?.close() }}>
            {needsCheck || canRetry ? 'Back to scan' : 'Cancel'}
          </button>
        </div>
      </form>
    </dialog>
  </>
}
