import { api, authorize, field, readJson, RequestError } from '../server/request.ts'
import type { Subject } from '../src/lib/registration.ts'
import { isUnscheduled } from '../src/lib/scanner/registrationForm.ts'
import { overlappingCourses, schedulePeriod, type ScheduleCorrections } from '../src/lib/studentSchedule.ts'

export default api(async (request, send) => {
  const { database, application } = await authorize(request)
  if (!application) throw new RequestError(403, 'An approved student account is required.')
  const table = () => database.from('student_schedule_corrections')
  const saved = await table().select('application_version,revision,corrections').eq('application_id', application.id).maybeSingle()
  if (saved.error) throw new RequestError(503, 'Schedule corrections could not be loaded.')
  const rev = Number(saved.data?.revision ?? 0)
  const corrections = (saved.data?.application_version === application.version ? saved.data?.corrections ?? {} : {}) as ScheduleCorrections
  if (request.method === 'GET') { send(200, { revision: rev, corrections }); return }
  const input = await readJson(request)
  const subjects: Subject[] = Array.isArray(application.academic?.subjects) ? application.academic.subjects : []
  const index = input.index
  if (typeof index !== 'number' || !Number.isInteger(index) || !subjects[index]) throw new RequestError(400, 'Choose an enrolled subject.')
  if (input.revision !== rev) throw new RequestError(409, 'Your corrections changed. Reload the schedule before saving.')

  const next = { ...corrections }
  if (input.reset === true) delete next[index]
  else {
    const schedule = field(input.schedule, 200, 'the meeting times')
    const classroom = field(input.classroom, 80, 'the classrooms', false)
    const slots = schedule.split(';').map(slot => slot.trim())
    const rooms = classroom.split(';')
    if (slots.length > 8 || slots.some(slot => !isUnscheduled(slot) && !schedulePeriod(slot)))
      throw new RequestError(400, 'Enter each meeting as M 9:00a - 10:00a or N/A, separated by semicolons.')
    if (classroom && rooms.length !== slots.length) throw new RequestError(400, 'Enter one classroom per meeting, separated by semicolons.')
    next[index] = { schedule, classroom: classroom || slots.map(() => 'N/A').join('; '), overlapAcknowledged: false, updatedAt: new Date().toISOString() }
  }
  const conflicts = overlappingCourses(subjects, next, index)
  if (conflicts.length && input.acknowledgeOverlap !== true) {
    send(409, { error: `This schedule overlaps with ${conflicts.join(', ')}. Acknowledge the overlap to continue.` })
    return
  }
  if (next[index]) next[index].overlapAcknowledged = conflicts.length > 0
  const row = { application_version: application.version, revision: rev + 1, corrections: next, updated_at: new Date().toISOString() }
  const result = await (saved.data
    ? table().update(row).eq('application_id', application.id).eq('revision', rev)
    : table().insert({ ...row, application_id: application.id })).select('revision').maybeSingle()
  if (result.error?.code === '23505' || (!result.error && !result.data)) throw new RequestError(409, 'Your corrections changed. Reload the schedule before saving.')
  if (result.error) throw new RequestError(503, 'The correction could not be saved.')
  send(200, { revision: rev + 1, corrections: next })
})
