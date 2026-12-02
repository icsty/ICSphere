import type { AcademicDetails, Subject } from './registration.ts'
import { classroomState, isUnscheduled, parseMeetingSchedule, type ScanResult } from './scanner/registrationForm.ts'

export type MeetingValues = Pick<Subject, 'schedule' | 'classroom'>
export type MeetingField = keyof MeetingValues
export type ReviewMeeting = MeetingValues & {
  id: string
  sourceIndex?: number
  needsReview: Record<MeetingField, boolean>
  verified: Record<MeetingField, boolean>
}
export type ReviewSubject = Omit<Subject, MeetingField> & { sourceIndex?: number; meetings: ReviewMeeting[] }
export type ReviewAcademic = Omit<AcademicDetails, 'subjects'> & { subjects: ReviewSubject[] }
export type ReviewDraft = { corStudentNumber: string; corProgramCode: string; academic: ReviewAcademic }
export type ReviewDraftSession = { version: number; draft: ReviewDraft; edited?: boolean; scan?: ScanResult; retryScans?: ScanResult[] }

export function emptyReviewMeeting(id: string): ReviewMeeting {
  return { id, schedule: '', classroom: '', needsReview: { schedule: true, classroom: true },
    verified: { schedule: false, classroom: false } }
}

export function emptyReviewSubject(): ReviewSubject {
  return { code: '', description: '', units: '', section: '', meetings: [emptyReviewMeeting('first')] }
}

export function emptyReviewDraft(): ReviewDraft {
  return { corStudentNumber: '', corProgramCode: '',
    academic: { schoolYearSemester: '', courseNumber: '', section: '', totalUnits: '', subjects: [emptyReviewSubject()] } }
}

export function matchingReviewDraft(session: ReviewDraftSession | undefined, version: number) {
  return session?.version === version ? session : undefined
}

export function addReviewScan(session: ReviewDraftSession, draft: ReviewDraft, scan: ScanResult): ReviewDraftSession {
  if (session.edited || session.scan) return { ...session, retryScans: [...(session.retryScans ?? []), scan] }
  const academic = draft.academic.subjects.length ? draft.academic : { ...draft.academic, subjects: [emptyReviewSubject()] }
  return { ...session, draft: { ...draft, academic }, scan }
}

export function meetingNeedsReview(meeting: ReviewMeeting, field: MeetingField) {
  return !meeting.verified[field] && (meeting.needsReview[field] || !meeting[field].trim())
}

export function serializeReviewAcademic(academic: ReviewAcademic): AcademicDetails {
  return { ...academic, subjects: academic.subjects.map(({ code, description, units, section, meetings }) => {
    const values = (field: MeetingField) => meetings.map(meeting => {
      const value = meeting[field].trim()
      if (value.includes(';')) throw new Error('Enter each schedule and classroom on its own meeting row.')
      return value
    }).join('; ')
    return { code, description, units, section, schedule: values('schedule'), classroom: values('classroom') }
  }) }
}

export function savedMeetingPairs({ schedule, classroom }: MeetingValues): MeetingValues[] | null {
  const schedules = schedule.split(';').map(value => value.trim())
  const classrooms = classroom.split(';').map(value => value.trim())
  if (schedules.length !== classrooms.length) return null
  // Older entries can contain free text with semicolons and no slot alignment.
  if (schedules.length > 1 && (schedules.some(value => value && !parseMeetingSchedule(value) && !isUnscheduled(value))
    || classrooms.some(value => value && classroomState(value) === 'review'))) return null
  return schedules.map((value, index) => ({ schedule: value, classroom: classrooms[index] }))
}

export function meetingFieldLabel(field: MeetingField, value: string) {
  if (field === 'schedule' && isUnscheduled(value)) return 'Schedule Pending'
  if (field === 'classroom' && classroomState(value) === 'unassigned') return 'Classroom Unassigned'
  return value || '—'
}
