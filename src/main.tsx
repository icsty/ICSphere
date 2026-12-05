import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist-mono'
import './index.css'
import App from './App.tsx'
import { PortalErrorBoundary } from './components/PortalErrorBoundary'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PortalErrorBoundary><App /></PortalErrorBoundary>
  </StrictMode>,
)
