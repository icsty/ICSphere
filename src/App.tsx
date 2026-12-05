import { useEffect, useRef, useState } from 'react'
import { StudentLayout } from './components/StudentLayout'
import { HelpChat } from './components/HelpChat'
import { lazy, Suspense } from 'react'
import { useAuth } from './hooks/useAuth'
import { navigate, readRoute, resolveScreen } from './lib/navigation'
import LandingPage from './pages/LandingPage'
import ApprovedDashboard from './pages/ApprovedDashboard'
import ApprovedProfile from './pages/ApprovedProfile'
import { DashboardAnnouncements, StudentScreen } from './pages/StudentScreens'
import { ApplicantLayout } from './components/ApplicantLayout'
import { ThemeSelect } from './components/ThemeSelect'
import { Onboarding, Verification } from './pages/ApplicantScreens'
import type { RegistrationReceipt } from './pages/RegistrationSubmission'
import { useRegistrationAccount } from './hooks/useRegistrationAccount'
import { AcademicResources, AdminResources } from './pages/AcademicResources'
import { EnrollmentGuides } from './pages/EnrollmentGuides'

const AdminDashboard = lazy(() => import('./pages/AdminDashboard'))
const AdminAnnouncements = lazy(() => import('./pages/AdminAnnouncements'))
const RegistrationReview = lazy(() => import('./pages/RegistrationReview'))
const ApprovedSchedule = lazy(() => import('./pages/ApprovedSchedule').then(module => ({ default: module.ApprovedSchedule })))
const UpcomingClasses = lazy(() => import('./pages/ApprovedSchedule').then(module => ({ default: module.UpcomingClasses })))

