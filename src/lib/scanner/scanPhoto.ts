import { recognize, type RecognitionStage } from './engine.ts'
import { ImageQualityError, prepareImage } from './image.ts'
import { corroborateStudentName, metadataFieldsNeedingRetry, parseForm, readStudentNumber, reconcileClassroomReadings, requireScheduleAgreement, retainReading, scoreForm,
  type Field, type ScanResult, type Subject, type TableColumnRetry, type TableRead } from './registrationForm.ts'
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
  for (const subject of trailing) {
    const retries = expanded.cellRetries?.get(subject)
    if (retries) original.cellRetries?.set(subject, retries)
  }
  original.reachedFooter = true
  original.unassigned = Math.max(original.unassigned, expanded.unassigned)
  original.unassignedUnitRows = Math.max(original.unassignedUnitRows, expanded.unassignedUnitRows)
  return true
}

function mergeDescriptionReadings(target: TableRead, subject: Subject, source: TableRead, other: Subject, otherIsFirst: boolean) {
  const existing = target.cellRetries?.get(subject)?.find(retry => retry.field === 'description')
  const reading = source.cellRetries?.get(other)?.find(retry => retry.field === 'description')
  if (existing && reading) existing.merge(reading, otherIsFirst)
}

function recoverTableFields(original: TableRead, expanded: TableRead) {
  const codes = expanded.subjects.map(subject => subject.code.value)
  if (new Set(codes).size !== codes.length) return
  let last = -1
  const matches = original.subjects.map(subject => {
    const index = codes.indexOf(subject.code.value, last + 1)
    if (index >= 0) last = index
    return index
  })
  if (matches.some(index => index < 0)) return
  for (const [index, subject] of original.subjects.entries()) {
    const candidate = expanded.subjects[matches[index]]
    mergeDescriptionReadings(original, subject, expanded, candidate, false)
    for (const key of subject.review.filter(field => field !== 'description' && !candidate.review.includes(field))) {
      if (key === 'units' && rules.patterns.subjectUnits.test(subject.units.value) && subject.units.value !== candidate.units.value) continue
      if (key === 'section' && rules.patterns.section.test(subject.section.value) && subject.section.value !== candidate.section.value
        && !(candidate.section.value.length === subject.section.value.length + 1 && candidate.section.value.endsWith(subject.section.value))) continue
      subject[key] = retainReading(subject[key], candidate[key])
      subject.review = subject.review.filter(field => field !== key)
    }
  }
}

