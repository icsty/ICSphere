import { lazy, Suspense, useState } from 'react'
import type { AuthState } from '../hooks/useAuth'
import { useRegistrationAccount, type RegistrationState } from '../hooks/useRegistrationAccount'
import { validateInstitutionalEmail } from '../lib/registrationValidation'
import { navigate } from '../lib/navigation'
import { formatRegistrationTimestamp, type AccountStatus } from '../lib/registration'
import { rules as scannerRules } from '../lib/scanner/registrationFormRules'
import type { RegistrationReceipt } from './RegistrationSubmission'

const RegistrationScanner = lazy(() => import('./RegistrationScanner'))
const selectedPhotoLimitMiB = scannerRules.image.maxFileBytes / (1024 * 1024)

const statusCopy = {
    pending: ['Pending Review', 'Your form was submitted for review', 'An administrator will compare your details and schedule with the submitted form. You can access the student portal once your application is approved.'],
    approved: ['Approved', 'You can now access the student portal', 'The administrator approved your registration. Open your dashboard to view your academic information.'],
    rejected: ['Rejected', 'Correct and resubmit your registration', 'Use any administrator feedback below to correct your registration, then return to the scanner to submit your form again.'],
    deactivated: ['Deactivated', 'Your student access is deactivated', 'Contact ICSphere if you have questions about this decision.'],
} as const

const progressByStatus: Record<AccountStatus | 'not-submitted', {
  current?: 'submission' | 'verification'
  submission: string
  verification: string
  approval: string
}> = {
  'not-submitted': { current: 'submission', submission: 'Ready to submit', verification: 'Upcoming', approval: 'Upcoming' },
  pending: { current: 'verification', submission: 'Submitted', verification: 'Awaiting review', approval: 'Awaiting decision' },
  approved: { submission: 'Submitted', verification: 'Verified', approval: 'Approved' },
  rejected: { current: 'submission', submission: 'Resubmission needed', verification: 'Correction requested', approval: 'Awaiting resubmission' },
  deactivated: { submission: 'Submitted', verification: 'Verified', approval: 'Access deactivated' },
}

function RegistrationProgress({ auth, preview, state }: { auth?: AuthState; preview: boolean; state: RegistrationState }) {
  const signedIn = !preview && Boolean(auth?.session && !validateInstitutionalEmail(auth.session.user.email).error)
  const application = state.data?.application
  const progress = signedIn && !state.error && state.data?.role === 'STUDENT' && (application || !state.loading)
    ? progressByStatus[application?.status ?? 'not-submitted']
    : undefined
  const steps = [
    { id: 'sign-in', label: 'Google Sign-in', status: signedIn ? 'Signed in' : undefined },
    { id: 'submission', label: 'Document Submission', status: progress?.submission },
    { id: 'verification', label: 'Document Verification', status: progress?.verification },
    { id: 'approval', label: 'Administrator Approval', status: progress?.approval },
  ]

  return <section className="registration-progress" aria-labelledby="registration-progress-title">
    <h2 id="registration-progress-title">Registration progress</h2>
    <ol className="registration-progress-list" role="list">
      {steps.map((step, index) => <li key={step.id} aria-current={step.id === progress?.current ? 'step' : undefined}>
        <span className="registration-step-number" aria-hidden="true">{index + 1}</span>
        <div>
          <span className="registration-step-label">{step.label}</span>
          {step.status && <span className="registration-step-status">{step.status}</span>}
        </div>
      </li>)}
    </ol>
  </section>
}

