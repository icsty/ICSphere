import type { Subject } from './registration.ts'
import { parseMeetingSchedule } from './scanner/registrationForm.ts'

export type Correction = { schedule: string; classroom: string; overlapAcknowledged: boolean; updatedAt: string }
export type ScheduleCorrections = Record<string, Correction>
export type ScheduleState = { revision: number; corrections: ScheduleCorrections }

const days = ['U', 'M', 'T', 'W', 'H', 'F', 'S']
const manilaOffset = 8 * 60 * 60 * 1000
const dayMs = 24 * 60 * 60 * 1000

export function schedulePeriod(value: string) {
  const meeting = parseMeetingSchedule(value)
  if (!meeting) return null
  const times = [...meeting.formatted.matchAll(/(\d{1,2}):(\d{2})([ap])/g)]
    .map(([, hour, minute, meridiem]) => (Number(hour) % 12 + (meridiem === 'p' ? 12 : 0)) * 60 + Number(minute))
  const [start, end] = times
  return start < end ? { ...meeting, start, end } : null
}

export function timedMeetings(subjects: Subject[], corrections: ScheduleCorrections) {
  return subjects.flatMap((subject, index) => {
    const effective = corrections[index] ?? subject
    const rooms = (effective.classroom || '').split(';')
    return (effective.schedule || '').split(';').flatMap((value, slot) => {
      const time = schedulePeriod(value)
      return time ? [{ ...time, index, slot, subject, classroom: rooms[slot]?.trim() || '' }] : []
    })
  })
}

export function overlappingCourses(subjects: Subject[], corrections: ScheduleCorrections, index: number) {
  const meetings = timedMeetings(subjects, corrections)
  const overlapping = meetings.filter(first => first.index === index).flatMap(first => meetings
    .filter(other => (other.index !== index || other.slot !== first.slot) && first.days.some(day => other.days.includes(day)) &&
      first.start < other.end && other.start < first.end)
    .map(other => other.subject.code))
  return [...new Set(overlapping)]
}

export function upcomingMeetings(subjects: Subject[], corrections: ScheduleCorrections, now = Date.now()) {
  const today = Math.floor((now + manilaOffset) / dayMs) * dayMs
  const meetings = timedMeetings(subjects, corrections)
  return Array.from({ length: 8 }, (_, offset) => today + offset * dayMs).flatMap(date => {
    const day = days[new Date(date).getUTCDay()]
    return meetings.filter(meeting => meeting.days.some(code => code === day)).map(meeting => ({
      ...meeting, timestamp: date - manilaOffset + meeting.start * 60000,
    }))
  }).filter(meeting => meeting.timestamp >= now).sort((left, right) => left.timestamp - right.timestamp)
}
