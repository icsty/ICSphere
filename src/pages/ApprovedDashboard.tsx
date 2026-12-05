import { ArrowRight, BookOpenText, CalendarDays, Library, UserRound, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import type { studentPages } from '../lib/navigation'
import type { Application } from '../lib/registration'
import { recordedText, registeredFullName, registeredProgram } from '../lib/registrationDisplay'

type DashboardProps =
  | { preview: true; application?: never; preferredName?: never }
  | { preview?: false; application: Application; preferredName?: string; announcements?: ReactNode; upcoming?: ReactNode }

const quickAccessCards = [
  { path: '/schedule', title: 'My Schedule', description: 'View your class timetable', Icon: CalendarDays },
  { path: '/enrollment', title: 'Enrollment Information', description: 'View enrollment details', Icon: BookOpenText },
  { path: '/resources', title: 'Academic Resources', description: 'Access learning materials', Icon: Library },
  { path: '/profile', title: 'My Profile', description: 'View personal information', Icon: UserRound },
] satisfies { path: (typeof studentPages)[number]['path']; title: string; description: string; Icon: LucideIcon }[]

export default function ApprovedDashboard(props: DashboardProps) {
  const application = props.preview ? undefined : props.application
  const firstName = recordedText(application?.personal?.firstName)
  const greetingName = (props.preview ? undefined : recordedText(props.preferredName)) ?? firstName
  const fullName = registeredFullName(application?.personal)
  const program = registeredProgram(application?.original)
  const academic = application?.academic
  const term = recordedText(academic?.schoolYearSemester)
  const totalUnits = recordedText(academic?.totalUnits)
  const subjectCount = Array.isArray(academic?.subjects) ? academic.subjects.length : undefined
  const linkPrefix = props.preview ? '/preview' : ''

  return <div className="approved-dashboard">
    <header className="page-heading">
      <h1>Academic overview</h1>
      <p className="dashboard-greeting">{greetingName ? `Welcome, ${greetingName}` : 'Welcome'}</p>
      <dl className="dashboard-registration">
        <div>
          <dt>Registered name</dt>
          <dd>{fullName || 'Not recorded'}</dd>
        </div>
        <div>
          <dt>Program</dt>
          <dd>{program ?? 'Not recorded'}</dd>
        </div>
        <div>
          <dt>Term on your registration</dt>
          <dd>{term ?? 'Not recorded'}</dd>
        </div>
      </dl>
    </header>

    {!props.preview && props.upcoming}
    <section aria-labelledby="dashboard-summary-heading">
      <h2 id="dashboard-summary-heading">Academic summary</h2>
      <dl className="dashboard-summary">
        <div className="card">
          <dt>Total enrolled subjects</dt>
          <dd>{subjectCount ?? 'Not recorded'}</dd>
        </div>
        <div className="card">
          <dt>Total enrolled units</dt>
          <dd>{totalUnits ?? 'Not recorded'}</dd>
        </div>
        <div className="card">
          <dt>School year and semester</dt>
          <dd>{term ?? 'Not recorded'}</dd>
        </div>
        <div className="card">
          <dt>Registration status</dt>
          <dd>{application?.status === 'approved' ? <span className="badge badge--success">Approved</span> : 'Not recorded'}</dd>
        </div>
      </dl>
    </section>

    {!props.preview && props.announcements}

    <nav className="dashboard-quick-access" aria-labelledby="dashboard-quick-access-heading">
      <h2 id="dashboard-quick-access-heading">Quick access</h2>
      <ul className="dashboard-shortcuts" role="list">
        {quickAccessCards.map(({ path, title, description, Icon }) => <li key={path}>
          <a className="card dashboard-shortcut" href={`${linkPrefix}${path}`}>
            <span className="dashboard-shortcut-icon" aria-hidden="true"><Icon className="ui-icon" /></span>
            <span className="dashboard-shortcut-content">
              <span className="dashboard-shortcut-title">{title}</span>
              <span className="dashboard-shortcut-description">{description}</span>
            </span>
            <ArrowRight className="ui-icon dashboard-shortcut-arrow" aria-hidden="true" />
          </a>
        </li>)}
      </ul>
    </nav>
  </div>
}
