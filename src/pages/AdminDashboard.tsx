import { useEffect, useState } from 'react'
import { formatRegistrationTimestamp, registrationQueue, type RegistrationQueue } from '../lib/registration'

export default function AdminDashboard({ token }: { token: string }) {
  const [pending, setPending] = useState<RegistrationQueue['applications'] | null>(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    registrationQueue(token, 'pending', 0, controller.signal).then(({ applications }) => {
      if (!controller.signal.aborted) setPending(applications.slice(0, 5))
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Pending applications could not be loaded.')
    })
    return () => controller.abort()
  }, [token, revision])

  return (
    <>
      <header className="page-heading">
        <p className="section-kicker">Administration</p>
        <h1>Admin dashboard</h1>
        <p>
          Manage student registrations and keep the department
          informed through academic announcements.
        </p>
      </header>

      <section className="admin-pending" aria-labelledby="pending-registration-heading">
        <h2 id="pending-registration-heading">Pending registrations</h2>
        {error ? <div className="registration-feedback">
          <p role="alert">{error}</p>
          <button type="button" className="text-button" onClick={() => { setError(''); setPending(null); setRevision(value => value + 1) }}>Retry</button>
        </div> : pending === null ? <p role="status">Loading pending registrations…</p>
          : pending.length === 0 ? <p>No pending applications.</p>
            : <ul className="registration-review-list">{pending.map(application => <li key={application.id}>
              <div><strong>{application.personal.lastName}, {application.personal.firstName}</strong>
                <p className="muted">Submitted {formatRegistrationTimestamp(application.submitted_at)}</p>
              </div>
              <a className="secondary-button" href={`/admin/registrations?application=${encodeURIComponent(application.id)}`}
                aria-label={`Review application for ${application.personal.firstName} ${application.personal.lastName}`}>Review application</a>
            </li>)}</ul>}
        <a className="text-button" href="/admin/registrations">View registration queue</a>
      </section>

      <section className="quick-links admin-quick-links">
        <h2>Administration</h2>

        <a href="/admin/announcements">
          <strong>Manage announcements</strong>
          <span>
            Create, edit, publish, and manage academic announcements.
          </span>
        </a>
        <a href="/admin/resources"><strong>Manage academic resources</strong><span>Publish files and links for student courses.</span></a>
        <a href="/admin/enrollment"><strong>Manage enrollment guides</strong><span>Publish procedures and requirements by term.</span></a>
      </section>
    </>
  )
}
