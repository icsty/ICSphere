import { useState } from 'react'
import type { ReactNode } from 'react'
import type { AuthState } from '../hooks/useAuth'
import { Onboarding, Verification } from './ApplicantScreens'
import ApprovedDashboard from './ApprovedDashboard'

function PageHeading({ title, description }: { title: string; description: string }) {
  return <header className="page-heading"><p className="section-kicker">Student workspace</p><h1>{title}</h1><p>{description}</p></header>
}

function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return <div className="empty-state"><h3>{title}</h3><p>{children}</p></div>
}

function Schedule() {
  const [view, setView] = useState('Week')
  return <><PageHeading title="My schedule" description="Review your classes and keep extracted details distinguishable from your corrections." />
    <div className="screen-toolbar"><div className="segmented-control" role="group" aria-label="Schedule view">{['Week', 'List'].map(item => <button key={item} aria-pressed={view === item} onClick={() => setView(item)}>{item}</button>)}</div><span className="muted">No academic term connected</span></div>
    <section className="schedule-board" aria-label={`${view} schedule`}>
      {view === 'Week' && <div className="schedule-weekdays" aria-hidden="true">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => <span key={day}>{day}</span>)}</div>}
      <EmptyState title="No classes to display">Your extracted schedule will appear here. Original document values will be retained when corrections become available.</EmptyState>
    </section><p className="screen-footnote">Schedule corrections and overlap acknowledgment will be available when schedule data is connected.</p>
  </>
}

function Announcements() {
  const [filter, setFilter] = useState('All priorities')
  const [search, setSearch] = useState('')
  return <><PageHeading title="Announcements" description="Department updates, ordered so important academic information stays in view." />
    <div className="screen-toolbar"><label className="search-field">Search announcements<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search by title or topic" /></label><label className="filter-field">Priority<select value={filter} onChange={event => setFilter(event.target.value)}><option>All priorities</option><option>High priority</option><option>Regular</option></select></label></div>
    <EmptyState title={search || filter !== 'All priorities' ? 'No connected announcements match these filters' : 'No announcements to display'}>The announcement service is not connected yet. Only administrator-published updates will be shown here.</EmptyState>
    {(search || filter !== 'All priorities') && <button className="text-button" onClick={() => { setSearch(''); setFilter('All priorities') }}>Clear filters</button>}
  </>
}

function Enrollment() {
  return <><PageHeading title="Enrollment information" description="Find procedures, requirements, and guidance for your academic term." />
    <div className="screen-columns"><section><h2>Academic term guides</h2><EmptyState title="No enrollment guides available">Published term guides will appear here when administrator-managed enrollment content is connected.</EmptyState></section><aside className="context-panel"><h2>Prepare for enrollment</h2><p>Check published guidance for the applicable term and confirm requirements through official university channels.</p><p>ICSphere provides information only. Enrollment transactions are handled through the university’s official processes.</p></aside></div>
  </>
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

export function StudentScreen({ path, auth, preview }: { path: string; auth: AuthState; preview: boolean }) {
  switch (path) {
    case '/onboarding': return <Onboarding auth={auth} preview={preview} />
    case '/verification': return <Verification preview={preview} />
    case '/dashboard': return preview ? <ApprovedDashboard preview /> : null
    case '/schedule': return <Schedule />
    case '/announcements': return <Announcements />
    case '/enrollment': return <Enrollment />
    case '/resources': return <Resources />
    default: return null
  }
}
