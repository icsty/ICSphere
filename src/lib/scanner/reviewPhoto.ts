import { RegistrationRequestError } from '../registration.js'
import type { ReviewDraft } from '../registrationMeetings.ts'
import { RTU_PROGRAM_CODE } from '../registrationValidation.js'
import type { ScanResult } from './registrationForm.ts'
import { scanRegistrationPhoto } from './scanPhoto.ts'

export function reviewDraftFromScan({ extracted, checks }: ScanResult): ReviewDraft {
  const passed = (id: string) => checks.some(check => check.id === id && check.passed)
  const academic: ReviewDraft['academic'] = {
    schoolYearSemester: passed('term') ? extracted.term?.value ?? '' : '',
    courseNumber: passed('course-number') ? extracted.courseNumber?.value ?? '' : '',
    section: extracted.blockSection?.value ?? '',
    totalUnits: passed('printed-units') ? extracted.totalUnits?.value ?? '' : '',
    subjects: extracted.subjects.map((subject, sourceIndex) => ({
      sourceIndex,
      code: subject.review.includes('code') ? '' : subject.code.value,
      description: subject.review.includes('description') ? '' : subject.description.value,
      units: subject.review.includes('units') ? '' : subject.units.value,
      section: subject.review.includes('section') ? '' : subject.section.value,
      meetings: subject.meetings.map((meeting, index) => ({
        id: `scan-${index}`, sourceIndex: index,
        schedule: meeting.scheduleStatus === 'review' ? '' : meeting.schedule.value,
        classroom: meeting.classroomStatus === 'review' ? '' : meeting.classroom.value,
        needsReview: { schedule: meeting.scheduleStatus === 'review', classroom: meeting.classroomStatus === 'review' },
        verified: { schedule: false, classroom: false },
      })),
    })),
  }
  return {
    academic,
    corStudentNumber: passed('identity') ? extracted.studentNumber?.value ?? '' : '',
    corProgramCode: passed('program') ? RTU_PROGRAM_CODE : '',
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
    throw new RegistrationRequestError(response.status, failure?.error || 'The original photo could not be loaded.')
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
    const result = await Promise.race([scan, interrupted])
    return { draft: reviewDraftFromScan(result), scan: result }
  } finally {
    scanSignal.removeEventListener('abort', abort)
  }
}
