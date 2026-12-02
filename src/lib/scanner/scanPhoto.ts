import { recognize, type RecognitionStage } from './engine.ts'
import { ImageQualityError, prepareImage } from './image.ts'
import { metadataFieldsNeedingRetry, parseForm, readStudentNumber, scoreForm, type Field, type ScanResult, type Subject, type TableColumnRetry, type TableRead } from './registrationForm.ts'
import { rules } from './registrationFormRules.ts'

const compact = (value: string) => value.toUpperCase().replace(/\s+/g, '')

export type ScanStage = RecognitionStage | 'preparing-photo' | 'checking-details' | 'rechecking-details'

export class StudentNumberMismatchError extends Error {
  constructor() {
    super('This registration form does not match the institutional email you signed in with. Choose your own registration form.')
  }
}

function preservesSubjects(original: Subject[], expanded: Subject[]) {
  let index = 0
  return original.every(subject => {
    const match = expanded.findIndex((candidate, position) => position >= index && candidate.code.value === subject.code.value)
    if (match < 0) return false
    index = match + 1
    const candidate = expanded[match]
    if (!subject.review.includes('description') && compact(candidate.description.value) !== compact(subject.description.value)) return false
    if (!subject.review.includes('units') && (candidate.review.includes('units') || Number(candidate.units.value) !== Number(subject.units.value))) return false
    if (!subject.review.includes('section') && candidate.section.value !== subject.section.value) return false
    let meetingIndex = 0
    return subject.meetings.every(meeting => {
      const slot = candidate.meetings.findIndex((next, position) => position >= meetingIndex &&
        (meeting.review.includes('schedule') || compact(next.schedule.value) === compact(meeting.schedule.value)) &&
        (!meeting.classroom.value || meeting.review.includes('classroom') || compact(next.classroom.value) === compact(meeting.classroom.value)))
      if (slot < 0) return false
      meetingIndex = slot + 1
      return true
    })
  })
}

const tableChecks = ['subjects', 'subject-units', 'units', 'section']
const needsWiderScan = (result: ScanResult) => result.checks.some(check => !check.passed && tableChecks.includes(check.id) && check.id !== 'section')

function improvesTable(original: ScanResult, expanded: ScanResult) {
  const checks = original.checks.filter(check => tableChecks.includes(check.id))
  const expandedPasses = (id: string) => expanded.checks.some(check => check.id === id && check.passed)
  const meetings = (result: ScanResult) => result.extracted.subjects.reduce((count, subject) => count + subject.meetings.length, 0)
  return (checks.some(check => !check.passed && expandedPasses(check.id)) || meetings(expanded) > meetings(original))
    && checks.every(check => !check.passed || expandedPasses(check.id))
    && preservesSubjects(original.extracted.subjects, expanded.extracted.subjects)
}

function recoverTrailingSubjects(original: TableRead, expanded: TableRead) {
  if (!original.subjects.length || original.reachedFooter || !expanded.reachedFooter) return
  const trailing = expanded.subjects.slice(original.subjects.length)
  if (!trailing.length || !original.subjects.every((subject, index) => subject.code.value === expanded.subjects[index].code.value)) return

  const codes = new Set(expanded.subjects.map(subject => subject.code.value))
  if (codes.size !== expanded.subjects.length || trailing.some(subject => subject.code.confidence < rules.minOcrConfidence)) return

  original.subjects.push(...trailing)
  original.reachedFooter = true
  original.unassigned = Math.max(original.unassigned, expanded.unassigned)
  original.unassignedUnitRows = Math.max(original.unassignedUnitRows, expanded.unassignedUnitRows)
  return true
}