export async function scanRegistrationPhoto(file: File, studentNumber: string | undefined, options: {
  fullForm?: boolean; signal?: AbortSignal; onStage?: (stage: ScanStage) => void
} = {}) {
  const currentYear = new Date().getFullYear()
  let confirmedNumber: Field | undefined
  let startedRecognition = false
  let pass = 0
  options.signal?.throwIfAborted()
  options.onStage?.('preparing-photo')

  function verifyNumber(number: Field | undefined) {
    if (!studentNumber || confirmedNumber || !number) return
    if (number.value !== studentNumber) throw new StudentNumberMismatchError()
    confirmedNumber = number
  }

  async function recognizeArea(area: number, horizontal?: readonly [number, number], top?: number, upscale?: number, backgroundRemoval = rules.image.backgroundRemoval) {
    options.signal?.throwIfAborted()
    const { image, pageWidth, pageHeight, x, y, scaleX, scaleY } = await prepareImage(file, { ...rules.image, area, horizontal, top, upscale, backgroundRemoval })
    try {
      options.signal?.throwIfAborted()
      const onStage = startedRecognition ? undefined : options.onStage
      startedRecognition = true
      const passId = ++pass
      const lines = await recognize(image, { signal: options.signal, onStage })
      options.signal?.throwIfAborted()
      return {
        pageWidth, pageHeight, pass: passId,
        lines: lines.map(line => ({ ...line, poly: line.poly.map(point => [x + point[0] * scaleX, y + point[1] * scaleY]) })),
      }
    } finally {
      // The worker can transfer the pixels. A transferred buffer is already detached.
      if (image.data.length) image.data.fill(0)
    }
  }

  function parseReading(reading: Awaited<ReturnType<typeof recognizeArea>>) {
    const parsed = parseForm(reading.lines, reading.pageWidth, currentYear, verifyNumber, reading.pass)
    if (confirmedNumber) parsed.metadata.studentNumber = retainReading(parsed.metadata.studentNumber, confirmedNumber)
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
        first.metadata[key] = retainReading(first.metadata[key], value)
        if (key === 'studentName') first.nameRetry = retry.nameRetry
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
  const initialTable = first.table
  let trailingScheduleRetry: TableColumnRetry | undefined
  const needsExpanded = !first.table.reachedFooter || needsWiderScan(result) || (studentNumber && !confirmedNumber)
  const expanded = !options.fullForm && needsExpanded ? await tryScanArea(1) : undefined
  if (expanded) {
    recoverMetadata(expanded)
    const artifactReadings = [...first.table.artifactReadings, ...expanded.table.artifactReadings]
    const originalTable = scoreForm(first, studentNumber, currentYear)
    const widerTable = scoreForm({ ...first, table: expanded.table }, studentNumber, currentYear)
    if (improvesTable(originalTable, widerTable)) {
      expanded.table.scheduleRetry?.apply(firstReading.lines, false, firstReading.pass)
      const widerCodes = expanded.table.subjects.map(subject => subject.code.value)
      for (const subject of expanded.table.subjects) {
        const previous = first.table.subjects.filter(row => row.code.value === subject.code.value)
        if (previous.length !== 1) continue
        if (widerCodes.indexOf(subject.code.value) === widerCodes.lastIndexOf(subject.code.value)) {
          mergeDescriptionReadings(expanded.table, subject, first.table, previous[0], true)
        }
        for (const key of ['code', 'units', 'section'] as const) subject[key] = retainReading(previous[0][key], subject[key])
      }
      first.table = expanded.table
    } else {
      first.table.unitsRetry?.apply(expanded.lines)
      first.table.scheduleRetry?.apply(expanded.lines, false, expanded.pass)
      recoverTableFields(first.table, expanded.table)
      if (recoverTrailingSubjects(first.table, expanded.table)) trailingScheduleRetry = expanded.table.scheduleRetry
    }
    first.table.artifactReadings = artifactReadings
  }

  if (studentNumber && !confirmedNumber && !options.fullForm) {
    throw new ImageQualityError('The scanner could not confirm the student number. Choose a clear image of the RTU Registration/Assessment Form with the Student Number label and number visible.')
  }

  async function tryColumnRetry(columns: TableColumnRetry[], upscale?: number, backgroundRemoval?: boolean) {
    const { pageWidth, pageHeight } = first
    const left = Math.max(0, Math.min(...columns.map(column => column.left))) / pageWidth
    const right = Math.min(pageWidth, Math.max(...columns.map(column => column.right))) / pageWidth
    const top = Math.max(0, Math.min(...columns.map(column => column.top))) / pageHeight
    const bottom = Math.min(pageHeight, Math.max(...columns.map(column => column.bottom))) / pageHeight
    if (left >= right || top >= bottom) return
    options.signal?.throwIfAborted()
    options.onStage?.('rechecking-details')
    const reading = await recognizeArea(bottom, [left, right], top, upscale, backgroundRemoval).catch(() => undefined)
    options.signal?.throwIfAborted()
    if (reading) for (const column of columns) column.apply(reading.lines, true, reading.pass)
  }

  const unitsRetry = first.table.unitsRetry
  if (unitsRetry && first.table.subjects.some(subject => subject.review.includes('units'))) {
    await tryColumnRetry([unitsRetry])
  }
  const scheduleRetries = [first.table.scheduleRetry, trailingScheduleRetry].filter(retry => retry !== undefined)
  if (scheduleRetries.length) await tryColumnRetry(scheduleRetries, 2)
  requireScheduleAgreement(first.table)

  if (first.table.cellRetries) for (const retries of first.table.cellRetries.values()) for (const retry of retries) {
    if (!retry.needed()) continue
    await tryColumnRetry([retry], 2, retry.field === 'schedule')
    if (retry.field === 'description') {
      if (retry.needed()) await tryColumnRetry([retry], 2, true)
      const closer = retry.closer()
      if (closer) await tryColumnRetry([closer], 3)
      const conflictCrop = retry.conflictCrop()
      if (conflictCrop) await tryColumnRetry([conflictCrop], 4)
    }
  }
  const { nameRetry } = first
  const name = first.metadata.studentName
  if (nameRetry && name) await tryColumnRetry([{ ...nameRetry, apply(lines) {
    const reading = nameRetry.read(lines)
    if (reading) first.metadata.studentName = corroborateStudentName(name, reading)
  } }], 2, true)
  options.signal?.throwIfAborted()
  requireScheduleAgreement(first.table)
  reconcileClassroomReadings(first.table)
  if (expanded) {
    const other = first.table === initialTable ? expanded.table : initialTable
    for (const reading of other.unassignedMeetingReadings) {
      const alreadyRetained = first.table.unassignedMeetingReadings.some(retained => retained.pass === reading.pass
        && retained.rowY === reading.rowY && retained.schedule.rawText === reading.schedule.rawText
        && retained.classroom.rawText === reading.classroom.rawText)
      if (!alreadyRetained) first.table.unassignedMeetingReadings.push(reading)
    }
  }
  return scoreForm(first, studentNumber, currentYear)
}
