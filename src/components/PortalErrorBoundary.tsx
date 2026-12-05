import { Component, type ReactNode } from 'react'

export class PortalErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() { return { failed: true } }

  componentDidCatch() { window.dispatchEvent(new Event('icsphere:ready')) }

  render() {
    return this.state.failed ? <main className="route-message">
      <h1>ICSphere could not open this page</h1>
      <p role="alert">Reload to try again.</p>
      <button type="button" className="primary-button" onClick={() => window.location.reload()}>Reload ICSphere</button>
    </main> : this.props.children
  }
}
