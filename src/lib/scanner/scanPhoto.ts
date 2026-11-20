import { recognize } from './engine.ts'
import { ImageQualityError, prepareImage } from './image.ts'
import { metadataFieldsNeedingRetry, parseForm, readStudentNumber, scoreForm, type Field, type ScanResult, type Subject } from './registrationForm.ts'
import { rules } from './registrationFormRules.ts'

const compact = (value: string) => value.toUpperCase().replace(/\s+/g, '')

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

export async function scanRegistrationPhoto(file: File, studentNumber: string | undefined) {
  const currentYear = new Date().getFullYear()
  let confirmedNumber: Field | undefined

  function verifyNumber(number: Field | undefined) {
    if (!studentNumber || confirmedNumber || !number) return
    if (number.value !== studentNumber) throw new StudentNumberMismatchError()
    confirmedNumber = number
  }

  async function recognizeArea(area: number, horizontal?: readonly [number, number], top?: number) {
    const { image, pageWidth, pageHeight, x, y, scaleX, scaleY } = await prepareImage(file, { ...rules.image, area, horizontal, top })
    try {
      const lines = await recognize(image)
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

  if (studentNumber) {
    const identity = await recognizeArea(rules.image.identityArea, [0, rules.metadataSplit]).catch(error => {
      if (!(error instanceof ImageQualityError)) throw error
    })
    if (identity) verifyNumber(readStudentNumber(identity.lines, identity.pageWidth, currentYear))
  }

  const first = parseReading(await recognizeArea(rules.image.defaultArea))
  async function tryScanArea(area: number, horizontal?: readonly [number, number]) {
    const reading = await recognizeArea(area, horizontal).catch(() => undefined)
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

  const expanded = await tryScanArea(1)
  if (expanded) {
    recoverMetadata(expanded)
    const originalTable = scoreForm(first, studentNumber, currentYear)
    const widerTable = scoreForm({ ...first, table: expanded.table }, studentNumber, currentYear)
    if (improvesTable(originalTable, widerTable)) first.table = expanded.table
    else first.table.unitsRetry?.apply(expanded.lines)
  }

  if (studentNumber && !confirmedNumber) {
    throw new ImageQualityError('The student number could not be read clearly. Retake the photo with the student number in focus.')
  }

  const retry = first.table.unitsRetry
  if (retry && first.table.subjects.some(subject => subject.review.includes('units'))) {
    const { pageWidth, pageHeight } = first
    const horizontal = [Math.max(0, retry.left) / pageWidth, Math.min(pageWidth, retry.right) / pageWidth] as const
    const top = Math.max(0, retry.top) / pageHeight
    const bottom = Math.min(pageHeight, retry.bottom) / pageHeight
    const reading = await recognizeArea(bottom, horizontal, top).catch(() => undefined)
    if (reading) retry.apply(reading.lines)
  }
  return scoreForm(first, studentNumber, currentYear)
}
