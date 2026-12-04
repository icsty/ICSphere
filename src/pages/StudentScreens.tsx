import ReactMarkdown from 'react-markdown'
import { Download, ExternalLink } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { AuthState } from '../hooks/useAuth'
import { Onboarding, Verification } from './ApplicantScreens'
import ApprovedDashboard from './ApprovedDashboard'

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

function useAnnouncements(accessToken: string | undefined) {
  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()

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
          signal: controller.signal,
        })

        const data = await response.json()

        if (!response.ok) {
          throw new Error(data.error || 'Unable to load announcements.')
        }

        if (!controller.signal.aborted) {
          setAnnouncements(
            Array.isArray(data) ? data : data.announcements ?? [],
          )
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : 'Something went wrong while loading announcements.',
          )
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    void loadAnnouncements()

    return () => controller.abort()
  }, [accessToken])

  return { announcements, loading, error }
}

function AnnouncementCards({ announcements, heading: Heading }: { announcements: Announcement[]; heading: 'h2' | 'h3' }) {
  return (
    <div className="announcement-list">
      {announcements.map(announcement => (
        <article className="announcement-card" key={announcement.id}>
          <div className="section-title-row">
            <Heading>{announcement.title}</Heading>
            <span className={`priority-${announcement.priority}`}>
              {announcement.priority}
            </span>
          </div>

          <div className="announcement-message">
            <ReactMarkdown>
              {announcement.message}
            </ReactMarkdown>
          </div>

          <p className="muted">
            Published {new Date(announcement.published_at || announcement.created_at).toLocaleDateString('en-PH', {
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            })}
          </p>
        </article>
      ))}
    </div>
  )
}

export function DashboardAnnouncements({ auth }: { auth: AuthState }) {
  const { announcements, loading, error } = useAnnouncements(auth.session?.access_token)
  return <section aria-labelledby="dashboard-announcements-heading">
    <div className="section-title-row">
      <h2 id="dashboard-announcements-heading">Academic updates</h2>
      <a className="text-link" href="/announcements">View all announcements</a>
    </div>
    {loading ? <p role="status">Loading announcements…</p>
      : error ? <p role="alert">{error}</p>
      : announcements.length ? <AnnouncementCards announcements={announcements.slice(0, 3)} heading="h3" />
      : <p>No published announcements yet.</p>}
  </section>
}

function Announcements({ auth }: { auth: AuthState }) {
  const { announcements, loading, error } = useAnnouncements(auth.session?.access_token)
  const [filter, setFilter] = useState('All priorities')
  const [search, setSearch] = useState('')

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
      ) : <AnnouncementCards announcements={filteredAnnouncements} heading="h2" />}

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

          <div className="enrollment-video w-full overflow-hidden rounded-xl border border-border bg-black">
            <div className="aspect-video w-full">
              <iframe
                src="https://drive.google.com/file/d/1qGuENVWn1s9jVLCB4lYLhKxqvr7s91oK/preview"
                title="Official RTU Enrollment Guide"
                className="h-full w-full border-0"
                allow="autoplay; encrypted-media; picture-in-picture"
                allowFullScreen
                loading="lazy"
              />
            </div>
          </div>

          <h3>Official enrollment video guide</h3>
          <p>
            Watch the university-provided video for guidance on the
            enrollment procedure. Follow the official RTU announcements
            for the latest schedules and requirements.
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




type AcademicResource = {
  id: string
  title: string
  description: string | null
  category: string
  subject: string | null
  resource_type: 'file' | 'link'
  external_url: string | null
  downloadUrl: string | null
  created_at: string
}

