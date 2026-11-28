import { useEffect, useRef, useState, type FormEvent } from 'react'
import { maxRegistrationPhotoBytes, registrationRequest, validatePersonal, type AccountStatus, type PersonalDetails } from '../lib/registration'

export type RegistrationSubmissionProps = {
  token: string
  email: string
  onSubmitted: () => void
}

const nameFields = {
  lastName: 'Last name', firstName: 'Given name(s)', middleName: 'Middle name (optional)', suffix: 'Suffix (optional)',
} as const
const nameKeys = Object.keys(nameFields) as (keyof typeof nameFields)[]

async function submissionPhoto(file: File) {
  const image = await createImageBitmap(file)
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

export default function RegistrationSubmission({ token, email, onSubmitted, file, scannedName }: RegistrationSubmissionProps & {
  file: File
  scannedName: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const attempt = useRef<AbortController | null>(null)
  const submissionId = useRef<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [personal, setPersonal] = useState<PersonalDetails | null>(null)
  const comma = scannedName.indexOf(',')
  const details = personal ?? {
    lastName: comma < 0 ? '' : scannedName.slice(0, comma).trim(),
    firstName: comma < 0 ? '' : scannedName.slice(comma + 1).trim(),
    middleName: '', suffix: '', studentNumber: email.split('@')[0],
  }

  useEffect(() => () => attempt.current?.abort(), [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (attempt.current) return
    const valid = validatePersonal(details, email)
    if (!valid.valid) {
      setError(Object.values(valid.errors)[0] || 'Check your name details.')
      return
    }
    const controller = new AbortController()
    attempt.current = controller
    setBusy(true)
    setError('')
    try {
      const photo = await submissionPhoto(file)
      submissionId.current ??= crypto.randomUUID()
      const response = await registrationRequest<{ status: AccountStatus }>(token, {
        action: 'submit-for-review', submissionId: submissionId.current, personal: valid.value, photo,
      }, controller.signal)
      if (!['pending', 'approved', 'rejected', 'deactivated'].includes(response.status))
        throw new Error('Submission could not be confirmed. Try submitting again.')
      if (!controller.signal.aborted) onSubmitted()
    } catch (failure) {
      if (!controller.signal.aborted)
        setError(failure instanceof Error ? failure.message : 'Submission could not be confirmed. Try submitting again.')
    } finally {
      attempt.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return <>
    <div className="scanner-toolbar">
      <button ref={trigger} type="button" className="primary-button" onClick={() => dialog.current?.showModal()}>Submit for review</button>
    </div>
    <dialog ref={dialog} className="scanner-form-dialog" aria-labelledby="registration-submit-title"
      onCancel={event => { if (busy) event.preventDefault() }} onClose={() => trigger.current?.focus()}>
      <form className="scanner-workspace" onSubmit={event => void submit(event)}>
        <h3 id="registration-submit-title">Submit your registration</h3>
        <p>Check your name as printed on the form. Submitting sends a private copy of this photo to the administrator, who will verify your registration and schedule.</p>
        <p>Student number <span className="font-mono">{email.split('@')[0]}</span></p>
        <fieldset className="registration-name-grid" disabled={busy}>
          <legend className="sr-only">Name on the registration form</legend>
          {nameKeys.map(key => <label key={key}>{nameFields[key]}
            <input value={details[key]} required={key === 'lastName' || key === 'firstName'} maxLength={key === 'suffix' ? 20 : 80}
              onChange={event => setPersonal({ ...details, [key]: event.target.value })} />
          </label>)}
        </fieldset>
        {error && <p className="scanner-feedback" role="alert">{error}</p>}
        {busy && <p role="status">Submitting your photo…</p>}
        <div className="scanner-toolbar">
          <button className="primary-button" type="submit" disabled={busy}>Send to administrator</button>
          <button className="secondary-button" type="button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
        </div>
      </form>
    </dialog>
  </>
}