export async function scanRegistrationPhoto(file: File, studentNumber: string | undefined, options: {
  fullForm?: boolean; signal?: AbortSignal; onStage?: (stage: ScanStage) => void
} = {}) {
  const currentYear = new Date().getFullYear()
  let confirmedNumber: Field | undefined
  let startedRecognition = false
  options.signal?.throwIfAborted()
  options.onStage?.('preparing-photo')

  function verifyNumber(number: Field | undefined) {
    if (!studentNumber || confirmedNumber || !number) return
    if (number.value !== studentNumber) throw new StudentNumberMismatchError()
    confirmedNumber = number
  }

  async function recognizeArea(area: number, horizontal?: readonly [number, number], top?: number, upscale?: number) {
    options.signal?.throwIfAborted()
    const { image, pageWidth, pageHeight, x, y, scaleX, scaleY } = await prepareImage(file, { ...rules.image, area, horizontal, top, upscale })
    try {
      options.signal?.throwIfAborted()
      const onStage = startedRecognition ? undefined : options.onStage
      startedRecognition = true
      const lines = await recognize(image, { signal: options.signal, onStage })
      options.signal?.throwIfAborted()
      return {
        pageWidth, pageHeight,
        lines: lines.map(line => ({ ...line, poly: line.poly.map(point => [x + point[0] * scaleX, y + point[1] * scaleY]) })),
      }
    } finally {
      // The worker can transfer the pixels. A transferred buffer is already detached.
      if (image.data.length) image.data.fill(0)
    }
  }

  function parseReading(reading: Awaited<ReturnType<typeof recognizeArea>>) {
    const parsed = parseForm(reading.lines, reading.pageWidth, currentYear, verifyNumber)
    if (confirmedNumber) parsed.metadata.studentNumber = confirmedNumber
    return { ...reading, ...parsed }
  }

  if (studentNumber && !options.fullForm) {
    const identity = await recognizeArea(rules.image.identityArea, [0, rules.metadataSplit]).catch(error => {
      if (!(error instanceof ImageQualityError)) throw error
    })
    if (identity) verifyNumber(readStudentNumber(identity.lines, identity.pageWidth, currentYear))
  }

  const firstReading = await recognizeArea(options.fullForm ? 1 : rules.image.defaultArea)
  options.onStage?.('checking-details')
  const first = parseReading(firstReading)
  async function tryScanArea(area: number, horizontal?: readonly [number, number]) {
    options.signal?.throwIfAborted()
    options.onStage?.('rechecking-details')
    const reading = await recognizeArea(area, horizontal).catch(() => undefined)
    options.signal?.throwIfAborted()
    if (reading) return parseReading(reading)
  }

  function recoverMetadata(retry: ReturnType<typeof parseReading>) {
    const stillMissing = metadataFieldsNeedingRetry(retry.metadata, currentYear)
    for (const key of metadataFieldsNeedingRetry(first.metadata, currentYear)) {
      const value = retry.metadata[key]
      if (value && !stillMissing.includes(key)) {
        first.metadata[key] = value
      }
    }
  }

  const missing = metadataFieldsNeedingRetry(first.metadata, currentYear)
  if (missing.length) {
    const right = missing.some(key => key === 'term' || key === 'totalUnits')
    const left = missing.some(key => key !== 'term' && key !== 'totalUnits')
    const horizontal = [left ? 0.02 : rules.metadataSplit - 0.04, right ? 0.98 : rules.metadataSplit + 0.04] as const
    const retry = await tryScanArea(rules.image.metadataArea, horizontal)
    if (retry) recoverMetadata(retry)
  }

  const result = scoreForm(first, studentNumber, currentYear)
  if ((!studentNumber || confirmedNumber) && first.table.reachedFooter && !needsWiderScan(result)) return result

  let trailingScheduleRetry: TableColumnRetry | undefined
  const expanded = options.fullForm ? undefined : await tryScanArea(1)
  if (expanded) {
    recoverMetadata(expanded)
    const originalTable = scoreForm(first, studentNumber, currentYear)
    const widerTable = scoreForm({ ...first, table: expanded.table }, studentNumber, currentYear)
    if (improvesTable(originalTable, widerTable)) first.table = expanded.table
    else {
      first.table.unitsRetry?.apply(expanded.lines)
      first.table.scheduleRetry?.apply(expanded.lines)
      if (recoverTrailingSubjects(first.table, expanded.table)) trailingScheduleRetry = expanded.table.scheduleRetry
    }
  }

  if (studentNumber && !confirmedNumber && !options.fullForm) {
    throw new ImageQualityError('The scanner could not confirm the student number. Choose a clear image of the RTU Registration/Assessment Form with the Student Number label and number visible.')
  }

  async function tryColumnRetry(columns: TableColumnRetry[], upscale?: number) {
    const { pageWidth, pageHeight } = first
    const left = Math.max(0, Math.min(...columns.map(column => column.left))) / pageWidth
    const right = Math.min(pageWidth, Math.max(...columns.map(column => column.right))) / pageWidth
    const top = Math.max(0, Math.min(...columns.map(column => column.top))) / pageHeight
    const bottom = Math.min(pageHeight, Math.max(...columns.map(column => column.bottom))) / pageHeight
    if (left >= right || top >= bottom) return
    options.signal?.throwIfAborted()
    options.onStage?.('rechecking-details')
    const reading = await recognizeArea(bottom, [left, right], top, upscale).catch(() => undefined)
    options.signal?.throwIfAborted()
    if (reading) for (const column of columns) column.apply(reading.lines, true)
  }

  const unitsRetry = first.table.unitsRetry
  if (unitsRetry && first.table.subjects.some(subject => subject.review.includes('units'))) {
    await tryColumnRetry([unitsRetry])
  }
  const scheduleRetries = [first.table.scheduleRetry, trailingScheduleRetry].filter(retry => retry !== undefined)
  if (scheduleRetries.length && first.table.subjects.some(subject => subject.meetings.some(meeting => meeting.review.includes('schedule')))) {
    await tryColumnRetry(scheduleRetries, 2)
  }
  options.signal?.throwIfAborted()
  return scoreForm(first, studentNumber, currentYear)
}
