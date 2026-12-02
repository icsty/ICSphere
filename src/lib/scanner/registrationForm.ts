import { rules } from './registrationFormRules.ts'
import { corroborateDescription, descriptionNeedsReview, descriptionReadingsConflict, hasDescriptionEvidence, initialDescription, readDescriptionPass, type DescriptionPass } from './subjectDescription.ts'

export type OcrLine = { text: string; score: number; poly: readonly (readonly number[])[] }
export type Field = { rawText: string; value: string; confidence: number }
type MeetingReading = Field & { pass: number }
export type UnassignedMeetingReading = { pass: number; rowY: number; schedule: Field; classroom: Field }
export type Meeting = {
  schedule: Field; scheduleReadings: MeetingReading[]; classroom: Field; classroomReadings: MeetingReading[]; day: string | null
  scheduleStatus: 'timed' | 'pending' | 'review'; classroomStatus: 'assigned' | 'unassigned' | 'review'
  scheduleIssue: 'conflicting' | 'uncorroborated' | 'unreadable' | null
  review: ('schedule' | 'classroom')[]
}
export type Subject = { code: Field; description: Field; units: Field; section: Field; meetings: Meeting[]; review: ('code' | 'description' | 'units' | 'section')[] }
type Label = keyof typeof rules.labels
type Metadata = Partial<Record<Label, Field>>
export type Extracted = Metadata & { schoolYear?: Field; semester?: Field; subjects: Subject[] }
export type ScanResult = {
  isValid: boolean
  confidence: number
  checks: { id: string; passed: boolean; reason: string }[]
  extracted: Extracted
  failureReasons: string[]
  unassignedRows: number
  unassignedMeetingReadings: UnassignedMeetingReading[]
  tableArtifactReadings: Field[]
}

export function formatStudentName(value: string) {
  const name = value.normalize('NFC').trim().replace(/\s+/gu, ' ').replace(/\s*,\s*/gu, ', ').trimEnd()
  const suffix = name.match(/\s(?:II|III|IV|VI|VII|VIII|IX)$/u)?.[0] ?? ''
  const parts = name.slice(0, name.length - suffix.length)
  const allLowercase = parts === parts.toLowerCase()
  return parts.replace(/[\p{L}\p{M}]+/gu, word => {
    if (!allLowercase && word !== word.toUpperCase()) return word
    const [initial] = word
    return initial.toUpperCase() + word.slice(initial.length).toLowerCase()
  }) + suffix
}

