import { useEffect, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { portalApi } from '../lib/portalApi'
import { AcademicResources } from './AcademicResources'
import { EnrollmentGuides } from './EnrollmentGuides'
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
  external_url?: string | null
  attachment_resource_id?: string | null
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

function AnnouncementAttachment({ id, token }: { id: string; token?: string }) {
  const [download, setDownload] = useState<{ url?: string; error?: string; loading?: boolean }>()
  async function load() {
    if (!token) return
    setDownload({ loading: true })
    try { setDownload(await portalApi<{ url: string }>('resources', token, { action: 'download', id })) }
    catch (error) { setDownload({ error: error instanceof Error ? error.message : 'The attachment is unavailable.' }) }
  }
  return <div>
    {download?.url ? <a className="text-link" href={download.url} onClick={() => setTimeout(() => setDownload(undefined), 0)}>Download attachment</a> :
      <button type="button" className="text-button" disabled={download?.loading} onClick={() => void load()}>
        {download?.loading ? 'Preparing attachment…' : 'Get attachment'}
      </button>}
    {download?.error && <p role="alert">{download.error}</p>}
  </div>
}

function AnnouncementCards({ announcements, heading: Heading, token }: { announcements: Announcement[]; heading: 'h2' | 'h3'; token?: string }) {
  return <div className="announcement-list">
    {announcements.map(announcement => <article className="announcement-card announcement-card--notice" key={announcement.id}>
      <div className="section-title-row">
        <Heading>{announcement.title}</Heading>
        <span className={`priority-${announcement.priority}`}>{announcement.priority}</span>
      </div>
      <div className="announcement-message">
        <ReactMarkdown skipHtml>{announcement.message}</ReactMarkdown>
      </div>
      {announcement.external_url?.startsWith('https://') && <a className="text-link" href={announcement.external_url} target="_blank" rel="noopener noreferrer">Open related link</a>}
      {announcement.attachment_resource_id && <AnnouncementAttachment id={announcement.attachment_resource_id} token={token} />}
      <p className="muted">Published {new Date(announcement.published_at || announcement.created_at).toLocaleDateString('en-PH', {
        year: 'numeric', month: 'long', day: 'numeric',
      })}</p>
    </article>)}
  </div>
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
      : announcements.length ? <AnnouncementCards announcements={announcements.slice(0, 3)} heading="h3" token={auth.session?.access_token} />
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
      ) : <AnnouncementCards announcements={filteredAnnouncements} heading="h2" token={auth.session?.access_token} />}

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


export function StudentScreen({ path, auth, preview }: { path: string; auth: AuthState; preview: boolean }) {
  switch (path) {
    case '/onboarding': return <Onboarding auth={auth} preview={preview} />
    case '/verification': return <Verification preview={preview} />
    case '/dashboard': return preview ? <ApprovedDashboard preview /> : null
    case '/schedule': return <Schedule />
    case '/announcements': return <Announcements auth={auth} />
    case '/enrollment': return <EnrollmentGuides token={preview ? undefined : auth.session?.access_token} />
    case '/resources': return <AcademicResources token={preview ? undefined : auth.session?.access_token} />
    default: return null
  }
}
