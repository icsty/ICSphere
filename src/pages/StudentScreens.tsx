import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { AuthState } from '../hooks/useAuth'
import { Onboarding, Verification } from './ApplicantScreens'

function PageHeading({ title, description }: 
  { title: string; description: string }) 
  {
  return <header className="page-heading">
    <p className="section-kicker">Student workspace</p>
    <h1>{title}</h1><p>{description}</p></header>
}

function EmptyState({ title, children }: 
  { title: string; children: ReactNode }) 
  {
  return <div className="empty-state">
    <h3>{title}</h3><p>{children}</p></div>
}


function Dashboard({ auth }: { auth: AuthState }) {
  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const accessToken = auth.session?.access_token

  useEffect(() => {
    let cancelled = false

    async function loadAnnouncements() {
      setLoading(true)
      setError('')

      try {
        if (!accessToken) {
          throw new Error('Please sign in to view academic updates.')
        }

        const response = await fetch('/api/announcements', {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        })

        const data = await response.json()

        if (!response.ok) {
          throw new Error(data.error || 'Unable to load announcements.')
        }

        const items: Announcement[] = Array.isArray(data)
          ? data
          : data.announcements ?? []

        if (!cancelled) {
          setAnnouncements(items.slice(0, 3))
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load academic updates.',
          )
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void loadAnnouncements()

    return () => {
      cancelled = true
    }
  }, [accessToken])

  return (
    <>
      <PageHeading
        title="Your academic day"
        description="Here's what's happening with your classes and university updates today."
      />

      <div className="dashboard-grid">
        <section className="schedule-overview">
          <div className="section-title-row">
            <div>
              <h2>Today's classes</h2>
              <p className="dashboard-date">
                {new Date().toLocaleDateString('en-PH', {
                  weekday: 'long',
                  month: 'long',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </p>
            </div>

            <a className="text-link" href="/preview/schedule">
              Full schedule →
            </a>
          </div>

          <EmptyState title="Your schedule starts here.">
            Your class schedule will appear here once your official
            schedule has been connected to ICSphere.
          </EmptyState>

          <div className="week-strip" aria-label="Weekday overview">
            {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(day => (
              <div key={day}>
                <span>{day}</span>
                <p>No entries</p>
              </div>
            ))}
          </div>
        </section>

        <aside className="dashboard-aside">
          <div className="section-title-row">
            <h2>Academic updates</h2>
          </div>

          {loading ? (
            <EmptyState title="Loading updates">
              Fetching the latest university announcements.
            </EmptyState>
          ) : error ? (
            <EmptyState title="Unable to load updates">
              {error}
            </EmptyState>
          ) : announcements.length === 0 ? (
            <EmptyState title="No announcements yet.">
              Published university announcements will appear here.
            </EmptyState>
          ) : (
            <div className="announcement-list">
              {announcements.map(announcement => (
                <article
                  className="announcement-card"
                  key={announcement.id}
                >
                  <span className={`priority-${announcement.priority}`}>
                    {announcement.priority}
                  </span>

                  <h3>{announcement.title}</h3>
                  <p>{announcement.message}</p>

                  <p className="muted">
                    {new Date(
                      announcement.published_at || announcement.created_at,
                    ).toLocaleDateString('en-PH', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </p>
                </article>
              ))}
            </div>
          )}

          <a className="text-link" href="/preview/announcements">
            View all announcements →
          </a>
        </aside>
      </div>

      <section className="quick-links">
        <h2>Plan ahead</h2>

        <a href="/preview/enrollment">
          <strong>Enrollment information</strong>
          <span>University procedures and enrollment guidance</span>
        </a>

        <a href="/preview/resources">
          <strong>Academic resources</strong>
          <span>Learning materials organized around your subjects</span>
        </a>
      </section>
    </>
  )
}



function Schedule() {
  const [view, setView] = useState('Week')
  return <><PageHeading title="My schedule" description="Review your classes and keep extracted details distinguishable from your corrections." />
    <div className="screen-toolbar"><div className="segmented-control" role="group" aria-label="Schedule view">{['Week', 'List'].map(item => 
      <button key={item} aria-pressed={view === item} onClick={() => setView(item)}>{item}</button>)}
      </div><span className="muted">No academic term connected</span></div>
    <section className="schedule-board" aria-label={`${view} schedule`}>
      {view === 'Week' && <div className="schedule-weekdays" aria-hidden="true">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => <span key={day}>{day}</span>)}</div>}
      <EmptyState title="No classes to display">Your extracted schedule will appear here. Original document values will be retained when corrections become available.</EmptyState>
    </section><p className="screen-footnote">Schedule corrections and overlap acknowledgment will be available when schedule data is connected.</p>
  </>
}


type Announcement = {
  id: string
  title: string
  message: string
  priority: 'regular' | 'important' | 'urgent'
  status: 'draft' | 'published'
  created_at: string
  published_at?: string | null
}

function Announcements({ auth }: { auth: AuthState }) {
  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const [filter, setFilter] = useState('All priorities')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const accessToken = auth.session?.access_token

  useEffect(() => {
    let cancelled = false

    async function loadAnnouncements() {
      setLoading(true)
      setError('')

      try {
        if (!accessToken) {
          throw new Error('Please sign in to view announcements.')
        }

        const response = await fetch('/api/announcements', {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        })

        const data = await response.json()

        if (!response.ok) {
          throw new Error(data.error || 'Unable to load announcements.')
        }

        if (!cancelled) {
          setAnnouncements(
            Array.isArray(data) ? data : data.announcements ?? [],
          )
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Something went wrong while loading announcements.',
          )
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void loadAnnouncements()

    return () => {
      cancelled = true
    }
  }, [accessToken])

  const filteredAnnouncements = announcements.filter(announcement => {
    const matchesSearch =
      `${announcement.title} ${announcement.message}`
        .toLowerCase()
        .includes(search.toLowerCase())

    const matchesPriority =
      filter === 'All priorities' ||
      (filter === 'High priority' &&
        ['important', 'urgent'].includes(announcement.priority)) ||
      (filter === 'Regular' &&
        announcement.priority === 'regular')

    return matchesSearch && matchesPriority
  })

  return (
    <>
      <PageHeading
        title="Announcements"
        description="Department updates, ordered so important academic information stays in view."
      />

      <div className="screen-toolbar">
        <label className="search-field">
          Search announcements
          <input
            type="search"
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder="Search by title or topic"
          />
        </label>

        <label className="filter-field">
          Priority
          <select
            value={filter}
            onChange={event => setFilter(event.target.value)}
          >
            <option>All priorities</option>
            <option>High priority</option>
            <option>Regular</option>
          </select>
        </label>
      </div>

      {loading ? (
        <EmptyState title="Loading announcements">
          Please wait while ICSphere retrieves published updates.
        </EmptyState>
      ) : error ? (
        <EmptyState title="Unable to load announcements">
          {error}
        </EmptyState>
      ) : filteredAnnouncements.length === 0 ? (
        <EmptyState
          title={
            search || filter !== 'All priorities'
              ? 'No announcements match these filters'
              : 'No announcements to display'
          }
        >
          Only administrator-published announcements are shown here.
        </EmptyState>
      ) : (
        <div className="announcement-list">
          {filteredAnnouncements.map(announcement => (
            <article className="announcement-card" key={announcement.id}>
              <div className="section-title-row">
                <h2>{announcement.title}</h2>
                <span className={`priority-${announcement.priority}`}>
                  {announcement.priority}
                </span>
              </div>

              <p>{announcement.message}</p>

              <p className="muted">
                Published{' '}
                {new Date(
                  announcement.published_at || announcement.created_at,
                ).toLocaleDateString('en-PH', {
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })}
              </p>
            </article>
          ))}
        </div>
      )}

      {(search || filter !== 'All priorities') && (
        <button
          className="text-button"
          onClick={() => {
            setSearch('')
            setFilter('All priorities')
          }}
        >
          Clear filters
        </button>
      )}
    </>
  )
}


function Enrollment() {
  return (
    <>
      <PageHeading
        title="Enrollment Guide"
        description="Access the official university enrollment procedure and guidance for the academic term."
      />

      <div className="screen-columns">
        <section>
          <h2>Enrollment procedure</h2>

          <div className="enrollment-video">
            <div className="video-placeholder">
              <div className="video-play-icon">
                <span>▶</span>
              </div>
              <p>Official enrollment video</p>
              <span>Video coming soon</span>
            </div>

            <div className="video-controls">
              <button type="button" disabled aria-label="Play video">▶</button>
              <div className="video-progress">
                <div />
              </div>
              <span>00:00 / 00:00</span>
              <span>🔊</span>
              <span>⛶</span>
            </div>
          </div>

          <h3>Enrollment video guide</h3>
          <p>
            The official university enrollment procedure video will be
            available here once published.
          </p>
        </section>

        <aside className="context-panel">
          <h2>Enrollment information</h2>
          <p>
            Follow the official university announcements for enrollment
            schedules, requirements, and procedures.
          </p>
          <p>
            ICSphere provides enrollment guidance. Actual enrollment
            transactions are handled through the university's official
            processes.
          </p>
        </aside>
      </div>
    </>
  )
}


function Resources() {
  const [tab, setTab] = useState('My subjects')
  const [search, setSearch] = useState('')
  return <><PageHeading title="Academic resources" description="Browse subject materials and the administrator-managed resource library." />
    <div className="screen-toolbar"><div className="segmented-control" role="group" aria-label="Resource collection">{['My subjects', 'All resources'].map(item => <button key={item} aria-pressed={tab === item} onClick={() => setTab(item)}>{item}</button>)}</div><label className="search-field">Search resources<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Subject, title, or keyword" /></label></div>
    <EmptyState title={search ? 'No connected resources match your search' : tab === 'My subjects' ? 'Your subject resources will appear here' : 'The resource library is not connected yet'}>{tab === 'My subjects' ? 'Resources can be matched to your enrolled subjects after your schedule and the resource library are connected.' : 'Administrator-published resources will be available to browse here.'}</EmptyState>
    {search && <button className="text-button" onClick={() => setSearch('')}>Clear search</button>}
  </>
}

function Profile({ auth }: { auth: AuthState }) {
  return <><PageHeading title="My profile" description="Your account identity and academic information, kept in one place." />
    <div className="screen-columns"><section className="form-panel"><h2>Account details</h2><dl className="profile-details"><div><dt>Google account</dt><dd>{auth.session?.user.email || 'No account connected in preview'}</dd></div><div><dt>Student name</dt><dd>Not verified</dd></div><div><dt>Student number</dt><dd>Not verified</dd></div><div><dt>Program</dt><dd>Awaiting academic verification</dd></div><div><dt>Academic term</dt><dd>Not connected</dd></div></dl></section><aside className="context-panel"><h2>Your information</h2><p>Academic details will come from your verified registration. Profile changes and photo uploads are not available yet.</p><p>This preview does not save preferences or change your account.</p></aside></div>
  </>
}

export function StudentScreen({ path, auth, preview }: { path: string; auth: AuthState; preview: boolean }) {
  switch (path) {
    case '/onboarding': return <Onboarding auth={auth} preview={preview} />
    case '/verification': return <Verification preview={preview} />
    case '/dashboard': return <Dashboard auth={auth} />
    case '/schedule': return <Schedule />
    case '/announcements': return <Announcements auth={auth} />
    case '/enrollment': return <Enrollment />
    case '/resources': return <Resources />
    case '/profile': return <Profile auth={auth} />
    default: return null
  }
}