export function Onboarding({ auth, preview, registration, onConfirmed }: {
  auth: AuthState; preview: boolean; registration?: RegistrationState; onConfirmed?: (receipt: RegistrationReceipt) => void
}) {
  const local = useRegistrationAccount(auth, !registration && !preview)
  const [submissionLocked, setSubmissionLocked] = useState(false)
  const state = registration || local
  const application = state.data?.application
  const account = validateInstitutionalEmail(auth.session?.user.email)

  if (account.error && (auth.session || !preview)) return <>
    <header className="applicant-heading"><h1>Use your RTU student account</h1><p>Sign out and choose your institutional Google account.</p></header>
    <div className="notice" role="alert">{account.error}</div>
  </>
  if (!submissionLocked && application && application.status !== 'rejected') return <Verification preview={preview} auth={auth} registration={state}/>

  const eligible = !state.error && state.data?.role === 'STUDENT' && (!application || application.status === 'rejected')
  const submission = !preview && auth.session ? {
    token: auth.session.access_token, email: account.value,
    eligible, previousApplication: application?.status === 'rejected' ? application : null,
    onConfirmed: onConfirmed ?? (() => { state.refresh(); navigate('/verification', true) }),
    onLockChange: setSubmissionLocked,
  } : undefined

  return <>
    <header className="applicant-heading registration-screen-heading">
      <h1>Scan your registration form</h1>
      <p>Use a photo of your official RTU Registration/Assessment Form. You’ll review the scan before sending your form to an administrator.</p>
    </header>
    <RegistrationProgress auth={auth} preview={preview} state={state} />
    {application?.status === 'rejected' && application.review_reason && <div className="registration-feedback"><strong>Administrator’s reason</strong><p>{application.review_reason}</p></div>}
    {state.error && !preview && <div className="registration-feedback" role="alert"><p>{state.error}</p><button className="text-button" disabled={state.loading} onClick={state.refresh}>Retry connection</button></div>}
    {state.loading && !state.data && !state.error && !preview && <p role="status">Checking your saved application status…</p>}
    <section className="registration-photo-guide" aria-labelledby="registration-photo-guide-title">
      <h2 id="registration-photo-guide-title">Before you take a photo</h2>
      <ul>
        <li>Use good, even lighting and avoid shadows and glare.</li>
        <li>Hold the camera straight and fit the entire form in the frame.</li>
        <li>Check that your student number, name, program code, and every subject row are readable.</li>
      </ul>
    </section>
    <div className="registration-panel">
      <p className="registration-photo-formats">
        <strong>JPEG or PNG recommended · {selectedPhotoLimitMiB} MiB maximum per photo.</strong> Other image formats depend on your browser.
      </p>
      <Suspense fallback={<p role="status">Opening the scanner…</p>}>
        <RegistrationScanner expectedNumber={account.error ? undefined : account.value.split('@')[0]}
          submission={submission} />
      </Suspense>
      {submission && (eligible || submissionLocked) && <p className="registration-photo-privacy">ICSphere removes camera metadata from the private copy the administrator reviews.</p>}
    </div>
    <p className="registration-contact">Need help? <a href="mailto:2024-201182@rtu.edu.ph">Contact ICSphere</a></p>
  </>
}
export function Verification({ preview, auth, registration, receipt }: {
    preview: boolean;
    auth?: AuthState;
    registration?: RegistrationState;
    receipt?: RegistrationReceipt;
}) {
    const local = useRegistrationAccount(auth || { session: null } as AuthState, !registration && !preview);
    const state = registration || local;
    const application = state.data?.application;
    const status = application?.status;
    const showLastConfirmed = receipt && (state.loading || state.error || !application);
    return <>
        <header className="applicant-heading registration-screen-heading">
            <h1>Application status</h1>
            <p>See where your registration stands and what happens next.</p>
        </header>
        <RegistrationProgress auth={auth} preview={preview} state={state} />
        {receipt && <div className="registration-feedback registration-confirmation" role="status">
            <strong>{receipt.source === 'submission' ? 'Registration submission confirmed' : 'Saved application found'}</strong>
            {showLastConfirmed && <p>Last confirmed status <span className={`registration-status registration-status--${receipt.status}`}>{statusCopy[receipt.status][0]}</span></p>}
        </div>}
        <section className="registration-panel status-summary" aria-busy={state.loading}>
            {state.error || (receipt && !state.loading && !application) ? <>
                <h2>Your status could not be loaded</h2>
                <p role="alert">{state.error || 'The latest application details are unavailable. Check your status again.'}</p>
                {!preview && <button className="text-button" disabled={state.loading} onClick={state.refresh}>
                    {state.loading ? 'Checking…' : 'Check application status'}
                </button>}
            </> : state.loading ? <>
                <h2>Checking your application…</h2>
                <p role="status">Retrieving your saved registration status.</p>
            </> : application && status ? <>
                <span className={`registration-status registration-status--${status}`}>{statusCopy[status][0]}</span>
                <h2>{statusCopy[status][1]}</h2>
                <p>{statusCopy[status][2]}</p>
                {application.review_reason && <div className="registration-feedback">
                    <strong>Administrator’s reason</strong>
                    <p>{application.review_reason}</p>
                </div>}
                <dl className="registration-identity">
                    <div><dt>Submitted</dt><dd>{formatRegistrationTimestamp(application.submitted_at)}</dd></div>
                    {status === 'approved' && <div><dt>Approved on</dt><dd>{formatRegistrationTimestamp(application.reviewed_at)}</dd></div>}
                    <div><dt>Student number</dt><dd className="font-mono">{application.personal.studentNumber}</dd></div>
                </dl>
                {status === 'approved' && <div className="flex justify-start">
                    <a className="primary-button" href="/dashboard">Open dashboard</a>
                </div>}
                {status === 'rejected' && <a className="primary-button" href="/onboarding">Open registration scanner</a>}
                {status === 'pending' && <button type="button" className="secondary-button" onClick={state.refresh}>Check for updates</button>}
            </> : <>
                <span className="status-label">No application submitted</span>
                <h2>Your registration has not been submitted.</h2>
                <p>Choose or take a photo of your official RTU Registration/Assessment Form and follow the scanner instructions to submit it.</p>
                <a className="primary-button" href={`${preview ? '/preview' : ''}/onboarding`}>Continue registration</a>
            </>}
        </section>
        <p className="registration-contact">Questions about your application? <a href="mailto:2024-201182@rtu.edu.ph">Contact ICSphere</a></p>
    </>;
}
