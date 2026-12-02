import type { ReactNode } from 'react'
import { LogOut } from 'lucide-react'
import type { AuthState } from '../hooks/useAuth'
import { adminPages } from '../lib/navigation'
import { ThemeSelect } from './ThemeSelect'

export function ApplicantLayout({ auth, path, preview, children }: { auth: AuthState; path: string; preview: boolean; children: ReactNode }) {
  const administering = path.startsWith('/admin')
  return <div className="applicant-layout">
    <button className="skip-link" onClick={() => document.getElementById('applicant-main')?.focus()}>Skip to registration</button>
    <header className="applicant-header"><div>
      <a className="wordmark" href="/">ICSphere</a>
      <span className="applicant-header-label">{administering ? 'Registration administration' : 'Student registration'}</span>
      <ThemeSelect />
      {auth.session && <button className="text-button workspace-account-action" disabled={Boolean(auth.action)} onClick={() => void auth.signOut()}><LogOut className="ui-icon" aria-hidden="true" /><span>{auth.action === 'signout' ? 'Signing out...' : 'Sign out'}</span></button>}
    </div></header>
    <main id="applicant-main" className="applicant-main" tabIndex={-1}>
      {preview && <p className="applicant-preview-note">Local design preview. No registration has been submitted.</p>}
      {administering && <nav className="applicant-navigation" aria-label="Administration">
        {adminPages.map(page => <a key={page.path} href={page.path} aria-current={path === page.path ? 'page' : undefined}>{page.label}</a>)}
      </nav>}
      {children}
      <p className="auth-message" role="status">{auth.message}</p>
    </main>
    <footer className="applicant-footer">Institute of Computer Studies, Rizal Technological University</footer>
  </div>
}