function App() {
  const auth = useAuth()
  const [location, setLocation] = useState(() => ({ path: readRoute(window.location.pathname), search: window.location.search }))
  const route = location.path
  const [submissionReceipt, setSubmissionReceipt] = useState<{ userId: string; receipt: RegistrationReceipt } | null>(null)
  const userId = auth.session?.user.id
  const skipRegistrationLookup = import.meta.env.DEV && (route === '/preview/profile' || route === '/preview/dashboard')
  const registration = useRegistrationAccount(auth, !skipRegistrationLookup)
  const previousSession = useRef(false)
  const account = registration.data
  const application = account?.application
  const approved = !registration.error && account?.role === 'STUDENT' && application?.status === 'approved'
  const administrator = !registration.error && account?.role === 'ADMIN'
  const screen = resolveScreen(route, import.meta.env.DEV, Boolean(auth.session), approved, administrator)
  const applicantScreen = screen.path === '/onboarding' || screen.path === '/verification'
  const checkingAccount = Boolean(auth.session && registration.loading && !account && !screen.preview && !applicantScreen)
  const profileLoadError = screen.path === '/profile' && !screen.preview && Boolean(auth.session && registration.error)

  useEffect(() => { window.dispatchEvent(new Event('icsphere:ready')) }, [])

  useEffect(() => {
    function onPopState() {
      const path = readRoute(window.location.pathname)
      if (path !== '/verification') setSubmissionReceipt(null)
      setLocation({ path, search: window.location.search })
    }
    function onLinkClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = event.target instanceof Element ? event.target.closest('a') : null
      if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return
      const url = new URL(link.href)
      if (url.origin !== window.location.origin || url.hash) return
      event.preventDefault()
      navigate(`${url.pathname}${url.search}`)
      window.scrollTo(0, 0)
    }
    window.addEventListener('popstate', onPopState)
    document.addEventListener('click', onLinkClick)
    return () => {
      window.removeEventListener('popstate', onPopState)
      document.removeEventListener('click', onLinkClick)
    }
  }, [])

  useEffect(() => {
    if (auth.loading || (auth.session && registration.loading)) return
    const signedIn = Boolean(auth.session)
    if (signedIn && (route === '/login' || (!previousSession.current && route === '/'))) {
      navigate(administrator ? '/admin' : approved ? '/dashboard' : application ? '/verification' : '/onboarding', true)
    }
    if (!signedIn && previousSession.current) navigate('/', true)
    previousSession.current = signedIn
  }, [route, auth.session, auth.loading, registration.loading, administrator, approved, application])

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (route === '/') {
        document.title = 'ICSphere — Student portal'
        return
      }
      const heading = document.querySelector<HTMLElement>('.workspace-main h1, .applicant-main h1, .route-message h1')
      document.title = `${heading?.textContent || 'Student account'} — ICSphere`
      heading?.setAttribute('tabindex', '-1')
      heading?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [route, auth.loading, auth.session, checkingAccount, profileLoadError, screen.access])

  if (route === '/') return <LandingPage auth={auth} />

  if (auth.loading) return <main className="route-message"><ThemeSelect /><h1>Checking your session…</h1><p role="status">Please wait while your account session is restored.</p></main>
  if (profileLoadError) return <main className="route-message">
    <ThemeSelect />
    <a className="wordmark" href="/">ICSphere<span className="brand-period">.</span></a>
    <h1>Your profile could not be loaded.</h1>
    <p role="alert">{registration.error}</p>
    <button className="secondary-button" disabled={registration.loading} onClick={registration.refresh}>
      {registration.loading ? 'Retrying…' : 'Retry account check'}
    </button>
  </main>
  if (checkingAccount) return <main className="route-message"><ThemeSelect /><h1>Checking your account…</h1><p role="status">Retrieving your registration and access status.</p></main>

  if (screen.access !== 'screen') {
    const missing = screen.access === 'missing'
    const signIn = screen.access === 'signin'
    return <main className="route-message">
      <ThemeSelect />
      <a className="wordmark" href="/">ICSphere<span className="brand-period">.</span></a>
      <h1>{missing ? 'Page not found.' : signIn ? 'Sign in to continue.' : 'Student access requires approval.'}</h1>
      <p>{missing ? 'This page is not available. Return to ICSphere to continue.' : signIn ? 'Use your Google account to begin your registration.' : 'Your account is signed in, but student approval has not been confirmed. Registration and verification are the next steps.'}</p>
      {signIn ? <button className="primary-button" disabled={!auth.configured || Boolean(auth.action)} onClick={() => void auth.signIn()}>{auth.action === 'signin' ? 'Opening Google…' : 'Continue with Google'}</button> : <a className="primary-button" href={missing ? '/' : '/onboarding'}>{missing ? 'Back to ICSphere' : 'Go to registration'}</a>}
      {signIn && !auth.configured && <p>Google sign-in is unavailable in this environment.</p>}
      <p className="auth-message" role="status">{auth.message}</p>
      {registration.error && <><p role="alert">{registration.error}</p><button className="secondary-button" onClick={registration.refresh}>Retry account check</button></>}
    </main>
  }

  if (screen.path === '/login') return <main className="route-message login-page">
    <a className="wordmark" href="/">ICSphere<span className="brand-period">.</span></a>
    <ThemeSelect />
    {auth.session ? <p role="status">Opening your portal…</p> : <div className="login-card">
      <h1>Sign in to ICSphere</h1>
      <p>Use your Google account to continue to the student portal.</p>
      <button className="primary-button" type="button" disabled={!auth.configured || Boolean(auth.action)} onClick={() => void auth.signIn()}>
        {auth.action === 'signin' ? 'Opening Google…' : 'Continue with Google'}
      </button>
      {!auth.configured && <p role="alert">Google sign-in is unavailable in this environment.</p>}
      <p className="auth-message" role="status">{auth.message}</p>
      <a className="text-link" href="/">Back to home</a>
    </div>}
  </main>

  if (administrator && screen.path.startsWith('/admin')) return <ApplicantLayout auth={auth} path={screen.path} preview={false}>
    <Suspense fallback={<p role="status">Loading administration…</p>}>
      {screen.path === '/admin' && <AdminDashboard key={userId} token={auth.session?.access_token || ''} />}
      {screen.path === '/admin/announcements' && <AdminAnnouncements />}
      {screen.path === '/admin/resources' && <AdminResources key={userId} token={auth.session?.access_token || ''} />}
      {screen.path === '/admin/enrollment' && <EnrollmentGuides key={userId} admin token={auth.session?.access_token} />}
      {screen.path === '/admin/registrations' && <RegistrationReview key={userId} auth={auth}
        requestedId={new URLSearchParams(location.search).get('application')} />}
    </Suspense>
  </ApplicantLayout>

  if (applicantScreen) {
    return <ApplicantLayout auth={auth} path={screen.path} preview={screen.preview}>
      {screen.path === '/onboarding' ? <Onboarding key={userId || 'preview'} auth={auth} preview={screen.preview}
        registration={screen.preview ? undefined : registration} onConfirmed={receipt => {
          if (!userId) return
          setSubmissionReceipt({ userId, receipt })
          registration.refresh()
          navigate('/verification', true)
        }} /> : <Verification auth={auth} preview={screen.preview} registration={screen.preview ? undefined : registration}
        receipt={!screen.preview && submissionReceipt?.userId === userId ? submissionReceipt?.receipt : undefined} />}
    </ApplicantLayout>
  }

  let studentContent = <StudentScreen key={screen.path} path={screen.path} auth={auth} preview={screen.preview} />
  if (screen.preview && screen.path === '/profile') studentContent = <ApprovedProfile key="preview" preview />
  if (!screen.preview && approved && application?.status === 'approved' && auth.session) {
    if (screen.path === '/profile') studentContent = <ApprovedProfile key={auth.session.user.id} application={application}
      email={auth.session.user.email} token={auth.session.access_token} preferredName={account?.preferredName} refresh={registration.refresh} />
    if (screen.path === '/dashboard') studentContent = <ApprovedDashboard application={application} preferredName={account?.preferredName}
      upcoming={<UpcomingClasses application={application} token={auth.session.access_token} />} announcements={<DashboardAnnouncements auth={auth} />} />
    if (screen.path === '/schedule') studentContent = <ApprovedSchedule application={application} token={auth.session.access_token} />
    if (screen.path === '/resources') studentContent = <AcademicResources key={userId} token={auth.session.access_token}
      subjects={application.academic.subjects.map(subject => subject.code)} />
    if (screen.path === '/enrollment') studentContent = <EnrollmentGuides key={userId} token={auth.session.access_token} />
  }

  return <StudentLayout auth={auth} path={screen.path} preview={screen.preview}>
    <Suspense fallback={<p role="status">Loading your academic information…</p>}>
      {studentContent}
    </Suspense>
    <HelpChat key={screen.path} token={!screen.preview && approved ? auth.session?.access_token : undefined} />
  </StudentLayout>
}

export default App