export function splitRegistrationName(field?: Field) {
  const value = field?.value.normalize('NFC').trim() ?? ''
  const comma = value.indexOf(',')
  if (comma < 0) {
    return { lastName: '', firstName: '', middleName: '', suffix: '', needsReview: Boolean(value || field?.rawText) }
  }

  const printedSurname = value.slice(0, comma).trim()
  const printedNames = value.slice(comma + 1).trim()
  const suffixPattern = /(?:,\s*|\s+)([Jj][Rr]\.?|[Ss][Rr]\.?|II|III|IV|V|VI|VII|VIII|IX|X)$/u
  const followingSuffix = suffixPattern.exec(printedNames)
  const surnameSuffix = suffixPattern.exec(printedSurname)
  const suffixMatch = followingSuffix ?? surnameSuffix
  const surname = printedSurname.slice(0, followingSuffix ? undefined : surnameSuffix?.index).trim()
  const givenAndMiddle = printedNames.slice(0, followingSuffix?.index).trim()
  const words = givenAndMiddle.split(/\s+/u)
  const lastWord = words.at(-1) ?? ''
  const hasMiddleInitial = words.length > 1 && !givenAndMiddle.includes(',') && /^\p{L}\p{M}*\.$/u.test(lastWord)
  // The RTU order suggests this split. The form has no separator between two full names.
  const suggestedSplit = words.length === 2 && words.every(word => /^\p{L}[\p{L}\p{M}'’\-\u2010\u2011]*$/u.test(word))
  const hasMiddle = hasMiddleInitial || suggestedSplit
  const suffix = suffixMatch?.[1] ?? ''
  const romanSuffix = /^[IVX]+$/.test(suffix)
  const bareRomanSuffix = romanSuffix && !suffixMatch?.[0].startsWith(',')
  return {
    lastName: formatStudentName(surname),
    firstName: formatStudentName(hasMiddle ? words.slice(0, -1).join(' ') : givenAndMiddle),
    middleName: hasMiddle ? formatStudentName(lastWord) : '',
    suffix: romanSuffix ? suffix : formatStudentName(suffix),
    needsReview: !rules.patterns.studentName.test(`${surname}, ${givenAndMiddle}`) || (field?.confidence ?? 0) < rules.minOcrConfidence
      || (words.length > 1 && !hasMiddleInitial) || bareRomanSuffix || Boolean(followingSuffix && surnameSuffix),
  }
}

type Box = Field & { x: number; right: number; y: number; height: number }
const clean = (value: string) => value.normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '')
const dashes = (value: string) => value.trim().replace(/[—–−]/g, '-')
const digits = (value: string) => value.toUpperCase().replace(/[OILSB]/g, char => rules.numericConfusions[char as keyof typeof rules.numericConfusions])
const mean = (values: number[]) => values.length ? values.reduce((total, value) => total + value, 0) / values.length : 0
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0
const labels = (Object.keys(rules.labels) as Label[]).filter(key => key !== 'blockSection')
const rightLabels: Label[] = ['term', 'totalUnits']

export function editDistance(a: string, b: string) {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (const char of a) {
    const next = [previous[0] + 1]
    for (let index = 0; index < b.length; index++) {
      next.push(Math.min(next[index] + 1, previous[index + 1] + 1, previous[index] + Number(char !== b[index])))
    }
    previous = next
  }
  return previous[b.length]
}

export function fuzzyMatch(value: string, keyword: string) {
  const target = clean(keyword)
  const candidate = clean(value)
  return Boolean(target && candidate) && editDistance(candidate, target) <= Math.floor(target.length * rules.maxKeywordError)
}

function prefix(value: string, keyword: string) {
  const targetLength = clean(keyword).length
  let endpoints = [...value.matchAll(/[\s:/]+/g)].map(match => match.index)
  endpoints = [...endpoints, value.length].filter(index => Math.abs(clean(value.slice(0, index)).length - targetLength) <= Math.floor(targetLength * rules.maxKeywordError))
  return endpoints
    .map(index => ({ index, error: editDistance(clean(value.slice(0, index)), clean(keyword)) }))
    .filter(candidate => candidate.error <= Math.floor(targetLength * rules.maxKeywordError))
    .sort((a, b) => a.error - b.error || b.index - a.index)[0]
}

function groupRows(lines: OcrLine[], knownSlope?: number) {
  const polygons = lines.filter(line => line.text.trim() && line.poly.length >= 4 && line.poly.every(point => point.length >= 2 && point.every(Number.isFinite)))
  const slope = knownSlope ?? median(polygons.map(({ poly }) => (poly[1][1] - poly[0][1]) / Math.max(1, poly[1][0] - poly[0][0])).filter(value => Math.abs(value) <= rules.maxSkew))
  const boxes = polygons.map(({ text, score, poly }) => {
    const top = mean([poly[0][1], poly[1][1]])
    const bottom = mean([poly[2][1], poly[3][1]])
    return { rawText: text, value: text.trim(), confidence: Math.max(0, Math.min(1, score || 0)),
      x: Math.min(...poly.map(point => point[0])), right: Math.max(...poly.map(point => point[0])),
      y: (top + bottom) / 2 - slope * mean(poly.map(point => point[0])), height: Math.max(1, bottom - top) }
  })
  const height = median(boxes.map(box => box.height))
  return { boxes, rows: clusterRows(boxes, height), height, slope }
}

function clusterRows(boxes: Box[], height: number) {
  const rows: Box[][] = []
  for (const box of [...boxes].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.at(-1)
    if (row && Math.abs(box.y - mean(row.map(item => item.y))) <= height * rules.rowTolerance) row.push(box)
    else rows.push([box])
  }
  return rows.map(row => row.sort((a, b) => a.x - b.x))
}

function join(boxes: Field[]): Field {
  return {
    rawText: boxes.map(box => box.rawText).join(' '), value: boxes.map(box => box.value).join(' ').trim(),
    confidence: mean(boxes.map(box => box.confidence)),
  }
}

export function retainReading(field: Field | undefined, next: Field, selected = next): Field {
  return { ...selected, rawText: [...new Set([field?.rawText, next.rawText].filter(Boolean))].join('\n') }
}

const nameLetters = (value: string) => [...value.normalize('NFC').matchAll(/\p{L}\p{M}*/gu)]

export function corroborateStudentName(original: Field, reading: Field): Field {
  const comma = original.value.indexOf(',')
  const givenNames = original.value.slice(comma + 1)
  const sameLetters = (value: string) => nameLetters(value).map(match => match[0].toLowerCase()).join('')
  if (comma < 0 || reading.confidence < rules.minOcrConfidence || /\s/.test(givenNames.trim())
    || sameLetters(original.value) !== sameLetters(reading.value)) return retainReading(original, reading, original)

  const surnameLength = nameLetters(original.value.slice(0, comma)).length
  const letterPositions = nameLetters(givenNames)
  const breaks = new Set<number>()
  const reread = reading.value.normalize('NFC')
  for (const gap of reread.matchAll(/\s+/g)) {
    const before = reread.slice(0, gap.index)
    const after = reread.slice(gap.index + gap[0].length)
    if (!/[\p{L}\p{M}]$/u.test(before) || !/^\p{L}/u.test(after)) continue
    const position = nameLetters(before).length - surnameLength
    if (position > 0 && position < letterPositions.length) breaks.add(letterPositions[position].index)
  }
  let value = givenNames.normalize('NFC')
  for (const position of [...breaks].sort((a, b) => b - a)) value = value.slice(0, position) + ' ' + value.slice(position)
  return retainReading(original, reading, { ...original, value: original.value.slice(0, comma + 1) + value })
}

function normalizeMetadata(key: Label, value: string) {
  switch (key) {
    case 'studentNumber': return digits(dashes(value)).replace(/\s/g, '')
    case 'courseNumber': return dashes(value).toUpperCase().replace(/^([A-Z]+-)(.+)$/, (_, head: string, tail: string) => head + digits(tail))
    case 'term': return dashes(value).toUpperCase().replace(/\s*-\s*/g, '-').replace(/^(.{4})-/, (_, year: string) => digits(year) + '-')
    case 'totalUnits': return normalizeSubjectUnits(value)
    case 'blockSection': return sectionCode(value)
    default: return value
  }
}

function programMatches(value: string) {
  const code = clean(value.replace(/^[|:;=]+\s*/, '').split(/[:\s]/)[0])
  return Boolean(code) && editDistance(code, rules.program) <= rules.programEdits
}

function fieldMatches(key: Label, value: string, currentYear: number) {
  switch (key) {
    case 'program': return programMatches(value)
    case 'gender': return /^(?:Female|Male)$/i.test(value)
    case 'totalUnits': return rules.patterns.units.test(value)
    case 'blockSection': return rules.patterns.section.test(value)
    case 'term': {
      const year = Number(rules.patterns.term.exec(value)?.[1])
      return year >= currentYear - rules.termPastYears && year <= currentYear + rules.termFutureYears
    }
    default: return rules.patterns[key].test(value)
  }
}

function metadataAnchors(boxes: Box[], keys: Label[], height: number) {
  const claimed = new Set<Box>()
  return [...boxes].sort((a, b) => a.x - b.x).flatMap(box => {
    if (claimed.has(box)) return []
    const next = boxes.filter(part => !claimed.has(part) && part.x > box.x
      && Math.abs(part.y - box.y) <= height * rules.rowTolerance).sort((a, b) => a.x - b.x)
    const parts = [box, ...next.slice(0, 2)]
    const matches = keys.flatMap(key => parts.flatMap((_, index) => {
      const source = parts.slice(0, index + 1)
      const text = join(source)
      const match = prefix(text.value, rules.labels[key])
      if (!match) return []
      const remainder = { rawText: text.rawText, value: text.value.slice(match.index), confidence: parts[index].confidence }
      return [{ key, source, remainder, error: match.error, y: mean(source.map(part => part.y)), right: Math.max(...source.map(part => part.right)) }]
    }))
    const best = matches.sort((a, b) => a.error - b.error || a.source.length - b.source.length)[0]
    if (!best) return []
    for (const part of best.source) claimed.add(part)
    return [best]
  })
}

function findLabels(boxes: Box[], height: number, split: number, currentYear: number) {
  const metadata: Metadata = {}
  let firstLabelY = Infinity
  for (const right of [false, true]) {
    const block = boxes.filter(box => (box.x >= split) === right)
    const anchors = metadataAnchors(block, [...(right ? rightLabels : labels.filter(key => !rightLabels.includes(key))), 'blockSection'], height)
    const labelBoxes = new Set(anchors.flatMap(anchor => anchor.source))
    const values = block.filter(box => !labelBoxes.has(box)).sort((a, b) => a.x - b.x)
    const assigned = new Map(anchors.map(anchor => [anchor, [] as Field[]]))
    for (const box of values) {
      const nearby = anchors.filter(anchor => box.x >= anchor.right - height * 0.25
        && Math.abs(box.y - anchor.y) <= height * rules.metadataRowTolerance)
        .sort((a, b) => Math.abs(box.y - a.y) - Math.abs(box.y - b.y))
      if (nearby[0] && (!nearby[1] || Math.abs(box.y - nearby[0].y) < Math.abs(box.y - nearby[1].y))) {
        assigned.get(nearby[0])?.push(box)
      }
    }
    const readings = anchors.flatMap(anchor => {
      firstLabelY = Math.min(firstLabelY, anchor.y)
      const separator = anchor.key === 'program' ? rules.programSeparator : rules.valueSeparator
      const parts = [anchor.remainder, ...(assigned.get(anchor) ?? [])].filter(part => part.value)
      const start = parts.findIndex(part => !separator.test(part.value))
      if (start < 0) return []
      const candidates = parts.slice(start)
      const genderValues = anchor.key === 'gender' ? candidates.filter(part => fieldMatches('gender', part.value.replace(/^[\s:;=|]+/, ''), currentYear)) : []
      const field = join(genderValues.length === 1 ? genderValues : candidates)
      // OCR can attach the printed separator to the value in its own box.
      field.value = normalizeMetadata(anchor.key, field.value.replace(/^[\s:;=|]+/, ''))
      return [{ key: anchor.key, field, error: anchor.error, formatted: fieldMatches(anchor.key, field.value, currentYear) }]
    })
    readings.sort((a, b) => Number(b.formatted) - Number(a.formatted) || a.error - b.error || b.field.confidence - a.field.confidence)
    for (const { key, field } of readings) metadata[key] ??= field
    if (right) {
      const terms = block.flatMap(box => {
        const code = box.value.match(/(?<!\d)\d{4}\s*[-–—−]\s*(?:[123]S|SUM(?:MER)?|MIDYEAR)\b/i)?.[0]
        const value = code ? normalizeMetadata('term', code) : ''
        return fieldMatches('term', value, currentYear) ? [{ box, value }] : []
      })
      if (terms.length === 1) {
        const { box, value } = terms[0]
        if (!fieldMatches('term', metadata.term?.value ?? '', currentYear)) metadata.term = { rawText: box.rawText, value, confidence: box.confidence }
        const totals = values.filter(candidate => candidate.y > box.y && candidate.y - box.y <= height * 2.7
          && /^\d{1,2}\.\d{1,2}$/.test(candidate.value))
        if (!fieldMatches('totalUnits', metadata.totalUnits?.value ?? '', currentYear) && totals.length === 1) {
          metadata.totalUnits = join(totals)
        }
      }
    } else {
      // A format can corroborate a reading when neighboring labels locate its row.
      const number = values.find(box => metadata.studentNumber?.value === normalizeMetadata('studentNumber', box.value))
      const gender = anchors.find(anchor => anchor.key === 'gender')
      const names = values.filter(box => number && gender && Math.abs(box.x - number.x) <= height
        && box.y > number.y && box.y < gender.y && fieldMatches('studentName', box.value, currentYear))
      if (!fieldMatches('studentName', metadata.studentName?.value ?? '', currentYear) && names.length === 1) {
        metadata.studentName = join(names)
      }
      const programs = block.filter(box => clean(box.value.split(/[:\s]/)[0]) === rules.program)
      if (!fieldMatches('program', metadata.program?.value ?? '', currentYear) && programs.length === 1) {
        metadata.program = join(programs)
      }
    }
  }
  return { metadata, firstLabelY }
}

function headingBoxes(row: Box[]) {
  return row.flatMap(box => {
    for (const delimiter of box.value.matchAll(/[\s!|;]+/g)) {
      const end = delimiter.index + delimiter[0].length
      const left = box.value.slice(0, delimiter.index)
      const right = box.value.slice(end)
      if (rules.columns.some((label, index) => fuzzyMatch(left, label) && rules.columns[index + 1] && fuzzyMatch(right, rules.columns[index + 1]))) {
        const x = box.x + (box.right - box.x) * end / box.value.length
        return [{ ...box, right: x, value: left }, { ...box, x, value: right }]
      }
    }
    return [box]
  }).sort((a, b) => a.x - b.x)
}

function columnStarts(row: Box[]) {
  return rules.columns.map(label => row.findIndex((_, start) => {
    for (let count = 1; count <= Math.min(3, row.length - start); count++)
      if (fuzzyMatch(join(row.slice(start, start + count)).value, label)) return true
    return false
  }))
}

function footerRow(row: Box[]) {
  return row.some((box, index) => rules.footer.some(anchor => fuzzyMatch(box.value, anchor)
    || fuzzyMatch(join(row.slice(index, index + 2)).value, anchor)))
}

function subjectCode(value: string) {
  return dashes(value).toUpperCase().replace(/\s/g, '')
}

function sectionCode(value: string) {
  return subjectCode(value).replace(/^1(?=[A-Z]{2,4}-)/, 'I').replace(/[.·•]$/, '')
    .replace(/^([A-Z]{2,5}-)([\dOILSB]{2})-([\dOILSB]{2,4})([A-Z])$/, (_, head: string, block: string, number: string, tail: string) => head + digits(block) + '-' + digits(number) + tail)
}

const unitsColumn = 2
const scheduleColumn = 4
const subjectUnitRowTolerance = 1.15
const isUnitToken = (value: string) => /^[0-9OILSB.,\s]+$/i.test(value.normalize('NFKC'))
const hasUnitDigitOrSeparator = (value: string) => /[\d.,]/.test(value.normalize('NFKC'))

function normalizeSubjectUnits(value: string) {
  const reading = digits(value.normalize('NFKC'))
  const compact = reading.replace(/\s/g, '')
  // A comma can stand for the printed decimal point. Only accept it in a complete amount.
  if (/^\d{1,2}[.,]\d{2}\.?$/.test(compact)) return compact.replace(/\.$/, '').replace(',', '.')
  // A visible decimal point lets us join split glyphs. "3 00" remains uncertain.
  const decimalPoint = reading.indexOf('.')
  return decimalPoint >= 0 && decimalPoint === reading.lastIndexOf('.') ? reading.replace(/\s/g, '') : reading
}

function splitUnitsAndSection(box: Box, sectionX: number, height: number, knownSections: Set<string>) {
  if (box.x >= sectionX || box.right <= sectionX + height * rules.columnTolerance) return
  const text = box.value.normalize('NFKC')
  const match = /^([0-9OILSB]{1,2}\s*[.,]\s*[0-9OILSB]\s*[0-9OILSB])\s*[|:;]?\s*(\S.*)$/i.exec(text)
  if (!match) return
  const [, reading, neighbor] = match
  const section = sectionCode(neighbor)
  if (!rules.patterns.section.test(section) || (/^\d/.test(neighbor) && !knownSections.has(section))) return
  const right = Math.min(sectionX, box.x + (box.right - box.x) * reading.length / text.length)
  return { units: { ...box, right, value: reading }, section: { ...box, x: sectionX, value: neighbor } }
}

function inferredColumn(rows: Box[][], headings: (Box | undefined)[], missing: number, height: number, width: number) {
  const lower = headings[missing - 1]
  const upper = headings[missing + 1]
  const neighbor = lower ?? upper
  if (!neighbor) return
  const y = lower && upper ? (lower.y + upper.y) / 2 : neighbor.y
  const baseline = headings[0]?.y ?? y
  const matches = [
    (value: string) => rules.patterns.subject.test(subjectCode(value)),
    (value: string) => /\p{L}{3}/u.test(value),
    (value: string) => isUnitToken(value) && hasUnitDigitOrSeparator(value)
      && rules.patterns.subjectUnits.test(normalizeSubjectUnits(value)),
    (value: string) => rules.patterns.section.test(sectionCode(value)),
    (value: string) => Boolean(parseMeetingSchedule(value)) || isUnscheduled(value),
    (value: string) => rules.patterns.room.test(value),
  ][missing]
  const end = rows.findIndex(footerRow)
  const cells = (end < 0 ? rows : rows.slice(0, end)).flat()
  const codes = cells.filter(box => !/\s/.test(box.value) && box.x < (headings[1]?.x ?? headings[2]?.x ?? width) - height * 0.5
    && rules.patterns.subject.test(subjectCode(box.value)))
  const evidence = new Set<Box>()
  const rowTolerance = missing === unitsColumn ? subjectUnitRowTolerance : 0.7
  for (const code of codes) {
    const candidates = cells.filter(box => (missing === 0 || box !== code) && box.x > (lower?.x ?? -height) + height * 0.5 && box.x < (upper?.x ?? width) - height * 0.5
      && Math.abs(box.y - code.y - (y - baseline)) <= height * rowTolerance && matches(box.value))
    if (candidates.length === 1) evidence.add(candidates[0])
  }
  const position = median([...evidence].map(box => box.x))
  return [...evidence].filter(box => Math.abs(box.x - position) <= height).length >= 2 ? { x: position, y } : undefined
}

type TableHeader = { start: number; end: number; columns: { x: number; y: number }[] }

function tableHeader(rows: Box[][], height: number, width: number) {
  let recovered: TableHeader | undefined
  for (const [index, row] of rows.entries()) {
    if (footerRow(row)) break
    const next = rows[index + 1]
    const windows = [row]
    // A curved row can place its first and last headings on different baselines.
    if (next && Math.abs(mean(next.map(box => box.y)) - mean(row.map(box => box.y))) <= height * rules.metadataRowTolerance) windows.push([...row, ...next])
    for (const [offset, window] of windows.entries()) {
      const boxes = headingBoxes(window)
      const starts = columnStarts(boxes)
      const found = starts.filter(start => start >= 0)
      if (found.length < rules.columns.length - 1 || found.some((start, column) => column > 0 && start <= found[column - 1])) continue
      const headings = starts.map(start => boxes[start])
      const end = index + offset
      if (found.length === rules.columns.length) return { start: index, end, columns: headings }
      const missing = starts.indexOf(-1)
      const position = inferredColumn(rows.slice(end + 1), headings, missing, height, width)
      if (position && !recovered) {
        recovered = { start: index, end, columns: headings.map((heading, column) => column === missing ? position : heading) }
      }
    }
  }
  return recovered
}

const dayCodesByName = Object.fromEntries(Object.entries(rules.dayLetters).flatMap(([code, day]) =>
  [[day.toLowerCase(), code], [day.slice(0, 3).toLowerCase(), code]]))
const dayNames = new RegExp('\\b(?:' + Object.keys(dayCodesByName).join('|') + ')\\b', 'gi')

export function parseMeetingSchedule(value: string) {
  const normalized = dashes(value.normalize('NFKC')).replace(dayNames, name => dayCodesByName[name.toLowerCase()])
    .replace(/\band\b/gi, '/').replace(/^([MTWHFSU][MTWHFSU ,/]*)\s*[.,:]\s*(?=[0-9OILSB])/i, '$1 ')
    .replace(/(?<=\d)ρ/gu, 'p')
    .replace(/[0-9OILSB]{1,2}\s*:\s*[0-9OILSB]\s*[0-9OILSB]/gi, time => digits(time).replace(/\s/g, ''))
  const match = rules.patterns.schedule.exec(normalized)
  if (!match) return null
  const [, codes, startHour, startMinute, startMeridiem, endHour, endMinute, endMeridiem] = match
  const days = Array.from(codes.toUpperCase().replace(/[\s/,]/g, '')) as (keyof typeof rules.dayLetters)[]
  if (new Set(days).size !== days.length) return null
  const time = (hour: string, minute: string, meridiem: string) => `${Number(hour)}:${minute} ${meridiem.toUpperCase()}M`
  const formTime = (hour: string, minute: string, meridiem: string) => `${Number(hour)}:${minute}${meridiem.toLowerCase()}`
  return {
    days,
    day: days.map(code => rules.dayLetters[code]).join(', '),
    time: `${time(startHour, startMinute, startMeridiem)} – ${time(endHour, endMinute, endMeridiem)}`,
    formatted: `${days.join('/')} ${formTime(startHour, startMinute, startMeridiem)} - ${formTime(endHour, endMinute, endMeridiem)}`,
  }
}

function markerText(value: string) {
  return value.normalize('NFKC').trim().replace(/[⁄∕]/g, '/').replace(/[.·•]+$/u, '').trimEnd()
}

export function isUnscheduled(value: string) {
  const marker = dashes(markerText(value)).replace(/(?<=A)\s*\.\s*(?=N)/gi, ' · ')
  return rules.patterns.unscheduled.test(marker) || /^(?:unscheduled|schedule pending)$/i.test(marker)
}

export function classroomState(value: string): Meeting['classroomStatus'] {
  const room = markerText(value)
  if (/^N\s*\/?\s*A$/i.test(room)) return 'unassigned'
  return !/^N\s*[I1|]\s*A$/i.test(room) && rules.patterns.room.test(room) ? 'assigned' : 'review'
}

function joinSchedule(parts: Box[]) {
  const reading = join(parts)
  const evidence = isUnscheduled(reading.value) ? parts.filter(box => /\p{L}/u.test(box.value)) : parts
  if (evidence.length) reading.confidence = Math.min(...evidence.map(box => box.confidence))
  return reading
}

function joinClassroom(parts: Box[]) {
  const reading = join(parts)
  reading.value = reading.value.replace(/\s*[.·•]$/, '')
  if (classroomState(reading.value) === 'unassigned') {
    const evidence = parts.filter(box => /\p{L}/u.test(box.value))
    if (evidence.length) reading.confidence = Math.min(...evidence.map(box => box.confidence))
  }
  return reading
}

export function reviewMeetingSchedule(value: string, scannedValue: string, confirmedAgainstForm = false, scanNeedsReview = false) {
  const schedule = parseMeetingSchedule(value)
  const unscheduled = isUnscheduled(value)
  const scanned = parseMeetingSchedule(scannedValue)
  const matches = unscheduled ? isUnscheduled(scannedValue) : Boolean(schedule && scanned && schedule.time === scanned.time
    && schedule.days.length === scanned.days.length && schedule.days.every(day => scanned.days.includes(day)))
  const valid = Boolean(schedule || unscheduled)
  const needsConfirmation = valid && (!matches || scanNeedsReview)
  return { schedule, unscheduled, valid, needsConfirmation, needsReview: !valid || (needsConfirmation && !confirmedAgainstForm) }
}

function nearestTableRow(y: number, baselines: (number | undefined)[], height: number, tolerance: number) {
  const [closest, next] = baselines.flatMap((baseline, index) =>
    baseline === undefined ? [] : [{ index, distance: Math.abs(y - baseline) }],
  ).filter(row => row.distance <= height * tolerance).sort((a, b) => a.distance - b.distance)
  // Leave readings near the midpoint uncertain, including around a meeting continuation.
  return closest && (!next || next.distance - closest.distance >= height * 0.25) ? closest.index : undefined
}

function assignSubjectUnits(baselines: (number | undefined)[], candidates: Box[], height: number) {
  const unitsByRow = baselines.map(() => [] as Box[])
  for (const box of candidates) {
    const index = nearestTableRow(box.y, baselines, height, subjectUnitRowTolerance)
    if (index !== undefined) unitsByRow[index].push(box)
  }
  return unitsByRow
}

function readSubjectUnits(boxes: Box[], height: number, section?: Box) {
  const parts = boxes.filter(box => !section || (box.x < section.x && box.right <= section.x + height * 0.25))
    .sort((a, b) => a.x - b.x)
  const units = join(parts)
  const confident = parts.filter(box => box.confidence >= rules.minOcrConfidence)
  // A low-confidence fragment next to a complete printed amount cannot add another digit.
  if (parts.length > 1 && confident.length === 1 && rules.patterns.subjectUnits.test(normalizeSubjectUnits(confident[0].value))) {
    return { units: { ...units, value: normalizeSubjectUnits(confident[0].value), confidence: confident[0].confidence }, needsReview: false }
  }
  const disconnected = parts.some((box, index) => {
    const previous = parts[index - 1]
    return previous && (
      box.x - previous.right > height * rules.columnTolerance || Math.abs(box.y - previous.y) > height * rules.rowTolerance
    )
  })
  const recognizable = !disconnected && hasUnitDigitOrSeparator(units.value)
  if (recognizable) units.value = normalizeSubjectUnits(units.value)
  const needsReview = !recognizable || !rules.patterns.subjectUnits.test(units.value) || parts.some(box => box.confidence < rules.minOcrConfidence)
  return { units, needsReview }
}

export type TableColumnRetry = {
  left: number; right: number; top: number; bottom: number
  apply: (lines: OcrLine[], fromFocusedCrop?: boolean, pass?: number) => void
}

type RetryBounds = Omit<TableColumnRetry, 'apply'>
type DescriptionRetry = TableColumnRetry & {
  field: 'description'; needed: () => boolean; closer: () => TableColumnRetry | undefined
  conflictCrop: () => TableColumnRetry | undefined
  passes: DescriptionPass[]; merge: (other: DescriptionRetry, otherIsFirst: boolean) => void; original: Field
}
type FieldRetry = TableColumnRetry & { field: 'section' | 'schedule'; needed: () => boolean }
type CellRetry = DescriptionRetry | FieldRetry
type NameRetry = RetryBounds & { read: (lines: OcrLine[]) => Field | undefined }

export type TableRead = {
  found: boolean; reachedFooter: boolean; subjects: Subject[]; unassigned: number; unassignedUnitRows: number
  artifactReadings: Field[]
  unassignedMeetingReadings: UnassignedMeetingReading[]
  unitsRetry?: TableColumnRetry; scheduleRetry?: TableColumnRetry
  cellRetries?: Map<Subject, CellRetry[]>
}

function readMeeting(schedule: Field, classroom: Field, pass: number): Meeting {
  const parsed = parseMeetingSchedule(schedule.value)
  const pending = isUnscheduled(schedule.value)
  const classroomStatus = classroom.confidence >= rules.minOcrConfidence ? classroomState(classroom.value) : 'review'
  const review: Meeting['review'] = []
  const scheduleStatus = pending && schedule.confidence >= rules.minOcrConfidence ? 'pending' : parsed ? 'timed' : 'review'
  if (scheduleStatus === 'review') review.push('schedule')
  if (classroomStatus === 'review') review.push('classroom')
  const reading = parsed ? { ...schedule, value: parsed.formatted } : pending ? { ...schedule, value: 'N/A' } : schedule
  return {
    schedule: reading, scheduleReadings: schedule.rawText ? [{ ...reading, pass }] : [],
    classroom: classroomStatus === 'unassigned' ? { ...classroom, value: 'N/A' } : classroom,
    classroomReadings: classroom.rawText ? [{ ...classroom, pass }] : [],
    day: parsed?.day ?? null, scheduleStatus, classroomStatus, scheduleIssue: scheduleStatus === 'review' ? 'unreadable' : null, review,
  }
}

const ocrClock = '(0?[1-9]|1[0-2])\\s*[:.]?\\s*([0-5]\\d)\\s*([apρ])(?:\\.?m\\.?)?'
const punctuatedSchedule = new RegExp(`^([MTWHFSU](?:[\\s/,]*[MTWHFSU])*)\\s*[.,:]?\\s*${ocrClock}\\s*[-:;]?\\s*${ocrClock}$`, 'i')

function repairSchedulePunctuation(value: string) {
  const match = punctuatedSchedule.exec(dashes(value.normalize('NFKC')))
  if (!match) return value
  // Both complete clock readings delimit the missing punctuation. The day is unchanged.
  const [, day, startHour, startMinute, startPeriod, endHour, endMinute, endPeriod] = match
  const meridiem = (period: string) => period.toLowerCase().replace('ρ', 'p')
  return `${day} ${startHour}:${startMinute}${meridiem(startPeriod)} - ${endHour}:${endMinute}${meridiem(endPeriod)}`
}

function scheduleMeaning(value: string) {
  if (isUnscheduled(value)) return 'pending'
  const parsed = parseMeetingSchedule(value)
  return parsed ? `${[...parsed.days].sort().join('')} ${parsed.time}` : undefined
}

function scheduleCandidate(reading: Field) {
  const parsed = parseMeetingSchedule(repairSchedulePunctuation(reading.value))
  const value = parsed?.formatted ?? (isUnscheduled(reading.value) ? 'N/A' : '')
  const meaning = scheduleMeaning(value)
  return meaning ? { value, meaning } : null
}

export function meetingScheduleCandidates(meeting: Meeting) {
  const values = new Map<string, string>()
  for (const reading of meeting.scheduleReadings) {
    const candidate = scheduleCandidate(reading)
    if (candidate && !values.has(candidate.meaning)) values.set(candidate.meaning, candidate.value)
  }
  return [...values.values()]
}

function contradictsTimedReading(reading: Field, candidate: Field) {
  if (reading.confidence < rules.minOcrConfidence) return false
  const repaired = scheduleMeaning(repairSchedulePunctuation(reading.rawText))
  if (repaired) return repaired !== scheduleMeaning(candidate.value)
  const clock = /(?<!\d)(\d{1,2})\s*[:.]?\s*(\d{2})\s*([apρ])?/gi
  const clocks = [...reading.rawText.matchAll(clock)]
  if (!clocks.length) return false
  const prefix = reading.rawText.trim().split(/\d/, 1)[0].replace(/[\s.,:/-]/g, '').toUpperCase().split('').sort().join('')
  const days = parseMeetingSchedule(candidate.value)?.days.slice().sort().join('')
  // An extra or ambiguous day glyph is significant even when the times agree.
  if (prefix && prefix !== days) return true
  const expected = [...candidate.value.matchAll(clock)]
  return clocks.some(([, hour, minute, period], index) => !expected.some(([, otherHour, otherMinute, otherPeriod], position) =>
    (clocks.length === 1 || index === position) && Number(hour) === Number(otherHour) && minute === otherMinute
    && (!period || period.toLowerCase().replace('ρ', 'p') === otherPeriod)))
}

export function requireScheduleAgreement(table: TableRead) {
  for (const { meetings } of table.subjects) for (const meeting of meetings) {
    const readings = meeting.scheduleReadings
    const candidates = readings.flatMap(reading => {
      const candidate = scheduleCandidate(reading)
      return candidate ? [{ reading: { ...reading, value: candidate.value }, meaning: candidate.meaning }] : []
    })
    const acceptable = candidates.filter(({ reading }) => reading.confidence >= rules.minOcrConfidence)
    const candidate = acceptable[0]
    const comparable = candidate?.meaning === 'pending' ? acceptable : candidates
    const conflict = new Set(comparable.map(({ meaning }) => meaning)).size > 1 || Boolean(candidate && candidate.meaning !== 'pending'
      && readings.some(reading => !scheduleMeaning(reading.value) && contradictsTimedReading(reading, candidate.reading)))
    const agreeingPasses = new Set(acceptable.filter(reading => reading.meaning === candidate?.meaning).map(({ reading }) => reading.pass))
    const issue = conflict ? 'conflicting' : !candidate ? 'unreadable' : candidate.meaning !== 'pending' && agreeingPasses.size < 2 ? 'uncorroborated' : null
    meeting.scheduleIssue = issue
    if (candidate) meeting.schedule = candidate.reading
    meeting.scheduleStatus = issue ? 'review' : candidate?.meaning === 'pending' ? 'pending' : 'timed'
    meeting.day = meeting.scheduleStatus === 'timed' ? parseMeetingSchedule(meeting.schedule.value)?.day ?? null : null
    meeting.review = meeting.review.filter(key => key !== 'schedule')
    if (issue) meeting.review.push('schedule')
  }
}

export function reconcileClassroomReadings(table: TableRead) {
  for (const { meetings } of table.subjects) for (const meeting of meetings) {
    const readable = meeting.classroomReadings.flatMap(reading => {
      const status = classroomState(reading.value)
      if (reading.confidence < rules.minOcrConfidence || status === 'review') return []
      return [{ reading, status, value: status === 'unassigned' ? 'N/A' : reading.value }]
    })
    const original = readable[0]
    const conflict = new Set(readable.map(({ value }) => value.toUpperCase().replace(/\s+/g, ' '))).size > 1
    meeting.classroomStatus = original && !conflict ? original.status : 'review'
    if (original) meeting.classroom = { ...original.reading, value: original.value }
    meeting.review = meeting.review.filter(field => field !== 'classroom')
    if (meeting.classroomStatus === 'review') meeting.review.push('classroom')
  }
}

function addMeetingReading(readings: MeetingReading[], field: Field, pass: number) {
  if (field.rawText && !readings.some(reading => reading.pass === pass && reading.rawText === field.rawText)) {
    readings.push({ ...field, pass })
  }
}

function createScheduleRetry(
  meetings: Map<number, Meeting>, baselines: number[], bounds: Omit<TableColumnRetry, 'apply'>, height: number, slope: number,
  scheduleOffset: number, classroomOffset: number, nextPass: (pass?: number) => number, unassigned: UnassignedMeetingReading[],
): TableColumnRetry {
  const { left, right, top, bottom } = bounds
  return {
    ...bounds,
    apply(lines, fromFocusedCrop = false, pass) {
      const passId = nextPass(pass)
      const schedules = new Map<number, Box[]>()
      const classrooms = new Map<number, Box[]>()
      const orphaned: Box[] = []
      for (const box of groupRows(lines, slope).boxes) {
        const y = box.y + slope * (box.x + box.right) / 2
        const inSchedule = box.x >= left && box.right <= right
        const inClassroom = !inSchedule && !fromFocusedCrop && box.x >= right - height * rules.columnTolerance
        if ((!inSchedule && !inClassroom) || y < top || y > bottom) continue
        const alignedY = box.y - (inSchedule ? scheduleOffset : classroomOffset)
        const index = nearestTableRow(alignedY, baselines, height, 0.85)
        if (index === undefined || !meetings.has(index)) {
          orphaned.push({ ...box, y: alignedY })
          continue
        }
        const readings = inSchedule ? schedules : classrooms
        const parts = readings.get(index) ?? []
        parts.push(box)
        readings.set(index, parts)
      }
      for (const [index, parts] of schedules) {
        addMeetingReading(meetings.get(index)!.scheduleReadings, joinSchedule(parts.sort((a, b) => a.x - b.x)), passId)
      }
      for (const [index, parts] of classrooms) {
        addMeetingReading(meetings.get(index)!.classroomReadings, joinClassroom(parts.sort((a, b) => a.x - b.x)), passId)
      }
      for (const row of clusterRows(orphaned, height)) {
        const schedule = joinSchedule(row.filter(box => box.right <= right))
        const classroom = joinClassroom(row.filter(box => box.right > right))
        const rowY = mean(row.map(box => box.y))
        const meetingText = scheduleCandidate(schedule) || /^(?:[MTWHFSU][\s.,:/-]*\d|N\s*[/I1|]?\s*A)/i.test(schedule.value)
        if ((meetingText || classroomState(classroom.value) !== 'review')
          && !unassigned.some(reading => reading.pass === passId && Math.abs(reading.rowY - rowY) <= height
            && (!schedule.rawText || reading.schedule.rawText === schedule.rawText)
            && (!classroom.rawText || reading.classroom.rawText === classroom.rawText))) {
          unassigned.push({ pass: passId, rowY, schedule, classroom })
        }
      }
    },
  }
}

function createCellRetry(
  field: FieldRetry['field'], bounds: RetryBounds, height: number, slope: number,
  needed: FieldRetry['needed'], belongsToCell: (box: Box) => boolean, accept: (reading: Field, pass?: number) => void,
): FieldRetry {
  return { ...bounds, field, needed, apply(lines, _fromFocusedCrop, pass) {
    if (!needed()) return
    const reading = readRetryCell(lines, bounds, height, slope, belongsToCell)
    if (reading) accept(reading, pass)
  } }
}

function retryCellBoxes(lines: OcrLine[], bounds: RetryBounds, height: number, slope: number, belongsToCell: (box: Box) => boolean) {
  return groupRows(lines, slope).boxes.filter(box => box.x >= bounds.left - height * 0.25
    && box.right <= bounds.right + height * 0.25 && belongsToCell(box)).sort((a, b) => a.x - b.x)
}

function readRetryCell(lines: OcrLine[], bounds: RetryBounds, height: number, slope: number, belongsToCell: (box: Box) => boolean) {
  const parts = retryCellBoxes(lines, bounds, height, slope, belongsToCell)
  if (parts.length) return { ...join(parts), confidence: Math.min(...parts.map(box => box.confidence)) }
}

function createDescriptionRetry(subject: Subject, first: DescriptionPass, bounds: RetryBounds, center: number,
  height: number, slope: number, belongsToCell: (box: Box) => boolean): DescriptionRetry {
  const passes = [first]
  const needed = () => subject.review.includes('description')
  function update(original: Field) {
    const selected = descriptionNeedsReview(original) ? corroborateDescription(passes) : original
    const { value, confidence } = selected ?? original
    subject.description = { value, confidence, rawText: passes.map(pass => pass.rawText).filter(Boolean).join('\n') }
    if (selected && needed()) subject.review = subject.review.filter(field => field !== 'description')
    if (!selected && !needed()) subject.review.push('description')
  }
  function apply(lines: OcrLine[]) {
    if (!needed()) return
    const parts = retryCellBoxes(lines, bounds, height, slope, belongsToCell)
    if (!parts.length) return
    passes.push(readDescriptionPass(parts))
    update(retry.original)
  }
  const retry: DescriptionRetry = {
    ...bounds, field: 'description', needed, apply, passes, original: subject.description,
    closer() {
      if (needed() && passes.some(hasDescriptionEvidence)) {
        return { ...bounds, top: Math.max(bounds.top, center - height * 0.75), bottom: Math.min(bounds.bottom, center + height * 0.75), apply }
      }
    },
    conflictCrop() {
      if (!needed() || !descriptionReadingsConflict(passes)) return
      const largestSide = Math.max(bounds.right - bounds.left, bounds.bottom - bounds.top)
      // When upscaling already hits the size cap, change the crop instead of repeating the same pixels.
      if (largestSide >= rules.image.maxSide / 2 - 1) {
        return { ...bounds, top: Math.max(bounds.top, center - height * 1.15), bottom: Math.min(bounds.bottom, center + height * 1.15), apply }
      }
      return { ...bounds, apply }
    },
    merge(other, otherIsFirst) {
      if (otherIsFirst) {
        passes.unshift(...other.passes)
        retry.original = other.original
      } else {
        passes.push(...other.passes)
      }
      update(retry.original)
    },
  }
  return retry
}

function linkUnitFragments(
  rowBaselines: number[], sectionAnchors: (Box | undefined)[], subjectsByRow: Map<number, Subject>, fragments: number[], height: number,
) {
  const unitBaselines: (number | undefined)[] = rowBaselines.map((y, index) => sectionAnchors[index]?.y ?? y)
  const subjectBaselines = unitBaselines.map((y, index) => subjectsByRow.has(index) ? y : undefined)
  const links = new Map<number, number[]>()
  for (const fragment of fragments) {
    const section = sectionAnchors[fragment]
    if (!section) continue
    const target = nearestTableRow(section.y, subjectBaselines, height, subjectUnitRowTolerance)
    if (target === undefined || sectionAnchors[target]) continue
    const sources = links.get(target) ?? []
    sources.push(fragment)
    links.set(target, sources)
  }
  // A detached section cell can locate the Units row without changing the extracted section or meeting.
  for (const [target, sources] of links) {
    if (sources.length !== 1) continue
    const [fragment] = sources
    sectionAnchors[target] = sectionAnchors[fragment]
    unitBaselines[target] = unitBaselines[fragment]
    unitBaselines[fragment] = undefined
  }
  return unitBaselines
}

function readTable(rows: Box[][], header: TableHeader, height: number, slope: number, pass: number): TableRead {
  const subjects: Subject[] = []
  const unassignedMeetingReadings: UnassignedMeetingReading[] = []
  let lastPass = pass
  const nextPass = (observedPass?: number) => {
    const id = observedPass ?? lastPass + 1
    lastPass = Math.max(id, lastPass)
    return id
  }
  let unassigned = 0
  const columnAt = (x: number) => header.columns.findLastIndex(column => x >= column.x - height * rules.columnTolerance)
  const body = rows.slice(header.end + 1)
  const end = body.findIndex(footerRow)
  const baseline = header.columns[0].y
  const unitHeading = header.columns[unitsColumn]
  const nextHeading = header.columns[unitsColumn + 1]
  const unitOffset = baseline - unitHeading.y
  const scheduleHeading = header.columns[scheduleColumn]
  const scheduleOffset = scheduleHeading.y - baseline
  const unitBoxes: Box[] = []
  const aligned: Box[] = []
  const cells = (end < 0 ? body : body.slice(0, end)).flat()
  const sectionCounts = new Map<string, number>()
  for (const box of cells) {
    const value = sectionCode(box.value)
    if (columnAt(box.x) === unitsColumn + 1 && box.confidence >= rules.minOcrConfidence && rules.patterns.section.test(value)) {
      sectionCounts.set(value, (sectionCounts.get(value) ?? 0) + 1)
    }
  }
  const knownSections = new Set(sectionCounts.keys())
  const possiblyClippedSection = (value: string) => (sectionCounts.get(value) ?? 0) < 2 && [...sectionCounts].some(([other, count]) =>
    value && count >= 2 && other.length === value.length + 1 && other.endsWith(value))
  for (const box of cells) {
    const column = columnAt(box.x)
    const unitToken = isUnitToken(box.value)
    const nearUnits = unitToken && hasUnitDigitOrSeparator(box.value)
      && box.x >= unitHeading.x - height * 1.15 && box.x < nextHeading.x
      && box.right <= nextHeading.x + height * rules.columnTolerance
    if (column === unitsColumn || nearUnits) {
      const split = unitToken ? undefined : splitUnitsAndSection(box, nextHeading.x, height, knownSections)
      const unit = unitToken ? box : split?.units ?? (box.right > nextHeading.x + height * rules.columnTolerance
        ? { ...box, value: '', right: nextHeading.x } : undefined)
      if (unit) unitBoxes.push({ ...unit, y: unit.y + unitOffset })
      if (split) aligned.push({ ...split.section, y: split.section.y + baseline - nextHeading.y })
      continue
    }
    const offset = (header.columns[column]?.y ?? baseline) - baseline
    aligned.push({ ...box, y: box.y - offset })
  }
  const clusteredRows = clusterRows(aligned, height)
  const clusteredBaselines = clusteredRows.map(row => mean(row.map(box => box.y)))
  const artifactReadings: Field[] = []
  const tableRows = clusteredRows.filter((row, index) => {
    // A small, isolated punctuation mark supplies no subject, meeting, or unit evidence.
    const punctuation = row.length === 1 && row[0].confidence < rules.minOcrConfidence
      && row[0].right - row[0].x <= height && /^[\p{P}\p{S}\s]+$/u.test(row[0].value)
    if (!punctuation || unitBoxes.some(box => hasUnitDigitOrSeparator(box.value)
      && nearestTableRow(box.y, clusteredBaselines, height, subjectUnitRowTolerance) === index)) return true
    artifactReadings.push(join(row))
    return false
  })
  // The neighboring section cell shares the printed Units row even when the page curves.
  const sectionAnchors = tableRows.map(row => row.find(box => columnAt(box.x) === unitsColumn + 1
    && rules.patterns.section.test(sectionCode(box.value))))
  const rowBaselines = tableRows.map(row => mean(row.map(box => box.y)))
  const subjectsByRow = new Map<number, Subject>()
  const descriptionPasses = new Map<number, DescriptionPass>()
  const meetingsByRow = new Map<number, Meeting>()
  const scheduleBaselines = [...rowBaselines]
  const unitFragments: number[] = []
  let lastY = baseline
  for (const [index, row] of tableRows.entries()) {
    const y = rowBaselines[index]
    if (subjects.length && y - lastY > height * rules.maxTableGapRows) break
    const columns: Box[][] = rules.columns.map(() => [])
    for (const box of row) {
      const column = columnAt(box.x)
      if (column >= 0) columns[column].push(box)
    }
    const [code, description, , section] = columns.slice(0, scheduleColumn).map(join)
    const schedule = joinSchedule(columns[scheduleColumn])
    const classroom = joinClassroom(columns[scheduleColumn + 1])
    code.value = subjectCode(code.value)
    section.value = sectionCode(section.value)
    const sectionBoxes = columns[unitsColumn + 1]
    const sectionEvidence = sectionBoxes.filter(box => box.confidence >= rules.minOcrConfidence)
    if (sectionBoxes.length > 1 && sectionEvidence.length === 1 && rules.patterns.section.test(sectionCode(sectionEvidence[0].value))) {
      section.value = sectionCode(sectionEvidence[0].value)
      section.confidence = sectionEvidence[0].confidence
    }
    const meeting = readMeeting(schedule, classroom, pass)
    const followsMeeting = meetingsByRow.has(index - 1) || (unitFragments.at(-1) === index - 1
      && subjectsByRow.has(index - 2) && !sectionAnchors[index - 2])
    if (rules.patterns.subject.test(code.value)) {
      const review: Subject['review'] = []
      const descriptionPass = readDescriptionPass(columns[1])
      const subjectDescription = initialDescription(description, descriptionPass)
      if (code.confidence < rules.minOcrConfidence) review.push('code')
      if (descriptionNeedsReview(subjectDescription)) review.push('description')
      if (!rules.patterns.section.test(section.value) || section.confidence < rules.minOcrConfidence || possiblyClippedSection(section.value)) review.push('section')
      const subject = { code, description: subjectDescription, units: join([]), section, meetings: [meeting], review }
      subjects.push(subject)
      subjectsByRow.set(index, subject)
      descriptionPasses.set(index, descriptionPass)
    } else if (!code.value && !description.value && !section.value && (schedule.value || classroom.value) && subjects.length
      && y - lastY <= height * 2.25 && followsMeeting
      && !unitBoxes.some(box => rules.patterns.subjectUnits.test(normalizeSubjectUnits(box.value))
        && nearestTableRow(box.y, rowBaselines, height, subjectUnitRowTolerance) === index)) {
      subjects.at(-1)?.meetings.push(meeting)
    } else {
      if (!code.value && !description.value && sectionAnchors[index]) unitFragments.push(index)
      if (schedule.rawText || classroom.rawText) unassignedMeetingReadings.push({ pass, rowY: y, schedule, classroom })
      unassigned++
      continue
    }
    meetingsByRow.set(index, meeting)
    scheduleBaselines[index] = columns[scheduleColumn][0]?.y ?? columns[scheduleColumn + 1][0]?.y ?? y
    lastY = y
  }
  const unitBaselines = linkUnitFragments(rowBaselines, sectionAnchors, subjectsByRow, unitFragments, height)
  const unitsByRow = assignSubjectUnits(unitBaselines, unitBoxes, height)
  for (const [index, subject] of subjectsByRow) {
    const { units, needsReview } = readSubjectUnits(unitsByRow[index], height, sectionAnchors[index])
    subject.units = units
    if (needsReview) subject.review.push('units')
  }
  const linkedFragments = unitFragments.filter(index => unitBaselines[index] === undefined).length
  const table: TableRead = {
    found: true, reachedFooter: end >= 0, subjects, unassigned, unassignedUnitRows: unassigned - linkedFragments,
    artifactReadings, unassignedMeetingReadings,
  }
  const footerY = body[end]?.length ? Math.min(...body[end].map(box => box.y + slope * (box.x + box.right) / 2)) : Infinity
  function cellRegion(column: number, row: number, baselines: number[]) {
    const heading = header.columns[column]
    const left = heading.x - height * rules.columnTolerance
    const right = header.columns[column + 1].x
    const offset = heading.y - baseline
    const center = baselines[row] + offset + slope * (left + right) / 2
    const bounds = { left, right, top: center - height * 1.6, bottom: Math.min(center + height * 1.6, footerY) }
    return { bounds, center, belongsToCell: (box: Box) => nearestTableRow(box.y - offset, baselines, height, 0.9) === row }
  }

  function retryCell(field: FieldRetry['field'], column: number, row: number, baselines: number[], needed: FieldRetry['needed'], accept: (reading: Field, pass?: number) => void) {
    const { bounds, belongsToCell } = cellRegion(column, row, baselines)
    return createCellRetry(field, bounds, height, slope, needed, belongsToCell, accept)
  }

  const cellRetries = new Map<Subject, CellRetry[]>()
  table.cellRetries = cellRetries
  for (const [row, subject] of subjectsByRow) {
    const { bounds, center, belongsToCell } = cellRegion(1, row, rowBaselines)
    const retries = [
      createDescriptionRetry(subject, descriptionPasses.get(row)!, bounds, center, height, slope, belongsToCell),
      retryCell('section', unitsColumn + 1, row, rowBaselines, () => subject.review.includes('section'), reading => {
        const original = subject.section
        const value = sectionCode(reading.value)
        const valid = rules.patterns.section.test(value) && !possiblyClippedSection(value) && reading.confidence >= rules.minOcrConfidence
        const extendsClipped = possiblyClippedSection(original.value) && knownSections.has(value) && value.length === original.value.length + 1 && value.endsWith(original.value)
        const canReplace = valid && (!rules.patterns.section.test(original.value) || value === original.value || extendsClipped)
        subject.section = retainReading(original, reading, canReplace ? { ...reading, value } : original)
        if (canReplace) subject.review = subject.review.filter(field => field !== 'section')
      }),
    ]
    cellRetries.set(subject, retries)
  }
  for (const [row, meeting] of meetingsByRow) {
    const subject = subjects.find(item => item.meetings.includes(meeting))!
    cellRetries.get(subject)?.push(retryCell('schedule', scheduleColumn, row, scheduleBaselines,
      () => meeting.scheduleIssue === 'unreadable' && (!meeting.scheduleReadings.length || meeting.scheduleReadings.some(reading => /^\s*N/i.test(reading.rawText))),
      (reading, observedPass) => addMeetingReading(meeting.scheduleReadings, reading, nextPass(observedPass))))
  }
  if (meetingsByRow.size) {
    const left = scheduleHeading.x - height * rules.columnTolerance
    const right = header.columns[scheduleColumn + 1].x
    const centers = [...meetingsByRow.keys()].map(index => scheduleBaselines[index] + scheduleOffset + slope * (left + right) / 2)
    const top = Math.min(...centers) - height * 1.5
    const bottom = Math.min(Math.max(...centers) + height * 1.5, footerY)
    if (right > left && bottom > top) {
      const classroomOffset = header.columns[scheduleColumn + 1].y - baseline
      table.scheduleRetry = createScheduleRetry(meetingsByRow, scheduleBaselines, { left, right, top, bottom }, height, slope,
        scheduleOffset, classroomOffset, nextPass, unassignedMeetingReadings)
    }
  }
  if (!subjects.some(subject => subject.review.includes('units'))) return table

  const left = unitHeading.x - height * rules.columnTolerance
  const sectionPositions = [...subjectsByRow.keys()].flatMap(index => sectionAnchors[index]?.x ?? [])
  const right = (sectionPositions.length ? median(sectionPositions) : nextHeading.x) - height * 0.3
  if (right <= left) return table
  const columnCenter = (left + right) / 2
  const unitCenters = [...subjectsByRow.keys()].map(index => (unitBaselines[index] ?? rowBaselines[index]) - unitOffset + slope * columnCenter)
  const top = Math.min(...unitCenters) - height
  const bottom = Math.min(Math.max(...unitCenters) + height, footerY)
  if (bottom <= top) return table

  table.unitsRetry = {
    left, right, top, bottom,
    apply(lines) {
      const { boxes } = groupRows(lines, slope)
      const candidates = boxes.filter(box => {
        const center = (box.x + box.right) / 2
        const y = box.y + slope * center
        return box.x >= left && box.right <= right && y >= top && y <= bottom && isUnitToken(box.value)
      }).map(box => ({ ...box, y: box.y + unitOffset }))
      const readings = assignSubjectUnits(unitBaselines, candidates, height)
      for (const [index, subject] of subjectsByRow) {
        if (!subject.review.includes('units')) continue
        const { units, needsReview } = readSubjectUnits(readings[index], height, sectionAnchors[index])
        if (needsReview) continue
        if (rules.patterns.subjectUnits.test(subject.units.value) && subject.units.value !== units.value) continue
        subject.units = { ...units, rawText: [subject.units.rawText, units.rawText].filter(Boolean).join('\n') }
        subject.review = subject.review.filter(field => field !== 'units')
      }
    },
  }
  return table
}

type ParsedForm = {
  metadata: Metadata
  headers: boolean[]
  table: TableRead
  nameRetry?: NameRetry
}

function locateNameRetry(boxes: Box[], name: Field | undefined, height: number, slope: number): NameRetry | undefined {
  if (!name || !rules.patterns.studentName.test(name.value) || /\s/.test(name.value.split(',')[1].trim())) return
  const matches = boxes.filter(box => box.rawText === name.rawText)
  if (matches.length !== 1) return
  const box = matches[0]
  const left = box.x - height * 0.75
  const right = box.right + height * 3
  const center = box.y + slope * (left + right) / 2
  const bounds = { left, right, top: center - height * 1.25, bottom: center + height }
  return { ...bounds, read: lines => readRetryCell(lines, bounds, height, slope, candidate => Math.abs(candidate.y - box.y) <= height * 0.8) }
}

export function readStudentNumber(lines: OcrLine[], pageWidth: number, currentYear: number) {
  const { boxes, height } = groupRows(lines)
  const { metadata } = findLabels(boxes, height, pageWidth * rules.metadataSplit, currentYear)
  return readableField('studentNumber', metadata.studentNumber, currentYear) ? metadata.studentNumber : undefined
}

export function parseForm(lines: OcrLine[], imageWidth?: number, currentYear = new Date().getFullYear(),
  checkStudentNumber?: (number: Field | undefined) => void, pass = 1): ParsedForm {
  const { boxes, rows, height, slope } = groupRows(lines)
  const width = imageWidth ?? Math.max(1, ...boxes.map(box => box.right))
  const table = tableHeader(rows, height, width)
  const boundary = table?.start ?? rows.findIndex(row => footerRow(row)
    || columnStarts(headingBoxes(row)).filter(start => start >= 0).length >= 3
    || (row.some(box => box.x < width * 0.25 && rules.patterns.subject.test(subjectCode(box.value)))
      && row.some(box => rules.patterns.section.test(sectionCode(box.value)))))
  const metadataRows = boundary < 0 ? rows : rows.slice(0, boundary)
  const metadataBoxes = metadataRows.flat()
  const { metadata, firstLabelY } = findLabels(metadataBoxes, height, width * rules.metadataSplit, currentYear)
  checkStudentNumber?.(readableField('studentNumber', metadata.studentNumber, currentYear) ? metadata.studentNumber : undefined)
  const headerRows = metadataRows.filter(row => row.every(box => box.y < firstLabelY))
  const headers = rules.headers.map(anchor => headerRows.some(row => row.some((_, index) =>
    row.slice(index).some((_, length) => fuzzyMatch(join(row.slice(index, index + length + 1)).value, anchor)))))
  return {
    metadata,
    headers,
    nameRetry: locateNameRetry(metadataBoxes, metadata.studentName, height, slope),
    table: table ? readTable(rows, table, height, slope, pass) : {
      found: false, reachedFooter: false, subjects: [], unassigned: 0, unassignedUnitRows: 0, artifactReadings: [], unassignedMeetingReadings: [],
    },
  }
}

export function metadataFieldsNeedingRetry(metadata: Metadata, currentYear = new Date().getFullYear()) {
  const required: Label[] = ['studentNumber', 'studentName', 'term', 'totalUnits', 'program']
  return required.filter(key => !readableField(key, metadata[key], currentYear))
}

function readableField(key: Label, field: Field | undefined, currentYear: number) {
  return Boolean(field && field.confidence >= rules.minOcrConfidence && fieldMatches(key, field.value, currentYear))
}

// Client-side heuristic only. Enrollment and access require independent server-side evidence.
export function scoreForm({ metadata, headers, table }: ParsedForm, expectedNumber?: string, currentYear = new Date().getFullYear()): ScanResult {
  const extracted: Extracted = { ...metadata, subjects: table.subjects }
  const valid = (key: Label) => readableField(key, metadata[key], currentYear)
  const termParts = rules.patterns.term.exec(metadata.term?.value ?? '')
  if (termParts && metadata.term) {
    extracted.schoolYear = { ...metadata.term, value: termParts[1] }
    extracted.semester = { ...metadata.term, value: termParts[2] }
  }
  const program = valid('program')
  const term = valid('term')
  const studentNumber = valid('studentNumber')
  const studentName = valid('studentName')
  const courseNumber = valid('courseNumber')
  const totalUnits = valid('totalUnits')
  const numberMatch = !expectedNumber || expectedNumber === extracted.studentNumber?.value
  const formats = [studentNumber, studentName, courseNumber, term, totalUnits]
  const hasSubjects = extracted.subjects.length > 0
  const unitsValid = hasSubjects && extracted.subjects.every(subject => !subject.review.includes('units'))
  const cents = (value: string) => Math.round(Number(value) * 100)
  const canCompareUnits = totalUnits && unitsValid && !table.unassignedUnitRows
  const unitsMatch = canCompareUnits && extracted.subjects.reduce((sum, subject) => sum + cents(subject.units.value), 0) === cents(extracted.totalUnits?.value ?? '')
  const sectionMatch = hasSubjects && extracted.subjects.every(subject => !subject.review.includes('section'))
  const sections = extracted.subjects.map(subject => subject.section)
  if (!valid('blockSection')) {
    delete extracted.blockSection
    if (sectionMatch && !table.unassigned && sections.every(section => section.value === sections[0].value)) {
      extracted.blockSection = { ...sections[0], confidence: Math.min(...sections.map(section => section.confidence)) }
    }
  }
  const fields = [...labels.flatMap(key => extracted[key] ?? []), ...extracted.subjects.flatMap(subject =>
    [subject.code, subject.description, subject.units, subject.section, ...subject.meetings.flatMap(slot => [slot.schedule, slot.classroom])])].filter(field => field.value)
  const ocrConfidence = mean(fields.map(field => field.confidence))
  const criticalConfidence = Math.min(extracted.studentNumber?.confidence ?? 0, extracted.program?.confidence ?? 0)
  const confident = Math.min(ocrConfidence, criticalConfidence) >= rules.minOcrConfidence
  const completeRows = hasSubjects && !table.unassigned && extracted.subjects.every(subject =>
    !subject.review.includes('code') && !subject.review.includes('description') && !subject.review.includes('section') && subject.meetings.every(meeting => !meeting.review.length))
  const weights = rules.weights
  const confidence = (weights.headers * mean(headers.map(Number)) + weights.labels * labels.filter(key => extracted[key]).length / labels.length +
    weights.table * Number(table.found) + weights.program * Number(program) + weights.formats * mean(formats.map(Number)) +
    weights.units * Number(unitsMatch) + weights.section * Number(sectionMatch) + weights.subjects * Number(hasSubjects)) /
    Object.values(weights).reduce((sum, value) => sum + value, 0)
  const checks = [
    { id: 'university', passed: headers[0], reason: headers[0] ? 'RTU header found.' : 'This does not look like an RTU registration form. Include the university header.' },
    { id: 'form', passed: headers[1], reason: headers[1] ? 'Registration form title found.' : 'Include the Registration/Assessment Form title.' },
    { id: 'labels', passed: labels.every(key => extracted[key]), reason: 'Check missing registration fields.' },
    { id: 'program', passed: program, reason: program ? 'BSINFOTECH program code found.' : 'This form does not show the BSINFOTECH program code.' },
    { id: 'identity', passed: studentNumber && numberMatch, reason: !studentNumber ? 'The student number could not be read clearly. Retake the photo.' : numberMatch ? expectedNumber ? 'Matches your RTU email.' : 'Student number format is valid.' : 'The form’s student number does not match your RTU email.' },
    { id: 'name', passed: studentName, reason: 'Check the student name and its comma against the form.' },
    { id: 'course-number', passed: courseNumber, reason: 'Check the course number against the form.' },
    { id: 'term', passed: term, reason: 'The school year and semester need review.' },
    { id: 'printed-units', passed: totalUnits, reason: 'The printed total units are missing or unreadable.' },
    { id: 'subjects', passed: completeRows, reason: table.unassigned ? 'Some table rows could not be assigned to a subject. Compare the table with the photo.' : 'Check the subject table and its meeting slots against the form.' },
    ...(hasSubjects ? [{ id: 'subject-units', passed: unitsValid, reason: 'Check the unreadable units in the subject table.' }] : []),
    ...(canCompareUnits ? [{ id: 'units', passed: unitsMatch, reason: unitsMatch ? 'Subject units add up to the printed total.' : 'The subject units do not add up to the printed total. Compare both with the form.' }] : []),
    { id: 'section', passed: sectionMatch, reason: 'Check the subject section codes against the form.' },
    { id: 'ocr', passed: confident, reason: 'Some text is uncertain. Check it against the form or retake the photo.' },
  ].map(check => check.passed && ['labels', 'name', 'course-number', 'term', 'printed-units', 'subjects', 'subject-units', 'section', 'ocr'].includes(check.id)
    ? { ...check, reason: 'Check passed.' } : check)
  const failureReasons = checks.filter(check => !check.passed).map(check => check.reason)
  if (confidence < rules.minScore) failureReasons.push('The overall form match is too low. Review the fields or retake the photo.')
  const isValid = headers[0] && program && studentNumber && numberMatch && studentName && term && totalUnits
    && confident && completeRows && unitsMatch && confidence >= rules.minScore
  return { isValid, confidence, checks, extracted, failureReasons, unassignedRows: table.unassigned,
    unassignedMeetingReadings: table.unassignedMeetingReadings, tableArtifactReadings: table.artifactReadings }
}

export function validateForm(lines: OcrLine[], expectedNumber?: string, currentYear = new Date().getFullYear()): ScanResult {
  return scoreForm(parseForm(lines, undefined, currentYear), expectedNumber, currentYear)
}
