import type { ScanResult } from '../lib/scanner/registrationForm'

export default function UnassignedMeetingEvidence({ scan }: { scan: ScanResult }) {
  if (!scan.unassignedRows && !scan.unassignedMeetingReadings.length) return null
  return <details className="registration-feedback">
    <summary>Unassigned OCR rows</summary>
    <p>Compare these readings with the original form.</p>
    {scan.unassignedMeetingReadings.length > 0 && <ul>{scan.unassignedMeetingReadings.map(({ pass, schedule, classroom }, index) => <li key={index}>
      {[schedule.rawText, classroom.rawText].filter(Boolean).join(' · ')} · Pass {pass}
    </li>)}</ul>}
  </details>
}
