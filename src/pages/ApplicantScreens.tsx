import { lazy, Suspense } from 'react'
import type { AuthState } from '../hooks/useAuth'
import { useRegistrationAccount, type RegistrationState } from '../hooks/useRegistrationAccount'
import { validateInstitutionalEmail } from '../lib/registrationValidation'
import { navigate } from '../lib/navigation'
import { formatRegistrationTimestamp } from '../lib/registration'

const RegistrationScanner = lazy(() => import('./RegistrationScanner'))

export function Onboarding({ auth, preview, registration }: { auth: AuthState; preview: boolean; registration?: RegistrationState }) {
  const local = useRegistrationAccount(auth, !registration && !preview)
  const state = registration || local
  const application = state.data?.application
  const account = validateInstitutionalEmail(auth.session?.user.email)

  if (account.error && (auth.session || !preview)) return <>
    <header className="applicant-heading"><h1>Use your RTU student account</h1><p>Sign out and choose your institutional Google account.</p></header>
    <div className="notice" role="alert">{account.error}</div>
  </>
  if (application && application.status !== 'rejected') return <Verification preview={preview} auth={auth} registration={state}/>

  return <>
    <header className="applicant-heading"><h1>Scan your registration form</h1></header>
    {application?.status === 'rejected' && <div className="registration-feedback"><strong>Administrator’s reason</strong><p>{application.review_reason}</p></div>}
    {state.error && !preview && <div className="registration-feedback" role="alert"><p>{state.error}</p><button className="text-button" disabled={state.loading} onClick={state.refresh}>Retry connection</button></div>}
    <div className="registration-panel">
      <Suspense fallback={<p role="status">Opening the scanner…</p>}>
        <RegistrationScanner expectedNumber={account.error ? undefined : account.value.split('@')[0]}
          submission={!preview && auth.session && !state.error && state.data?.role === 'STUDENT' ? {
            token: auth.session.access_token, email: account.value,
            onSubmitted: () => { state.refresh(); navigate('/verification', true) },
          } : undefined} />
      </Suspense>
    </div>
    <p className="registration-contact">Need help? <a href="mailto:2024-201182@rtu.edu.ph">Contact ICSphere</a></p>
  </>
}
export function Verification({ preview, auth, registration }: {
    preview: boolean;
    auth?: AuthState;
    registration?: RegistrationState;
}) {
    const local = useRegistrationAccount(auth || { session: null } as AuthState, !registration && !preview);
    const state = registration || local;
    const application = state.data?.application;
    const status = application?.status;
    const copy = { pending: ['Pending administrator review', 'Your application has been submitted.', 'An administrator will review your details and registration form. Student access is locked until approval.'], approved: ['Approved', 'Your student account is approved.', 'You can now access your academic workspace.'], rejected: ['Rejected', 'Your application needs correction.', 'Read the administrator’s reason below before scanning and submitting your registration again.'], deactivated: ['Deactivated', 'Your student access is deactivated.', 'Contact ICSphere if you need help with this decision.'] } as const;
    return <>
        <header className="applicant-heading">
            <h1>Application status</h1>
            <p>Track your registration and administrator decision.</p>
        </header>
        <section className="registration-panel status-summary" aria-busy={state.loading}>
            {state.error ? <>
                <h2>Your status could not be loaded</h2>
                <p role="alert">{state.error}</p>
                {!preview && <button className="text-button" disabled={state.loading} onClick={state.refresh}>
                    {state.loading ? 'Retrying…' : 'Retry connection'}
                </button>}
            </> : state.loading ? <>
                <h2>Checking your application…</h2>
                <p role="status">Retrieving your saved registration status.</p>
            </> : application && status ? <>
                <span className={`registration-status registration-status--${status}`}>{copy[status][0]}</span>
                <h2>{copy[status][1]}</h2>
                <p>{copy[status][2]}</p>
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
            </> : <>
                <span className="status-label">No application submitted</span>
                <h2>Your registration has not been submitted.</h2>
                <p>Open registration to scan your official RTU form on this device.</p>
                <a className="primary-button" href={`${preview ? '/preview' : ''}/onboarding`}>Continue registration</a>
            </>}
        </section>
        <p className="registration-contact">Questions about your application? <a href="mailto:2024-201182@rtu.edu.ph">Contact ICSphere</a></p>
    </>;
}
