import type { AcademicDetails } from '../registration.ts'
import { RTU_PROGRAM_CODE } from '../registrationValidation.ts'
import type { ScanResult } from './registrationForm.ts'
import { scanRegistrationPhoto } from './scanPhoto.ts'

function joinMeetings(values: string[]) {
  return values.some(Boolean) ? values.join('; ') : ''
}

export function reviewDraftFromScan({ extracted, checks }: ScanResult) {
  const passed = (id: string) => checks.some(check => check.id === id && check.passed)
  const academic: AcademicDetails = {
    schoolYearSemester: passed('term') ? extracted.term?.value ?? '' : '',
    courseNumber: passed('course-number') ? extracted.courseNumber?.value ?? '' : '',
    section: extracted.blockSection?.value ?? '',
    totalUnits: passed('printed-units') ? extracted.totalUnits?.value ?? '' : '',
    subjects: extracted.subjects.map(subject => ({
      code: subject.review.includes('code') ? '' : subject.code.value,
      description: subject.review.includes('description') ? '' : subject.description.value,
      units: subject.review.includes('units') ? '' : subject.units.value,
      section: subject.review.includes('section') ? '' : subject.section.value,
      // Retain the order of continuation meetings without counting a subject's units twice.
      schedule: joinMeetings(subject.meetings.map(meeting => meeting.scheduleStatus === 'review' ? '' : meeting.schedule.value)),
      classroom: joinMeetings(subject.meetings.map(meeting => meeting.classroomStatus === 'review' ? '' : meeting.classroom.value)),
    })),
  }
  return {
    academic,
    corStudentNumber: passed('identity') ? extracted.studentNumber?.value ?? '' : '',
    corProgramCode: passed('program') ? RTU_PROGRAM_CODE : '',
    extracted,
  }
}

export async function readReviewPhoto(token: string, application: { id: string; version: number; personal: { studentNumber: string } },
  signal: AbortSignal, onScan: (photo: Blob) => void) {
  const response = await fetch('/api/registration', {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, cache: 'no-store',
    body: JSON.stringify({ action: 'read-original', id: application.id, version: application.version }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
  })
  if (!response.ok) {
    const failure = await response.json().catch(() => null) as { error?: string } | null
    throw new Error(failure?.error || 'The original photo could not be loaded.')
  }
  const photo = await response.blob()
  if (!/^image\/(jpeg|png)$/i.test(photo.type)) throw new Error('Auto-fill requires a JPEG or PNG registration photo.')
  signal.throwIfAborted()
  onScan(photo)
  const scanSignal = AbortSignal.any([signal, AbortSignal.timeout(150000)])
  let abort: () => void = () => undefined
  const interrupted = new Promise<never>((_, reject) => {
    abort = () => reject(scanSignal.reason)
    scanSignal.addEventListener('abort', abort, { once: true })
  })
  try {
    const scan = scanRegistrationPhoto(new File([photo], 'registration-form', { type: photo.type }), application.personal.studentNumber,
      { fullForm: true, signal: scanSignal })
    return reviewDraftFromScan(await Promise.race([scan, interrupted]))
  } finally {
    scanSignal.removeEventListener('abort', abort)
  }
}