function Resources({ auth }: { auth: AuthState }) {
  const [tab, setTab] = useState('All resources')
  const [search, setSearch] = useState('')
  const [resources, setResources] = useState<AcademicResource[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const accessToken = auth.session?.access_token

  useEffect(() => {
    const controller = new AbortController()

    async function loadResources() {
      setLoading(true)
      setError('')

      try {
        if (!accessToken) {
          throw new Error('Please sign in to view academic resources.')
        }

        const response = await fetch('/api/academic-resources', {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
          signal: controller.signal,
        })

        const data = await response.json()

        if (!response.ok) {
          throw new Error(
            data.error || 'Unable to load academic resources.',
          )
        }

        if (!controller.signal.aborted) {
          setResources(
            Array.isArray(data.resources) ? data.resources : [],
          )
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : 'Something went wrong while loading resources.',
          )
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      }
    }

    void loadResources()

    return () => controller.abort()
  }, [accessToken])

  const filteredResources = resources.filter(resource =>
    `${resource.title} ${resource.description ?? ''} ${resource.category} ${resource.subject ?? ''}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  )

  return (
    <>
      <PageHeading
        title="Academic resources"
        description="Browse subject materials and the administrator-managed resource library."
      />

      <div className="screen-toolbar">
        <div className="segmented-control" role="group" aria-label="Resource collection">
          {['My subjects', 'All resources'].map(item => (
            <button
              key={item}
              aria-pressed={tab === item}
              onClick={() => setTab(item)}
            >
              {item}
            </button>
          ))}
        </div>

        <label className="search-field">
          Search resources
          <input
            type="search"
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder="Subject, title, or keyword"
          />
        </label>
      </div>

      {loading ? (
        <EmptyState title="Loading resources">
          Please wait while ICSphere retrieves published academic resources.
        </EmptyState>
      ) : error ? (
        <EmptyState title="Unable to load resources">
          {error}
        </EmptyState>
      ) : tab === 'My subjects' ? (
        <EmptyState title="Subject matching is not connected yet">
          Browse the published resource library under All resources.
          Resources will appear here once your enrolled subjects are connected.
        </EmptyState>
      ) : filteredResources.length === 0 ? (
        <EmptyState
          title={
            search
              ? 'No resources match your search'
              : 'No published resources yet'
          }
        >
          {search
            ? 'Try another title, subject, or keyword.'
            : 'Administrator-published resources will appear here.'}
        </EmptyState>
      ) : (
        <div className="announcement-list">
          {filteredResources.map(resource => (
            <article className="announcement-card" key={resource.id}>
              <div className="section-title-row">
                <h2>{resource.title}</h2>
                <span>{resource.category}</span>
              </div>

              {resource.subject && (
                <p className="muted">
                  Subject: {resource.subject}
                </p>
              )}

              {resource.description && (
                <p>{resource.description}</p>
              )}

              <div className="resource-action-wrapper">
                {resource.resource_type === 'file' ? (
                  resource.downloadUrl ? (
                    <a
                      className="resource-download-button"
                      href={resource.downloadUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Download size={16} />
                      <span>Download file</span>
                    </a>
                  ) : (
                    <span className="resource-unavailable">
                      File link unavailable. Refresh the page to try again.
                    </span>
                  )
                ) : resource.external_url ? (
                  <a
                    className="resource-download-button"
                    href={resource.external_url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink size={16} />
                    <span>Open resource</span>
                  </a>
                ) : null}
              </div>

              <p className="muted">
                Added {new Date(resource.created_at).toLocaleDateString('en-PH', {
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })}
              </p>
            </article>
          ))}
        </div>
      )}

      {search && (
        <button
          className="text-button"
          onClick={() => setSearch('')}
        >
          Clear search
        </button>
      )}
    </>
  )
}


export function StudentScreen({ path, auth, preview }: { path: string; auth: AuthState; preview: boolean }) {
  switch (path) {
    case '/onboarding': return <Onboarding auth={auth} preview={preview} />
    case '/verification': return <Verification preview={preview} />
    case '/dashboard': return preview ? <ApprovedDashboard preview /> : null
    case '/schedule': return <Schedule />
    case '/announcements': return <Announcements auth={auth} />
    case '/enrollment': return <Enrollment />
    case '/resources': return <Resources auth={auth} />
    default: return null
  }
}
