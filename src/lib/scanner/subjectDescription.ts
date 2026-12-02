import type { Field } from './registrationForm.ts'
import { rules } from './registrationFormRules.ts'

type DescriptionBox = Field & { x: number; right: number; height: number }
type Candidate = Omit<Field, 'rawText'> & { requiresFullReading?: true }
export type DescriptionPass = { rawText: string; candidates: Candidate[] }

const normalized = (value: string) => value.normalize('NFC').toLowerCase().replace(/\s+/g, ' ')
const compact = (value: string) => normalized(value).replace(/ /g, '')

export function descriptionNeedsReview(field: Candidate) {
  return !field.value || field.confidence < rules.minOcrConfidence || /\p{Script=Han}|\p{L}\.\p{L}/u.test(field.value)
}

const usable = (field: Candidate) => !descriptionNeedsReview(field) && /\p{L}{3}/u.test(field.value)

function overlaps(a: DescriptionBox, b: DescriptionBox) {
  const shared = Math.min(a.right, b.right) - Math.max(a.x, b.x)
  return shared > 0 && shared >= Math.min(a.right - a.x, b.right - b.x) / 2
}

function detached(left: DescriptionBox, right: DescriptionBox) {
  return right.x - left.right >= Math.min(left.height, right.height) / 4
}

export function readDescriptionPass(boxes: DescriptionBox[]): DescriptionPass {
  const strongest = [...boxes].sort((a, b) => b.confidence - a.confidence)
  const distinct: DescriptionBox[] = []
  for (const box of strongest) {
    if (!distinct.some(previous => overlaps(box, previous) && normalized(box.value) === normalized(previous.value))) distinct.push(box)
  }
  const fullReadings = new Map<string, Candidate>()
  const withoutFragments = new Map<string, Candidate>()
  function addReading(parts: DescriptionBox[], candidates: Map<string, Candidate>, requiresFullReading?: true) {
    const value = parts.map((part, index) => (index && part.x > parts[index - 1].right ? ' ' : '') + part.value).join('')
    const confidence = Math.min(...parts.map(part => part.confidence))
    if (confidence > (candidates.get(value)?.confidence ?? -1)) {
      candidates.set(value, requiresFullReading ? { value, confidence, requiresFullReading } : { value, confidence })
    }
  }
  for (const anchor of distinct) {
    const parts = [anchor]
    for (const box of distinct) {
      if (box !== anchor && !parts.some(part => overlaps(part, box))) parts.push(box)
    }
    parts.sort((a, b) => a.x - b.x)
    addReading(parts, fullReadings)
    const first = parts.findIndex(part => part.confidence >= rules.minOcrConfidence)
    const last = parts.findLastIndex(part => part.confidence >= rules.minOcrConfidence)
    // Keep the whole line. A second pass must independently read the shorter alternative.
    if (first >= 0 && (first > 0 || last < parts.length - 1)
      && (first === 0 || detached(parts[first - 1], parts[first]))
      && (last === parts.length - 1 || detached(parts[last], parts[last + 1]))) {
      addReading(parts.slice(first, last + 1), withoutFragments, true)
    }
    if (parts.length === distinct.length) break
  }
  return { rawText: boxes.map(box => box.rawText).join(' '), candidates: [...fullReadings.values(), ...withoutFragments.values()] }
}

export function initialDescription(original: Field, pass: DescriptionPass): Field {
  const full = pass.candidates.filter(candidate => !candidate.requiresFullReading)
  if (full.length > 1) {
    const credible = full.filter(candidate => !descriptionNeedsReview(candidate))
    return { ...(credible.length === 1 ? credible[0] : { value: '', confidence: 0 }), rawText: original.rawText }
  }
  const candidate = full[0]
  if (!candidate) return original
  return pass.candidates.length > full.length || candidate.value !== original.value ? { ...candidate, rawText: original.rawText } : original
}

function wordBoundaries(value: string) {
  let length = 0
  return value.trim().split(/\s+/).slice(0, -1).map(word => length += compact(word).length)
}

function selectSpacing(fields: Candidate[]) {
  const observed = new Set(fields.flatMap(field => wordBoundaries(field.value)))
  return fields.filter(field => wordBoundaries(field.value).length === observed.size)
    .sort((a, b) => b.confidence - a.confidence)[0]
}

function sharedPrefix(a: string, b: string) {
  let length = 0
  while (length < a.length && a[length] === b[length]) length++
  return length
}

function supportsWord(word: { start: number; end: number }, full: string, reading: Candidate) {
  const other = compact(reading.value)
  if (full !== other && (other.startsWith(full) || other.endsWith(full))) return false
  const boundaries = wordBoundaries(reading.value)
  const prefix = sharedPrefix(full, other)
  if (word.end < prefix || (word.end === prefix && (prefix === other.length || boundaries.includes(prefix)))) return true

  let suffix = 0
  while (suffix < full.length && suffix < other.length && full[full.length - 1 - suffix] === other[other.length - 1 - suffix]) suffix++
  const otherStart = word.start - full.length + other.length
  return word.start > full.length - suffix || (word.start === full.length - suffix && (otherStart === 0 || boundaries.includes(otherStart)))
}

export function hasDescriptionEvidence(pass: DescriptionPass) {
  return pass.candidates.some(usable)
}

export function descriptionReadingsConflict(passes: DescriptionPass[]) {
  const readings = passes.map(pass => pass.candidates.filter(field => usable(field) && !field.requiresFullReading))
    .filter(fields => fields.length)
  if (readings.length < 2) return false
  const fields = readings.flat()
  return new Set(fields.map(field => compact(field.value))).size > 1 || !selectSpacing(fields)
}

export function corroborateDescription(passes: DescriptionPass[]): Candidate | undefined {
  const readings = passes.map(pass => pass.candidates.filter(usable))
  const groups = new Map<string, { field: Candidate; pass: number }[]>()
  for (const [pass, fields] of readings.entries()) for (const field of fields) {
    const key = compact(field.value)
    const matches = groups.get(key) ?? []
    matches.push({ field, pass })
    groups.set(key, matches)
  }
  const agreeing = [...groups.values()].filter(matches => new Set(matches.map(match => match.pass)).size >= 2
    && matches.some(match => !match.field.requiresFullReading))
  if (agreeing.length) return agreeing.length === 1 ? selectSpacing(agreeing[0].map(match => match.field)) : undefined
  const complete = readings.map(fields => fields.filter(field => !field.requiresFullReading))
  if (complete.filter(fields => fields.length).length < 3) return

  // A complete reading can be corroborated by the intact ends of other passes.
  // Keep whole words from the complete reading and leave ambiguous interiors for review.
  const supported = [...groups.entries()].flatMap(([full, group]) => {
    const matches = group.filter(match => !match.field.requiresFullReading)
    const field = selectSpacing(matches.map(match => match.field))
    if (!field) return []
    const edges = [0, ...wordBoundaries(field.value), full.length]
    const others = complete.flatMap((fields, pass) => pass === matches[0].pass ? [] : fields)
    return edges.slice(1).every((end, index) => others.some(other => supportsWord({ start: edges[index], end }, full, other))) ? [field] : []
  })
  return supported.length === 1 ? supported[0] : undefined
}
