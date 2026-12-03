const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')


function load(file, overrides = {}) {
  const resolvedFile = path.resolve(file)
  const code = ts.transpileModule(fs.readFileSync(resolvedFile, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2023,
    },
  }).outputText

  const exported = {}
  vm.runInNewContext(code, {
    exports: exported,
    require: name => {
      if (Object.prototype.hasOwnProperty.call(overrides, name)) {
        return overrides[name]
      }

      const resolved = path.resolve(
        path.dirname(resolvedFile),
        name.replace(/\.js$/, '.ts')
      )

      return load(resolved)
    },
  })

  return exported
}


const { validateForm, parseForm, scoreForm, fuzzyMatch, editDistance, corroborateStudentName, formatStudentName, splitRegistrationName, parseMeetingSchedule, reviewMeetingSchedule,
  meetingScheduleCandidates, reconcileClassroomReadings, requireScheduleAgreement } = load('src/lib/scanner/registrationForm.ts')
const { rules } = load('src/lib/scanner/registrationFormRules.ts')
const { reviewDraftFromScan } = load('src/lib/scanner/reviewPhoto.ts', { './scanPhoto.ts': {} })
const { addReviewScan, emptyReviewDraft, matchingReviewDraft, savedMeetingPairs, serializeReviewAcademic } = load('src/lib/registrationMeetings.ts')
const { validateAcademic } = load('src/lib/registration.ts')

function fixture() {
  const lines = []
  function row(y, boxes) {
    for (const [x, text] of boxes) {
      const width = Math.max(10, text.length * 7)
      // Introduce a slight image tilt, with the same slope on both edges.
      const left = y + x * 0.023
      const right = y + (x + width) * 0.023
      lines.push({ text, score: 0.96, poly: [[x, left], [x + width, right], [x + width, right + 14], [x, left + 14]] })
    }
  }
  row(20, [[255, 'RIZAL TECHNOLOGICAL UNIVERSlTY']])
  row(47, [[270, 'REGISTRATION/ASSESSMENT FORM']])
  row(95, [[65, 'Student Number'], [250, '2026-000011'], [750, 'School Year-Semester'], [920, '2026-1S']])
  row(120, [[65, 'Student Name'], [250, 'SAMPLE , ROBIN LEE'], [750, 'Total No. of Units'], [920, '6.00']])
  row(145, [[65, 'Gender'], [250, 'Female']])
  row(170, [[65, 'Course Number: ICS-01']])
  row(195, [[65, 'Course Code:'], [150, 'Description'], [225, '1'], [250, 'BSINFOTECH:Bachelor of Science in Information Technology']])
  row(240, [[65, 'Subject Code'], [180, 'Subject Description'], [500, 'Unit(s)'], [555, 'Section Code'], [720, 'Schedule'], [900, 'Classroom']])
  row(265, [[65, 'ITP310L'], [180, 'Synthetic Networking Laboratory'], [512, '3.00'], [561, 'ICS-01-501A'], [726, 'M 07:30a - 09:00a'], [905, 'E206']])
  row(291, [[726, 'H 07:30a - 09:00a'], [905, 'PCOMP LAB-L']])
  row(317, [[65, 'GE-ELEC14'], [180, 'Synthetic elective'], [511, '3.OO'], [561, 'ICS-O1-5O1A'], [726, 'N/A N/A - N/A'], [905, 'N/A']])
  row(345, [[65, 'Miscellaneous Fee'], [350, 'Assessment Details']])
  row(365, [[65, 'GE08'], [180, 'Fake financial detail'], [511, '3.00'], [561, 'ICS-01-501A']])
  return lines
}

function referenceFixture(year = 2026) {
  const box = (x, y, text) => {
    const right = x + text.length * 9
    return { text, score: 0.95, poly: [[x, y], [right, y], [right, y + 18], [x, y + 18]] }
  }
  const rows = [
    [125, [[550, 'RIZAL TECHNOLOGICAL UNIVERSITY']]],
    [160, [[660, 'REGISTRATION/ASSESSMENT FORM']]],
    [260, [[140, 'Student'], [225, 'Number'], [460, '2026-000011'], [1150, 'School Year Semester'], [1460, String(year)], [1506, '-'], [1525, '1S']]],
    [295, [[140, 'Student Name'], [460, 'SAMPLE, ROBIN LEE'], [1150, 'Total No. of Units'], [1460, '24.00']]],
    [325, [[140, 'Gender'], [460, 'Female']]],
    [355, [[140, 'Course Number'], [460, 'ICS-01']]],
    [390, [[140, 'Course Code: Description'], [460, 'BSINFOTECH:Bachelor of Science in Information Technology']]],
    [470, rules.columns.map((label, i) => [[140, 300, 800, 885, 1105, 1400][i], label])],
    [558, [[1110, 'H 07:30a - 09:00a'], [1405, 'N/A']]],
    [1050, [[150, 'Miscellaneous Fee'], [600, 'Assessment Details']]],
    [1080, [[150, 'TEST120'], [310, 'Excluded fee item'], [817, '3.00'], [900, 'ICS-01-501A']]],
  ]
  const subjects = [
    ['GE-ELEC14', 3, 'M 07:30a - 09:00a', 'E403 ·'],
    ['ITP310L', 1, 'S 09:30a - 12:30p', 'E206'],
    ['ITP310', 2, 'S 07:30a - 09:30a', 'N/A'],
    ['ITP311L', 1, 'T 09:00a - 12:00p', 'E208'],
    ['ITP312', 2, 'M 03:30p - 05:30p', 'E407'],
    ['GE08', 3, 'W 01:30p - 04:30p', 'E403'],
    ['ITP313', 3, 'S 12:30p - 03:30p', 'E405'],
    ['ITP311', 2, 'H 10:00a - 12:00p', 'N/A'],
    ['ITP312L', 1, 'U 10:00a - 01:00p', 'PCOMP LAB-L'],
    ['ITP314', 3, 'N/A N/A - N/A', 'N/A'],
    ['ITP315', 3, 'M 12:30p - 03:30p', 'E405'],
  ]
  for (const [index, [code, units, schedule, room]] of subjects.entries()) {
    const y = index === 0 ? 525 : 560 + index * 32
    rows.push([y, [[150, code], [310, 'Synthetic subject ' + (index + 1)], [817, units.toFixed(2)], [900, 'ICS-01-501A'], [1110, schedule], [1405, room]]])
  }
  return rows.flatMap(([y, fields]) => fields.map(([x, value]) =>
    box(x, value === '2026-000011' || value === '24.00' ? y + 13 : y, value)))
}

function pngReferenceFixture(year = 2026) {
  // Reproduce the PNG's distinct header position and row order with fictitious metadata.
  const sourceOrder = ['GE-ELEC14', 'ITP310L', 'ITP310', 'ITP311L', 'ITP312', 'GE08', 'ITP313', 'ITP311', 'ITP312L', 'ITP314', 'ITP315']
  const printedOrder = ['ITP310L', 'ITP310', 'ITP311', 'ITP312L', 'ITP311L', 'ITP315', 'GE-ELEC14', 'ITP314', 'ITP312', 'GE08', 'ITP313']
  const oldRows = sourceOrder.map((_, index) => index === 0 ? 525 : 560 + index * 32)
  return referenceFixture(year).map(line => {
    const y = line.poly[0][1]
    const index = printedOrder.indexOf(sourceOrder[oldRows.indexOf(y)])
    const target = index >= 0 ? 292 + 18 * (index + (index > 6 ? 1 : 0)) : y === 558 ? 418 : y >= 1050 ? 578 + (y - 1050) * 0.5 : y * 0.54
    return { ...line, poly: line.poly.map(([x, pointY]) => [x * 0.55 - 42, target + (pointY - y) * 0.55]) }
  })
}

const checkPassed = (result, id) => result.checks.find(check => check.id === id)?.passed

function firstSubjectUnits(lines, edit) {
  return lines.flatMap(line => {
    const [x, y] = line.poly[0]
    return x === 817 && [525, 592, 624, 656].includes(y) ? edit(line, y) : [line]
  })
}

function shiftReading(line, xOffset, yOffset) {
  return { ...line, poly: line.poly.map(([x, y]) => [x + xOffset, y + yOffset]) }
}

test('subject units accept 1.00 through 5.00 and compare against a larger printed total', () => {
  const lines = referenceFixture().map(line => {
    const [x, y] = line.poly[0]
    if (x === 817 && y === 656) return { ...line, text: '4.00' }
    if (x === 817 && y === 688) return { ...line, text: '5.00' }
    return line.text === '24.00' ? { ...line, text: '30.00' } : line
  })
  const result = validateForm(lines, undefined, 2026)
  assert.deepEqual(Array.from(result.extracted.subjects.slice(0, 5), row => [row.code.value, row.units.value]), [
    ['GE-ELEC14', '3.00'], ['ITP310L', '1.00'], ['ITP310', '2.00'], ['ITP311L', '4.00'], ['ITP312', '5.00'],
  ])
  assert.equal(checkPassed(result, 'subject-units'), true)
  assert.equal(checkPassed(result, 'units'), true)
})

test('subject units outside the printed format require review', () => {
  for (const text of ['0.00', '6.00', '3', '3.0', '3.50', '03.00']) {
    const lines = firstSubjectUnits(referenceFixture(), (line, y) => [y === 525 ? { ...line, text } : line])
    const result = validateForm(lines, undefined, 2026)
    assert.ok(result.extracted.subjects[0].review.includes('units'), text)
    assert.equal(checkPassed(result, 'units'), undefined, text)
  }
})

test('keeps a visible decimal when it is split into OCR boxes or separated by spaces', () => {
  const lines = firstSubjectUnits(referenceFixture(), (line, y) => {
    if (y === 525) {
      return [[817, 8, '3'], [827, 4, '.'], [834, 8, 'O'], [844, 8, 'O']].map(([x, width, text]) => ({
        ...line, text, poly: [[x, y], [x + width, y], [x + width, y + 18], [x, y + 18]],
      }))
    }
    if (y === 592) return [{ ...line, text: '１．００' }]
    if (y === 624) return [{ ...line, text: '2 . 00' }]
    return [line]
  })
  const result = validateForm(lines, undefined, 2026)
  assert.deepEqual(Array.from(result.extracted.subjects.slice(0, 3), row => row.units.value), ['3.00', '1.00', '2.00'])
  assert.equal(checkPassed(result, 'units'), true)
})

test('keeps the decimal and original confidence when OCR reads a comma or trailing period', () => {
  const lines = firstSubjectUnits(referenceFixture(), (line, y) => {
    if (y === 525) return [{ ...line, text: '3,00', score: 0.89 }]
    if (y === 592) return [{ ...line, text: '1,000', score: 0.97 }]
    if (y === 624) return [{ ...line, text: '2.00.', score: 0.86 }]
    return [line]
  })
  const result = validateForm(lines, undefined, 2026)
  assert.deepEqual(Array.from(result.extracted.subjects.slice(0, 3), row =>
    [row.units.value, row.units.confidence, row.review.includes('units')]), [
    ['3.00', 0.89, false], ['1,000', 0.97, true], ['2.00', 0.86, false],
  ])
  assert.equal(checkPassed(result, 'units'), undefined)
})

test('assigns horizontally and vertically shifted unit boxes to their subject rows', () => {
  const lines = firstSubjectUnits(referenceFixture(), (line, y) => {
    if (y === 525) return [shiftReading(line, -35, 13)]
    if (y === 592) return [shiftReading(line, 22, 12)]
    if (y === 624) return [shiftReading(line, 0, -12)]
    return [line]
  })
  const result = validateForm(lines, undefined, 2026)
  assert.deepEqual(Array.from(result.extracted.subjects.slice(0, 3), row => [row.code.value, row.units.value]), [
    ['GE-ELEC14', '3.00'], ['ITP310L', '1.00'], ['ITP310', '2.00'],
  ])
  assert.equal(checkPassed(result, 'units'), true)
  assert.equal(result.extracted.subjects[0].meetings.length, 2)
})

test('uses the neighboring cell baseline at a curved subject row with a nearby continuation', () => {
  const lines = referenceFixture().map(line => {
    const [x, y] = line.poly[0]
    if (y === 525 && x === 817) return shiftReading(line, 0, 18)
    if (y === 525 && x === 900) return shiftReading(line, 0, 8)
    return line
  })
  const result = validateForm(lines, undefined, 2026)
  const subject = result.extracted.subjects.find(row => row.code.value === 'GE-ELEC14')
  assert.equal(subject.units.value, '3.00')
  assert.equal(subject.units.confidence, 0.95)
  assert.equal(subject.meetings.length, 2)
  assert.equal(checkPassed(result, 'units'), true)
})

test('assigns Units from a detached right-side fragment while leaving its other fields for review', () => {
  const lines = referenceFixture().map(line => {
    const [x, y] = line.poly[0]
    return y === 525 && x >= 817 ? shiftReading(line, 0, 17) : line
  })
  const result = validateForm(lines, undefined, 2026)
  const subject = result.extracted.subjects[0]
  assert.equal(subject.code.value, 'GE-ELEC14')
  assert.equal(subject.units.value, '3.00')
  assert.equal(subject.units.confidence, 0.95)
  assert.equal(subject.review.includes('units'), false)
  assert.equal(subject.section.value, '')
  assert.equal(subject.meetings[0].schedule.value, '')
  assert.equal(checkPassed(result, 'subjects'), false)
  assert.equal(checkPassed(result, 'subject-units'), true)
  assert.equal(checkPassed(result, 'units'), true)
})

test('keeps a missing Units reading blank when a detached fragment could belong to either subject', () => {
  const lines = referenceFixture().map(line => {
    const [x, y] = line.poly[0]
    return y === 592 && x >= 817 ? shiftReading(line, 0, 16) : line
  })
  const result = validateForm(lines, undefined, 2026)
  assert.equal(result.extracted.subjects[1].units.value, '')
  assert.equal(result.extracted.subjects[1].review.includes('units'), true)
  assert.equal(result.extracted.subjects[2].units.value, '2.00')
  assert.equal(checkPassed(result, 'units'), undefined)
})

test('excludes stray digits that overlap the adjacent section cell from a subject Units reading', () => {
  const lines = referenceFixture().flatMap(line => {
    const [x, y] = line.poly[0]
    if (y !== 525) return [line]
    if (x === 900) return [shiftReading(line, -23, 0)]
    if (x === 817) return [
      line,
      { ...line, text: '8', poly: [[881, y], [890, y], [890, y + 18], [881, y + 18]] },
    ]
    return [line]
  })
  const result = validateForm(lines, undefined, 2026)
  assert.equal(result.extracted.subjects[0].units.value, '3.00')
  assert.equal(result.extracted.subjects[0].section.value, 'ICS-01-501A')
  assert.equal(checkPassed(result, 'units'), true)
})

test('uses a merged Units box only when its suffix is a recognizable neighboring section', () => {
  const lines = referenceFixture().flatMap(line => {
    const [x, y] = line.poly[0]
    if (x === 900 && [525, 624, 656].includes(y)) return []
    if (x !== 817 || ![525, 624, 656].includes(y)) return [line]
    const text = y === 525 ? '3.008ICS-01-501A.' : y === 624 ? '2.001CS-01-501A.' : '1.001UX-01-501A.'
    return [{ ...line, text, score: 0.95, poly: [[x, y], [1040, y], [1040, y + 18], [x, y + 18]] }]
  })
  const result = validateForm(lines, undefined, 2026)
  assert.equal(result.extracted.subjects[0].units.value, '')
  assert.equal(result.extracted.subjects[0].review.includes('units'), true)
  assert.equal(result.extracted.subjects[2].units.value, '2.00')
  assert.equal(result.extracted.subjects[2].units.confidence, 0.95)
  assert.equal(result.extracted.subjects[2].section.value, 'ICS-01-501A')
  assert.equal(result.extracted.subjects[2].units.rawText, '2.001CS-01-501A.')
  assert.equal(result.extracted.subjects[2].section.rawText, '2.001CS-01-501A.')
  assert.equal(result.extracted.subjects[3].units.value, '')
  assert.equal(result.extracted.subjects[3].review.includes('units'), true)
})

test('associates vertically shifted units when the Units heading is missing', () => {
  const lines = referenceFixture().filter(line => line.text !== 'Unit(s)').map(line => {
    const [x, y] = line.poly[0]
    return x === 817 && y < 1000 ? shiftReading(line, 0, 13) : line
  })
  const result = validateForm(lines, undefined, 2026)
  assert.equal(result.extracted.subjects.length, 11)
  assert.deepEqual(Array.from(result.extracted.subjects.slice(0, 3), row => row.units.value), ['3.00', '1.00', '2.00'])
  assert.equal(checkPassed(result, 'units'), true)
})

test('keeps missing and ambiguous subject units for review without borrowing elsewhere', () => {
  const lines = firstSubjectUnits(referenceFixture(), (line, y) => {
    if (y === 525) return [
      { ...line, text: '2026-000011' },
      shiftReading(line, 0, 33), // A numeric reading on the meeting continuation.
      shiftReading(line, 305, 0), // A numeric reading outside the Units column.
    ]
    if (y === 592) return [shiftReading(line, 0, 16)] // Between two subject rows.
    return y === 624 ? [] : [line]
  })
  const result = validateForm(lines, undefined, 2026)
  assert.deepEqual(Array.from(result.extracted.subjects.slice(0, 4), row => row.units.value), ['', '', '', '1.00'])
  assert.ok(result.extracted.subjects.slice(0, 3).every(row => row.review.includes('units')))
  assert.equal(checkPassed(result, 'subject-units'), false)
  assert.equal(checkPassed(result, 'units'), undefined)
})

test('flags dropped decimal points and low-confidence figures without reconstructing them', () => {
  const lines = firstSubjectUnits(referenceFixture(), (line, y) => {
    if (y === 525) return [{ ...line, text: '300' }]
    if (y === 592) return [{ ...line, text: '1 00' }]
    if (y === 624) return [{ ...line, score: 0.55 }]
    return [[817, 8, '1'], [851, 4, '.'], [858, 16, '00']].map(([x, width, text]) => ({
      ...line, text, poly: [[x, y], [x + width, y], [x + width, y + 18], [x, y + 18]],
    }))
  })
  const result = validateForm(lines, undefined, 2026)
  assert.deepEqual(Array.from(result.extracted.subjects.slice(0, 4), row => row.units.value), ['300', '1 00', '2.00', '1 . 00'])
  assert.ok(result.extracted.subjects.slice(0, 4).every(row => row.review.includes('units')))
  assert.equal(checkPassed(result, 'subject-units'), false)
  assert.equal(checkPassed(result, 'units'), undefined)
  assert.equal(result.isValid, false)
})

test('synthetic tilted BSINFOTECH form passes, sums units, and stops at financial area', () => {
  const result = validateForm(fixture(), '2026-000011', 2026)
  assert.equal(result.isValid, true, JSON.stringify(result.checks))
  assert.equal(result.confidence, 1)
  assert.equal(result.extracted.term.value, '2026-1S')
  assert.equal(result.extracted.studentName.confidence > 0.9, true)
  assert.equal(result.checks.find(check => check.id === 'units').passed, true)
  assert.equal(result.extracted.subjects.length, 2)
  assert.equal(JSON.stringify(result).includes('financial detail'), false)
})

test('continuation rows attach meeting slots and N/A independently marks a pending schedule and unassigned room', () => {
  const { subjects } = validateForm(fixture(), undefined, 2026).extracted
  assert.equal(subjects[0].meetings.length, 2)
  assert.equal(subjects[0].meetings[1].day, 'Thursday')
  assert.equal(subjects[1].meetings[0].scheduleStatus, 'pending')
  assert.equal(subjects[1].meetings[0].classroomStatus, 'unassigned')
  assert.equal(subjects[1].units.value, '3.00')
})

test('small punctuation artifacts do not count as subject rows or break a continuation', () => {
  const lines = fixture()
  const anchor = lines.find(line => line.text === 'Synthetic Networking Laboratory')
  const artifact = offset => {
    const [x, start] = anchor.poly[0]
    const y = start + offset
    return { text: ':!', score: 0.31, poly: [[x, y], [x + 9, y], [x + 9, y + 8], [x, y + 8]] }
  }
  const result = validateForm([...lines, artifact(13), artifact(66)], undefined, 2026)
  assert.equal(result.unassignedRows, 0)
  assert.equal(checkPassed(result, 'subjects'), true)
  assert.equal(checkPassed(result, 'units'), true)
  assert.equal(result.extracted.subjects[0].meetings.length, 2)
  assert.deepEqual(Array.from(result.tableArtifactReadings, reading => reading.rawText), [':!', ':!'])
})

test('a real row without a readable subject code still requires association', () => {
  const lines = pngReferenceFixture().filter(line => line.text !== 'GE08')
  const result = validateForm(lines, undefined, 2026)
  assert.equal(result.unassignedRows, 1)
  assert.equal(result.extracted.subjects.length, 10)
  assert.equal(checkPassed(result, 'subjects'), false)
  assert.equal(result.tableArtifactReadings.length, 0)
})

test('RTU schedule codes H and U parse as Thursday and Sunday', () => {
  const lines = fixture().map(line => line.text.startsWith('M 07:30a')
    ? { ...line, text: 'U 07:30a - 09:00a' } : line)
  const { subjects } = validateForm(lines, undefined, 2026).extracted
  assert.equal(subjects[0].meetings[0].day, 'Sunday')
  assert.equal(subjects[0].meetings[1].day, 'Thursday')
})

test('scanned schedules use RTU spacing and require a colon in both times', () => {
  const scan = text => {
    const lines = referenceFixture().map(line => line.text === 'M 12:30p - 03:30p' ? { ...line, text } : line)
    return validateForm(lines, undefined, 2026).extracted.subjects.at(-1).meetings[0]
  }
  const meeting = scan('m12 : 30 P–03:30PM')
  assert.equal(meeting.schedule.value, 'M 12:30p - 3:30p')
  assert.equal(meeting.day, 'Monday')
  for (const text of ['M 1230p - 3:30p', 'M 12:30p - 330p']) {
    assert.ok(scan(text).review.includes('schedule'), text)
  }
})

test('display names retain form order, initials, accents, and existing mixed case', () => {
  assert.equal(formatStudentName(' CRUZ ,  ALEX A. '), 'Cruz, Alex A.')
  assert.equal(formatStudentName('D’ÁNGELO-SANTOS, ANA B. III'), 'D’Ángelo-Santos, Ana B. III')
  assert.equal(formatStudentName('McDonald, Alex A.'), 'McDonald, Alex A.')
  assert.equal(formatStudentName('Cruz, Maria Vi'), 'Cruz, Maria Vi')
  assert.equal(formatStudentName('cruz, alex a.'), 'Cruz, Alex A.')
  assert.equal(formatStudentName('CRUZ ALEX A.'), 'Cruz Alex A.')
})

test('registration name suggestions separate the given and middle names on both RTU samples', () => {
  for (const [rawText, lastName, firstName, middleName] of [
    ['CUNANAN, JADE ALLOSADA', 'Cunanan', 'Jade', 'Allosada'],
    ['ROSELL, QUEENIE ARENA', 'Rosell', 'Queenie', 'Arena'],
  ]) {
    const field = Object.freeze({ value: rawText, rawText, confidence: 0.96 })
    assert.deepEqual({ ...splitRegistrationName(field) }, { lastName, firstName, middleName, suffix: '', needsReview: true })
    assert.equal(field.rawText, rawText)
  }
})

test('registration name suggestions preserve optional middle names, initials, and suffixes', () => {
  for (const [value, lastName, firstName, middleName, suffix, needsReview] of [
    ['DELA CRUZ, ANNE-MARIE', 'Dela Cruz', 'Anne-Marie', '', '', false],
    ['D’ÁNGELO-SANTOS, ANA B. III', 'D’Ángelo-Santos', 'Ana', 'B.', 'III', true],
    ['SANTOS, JUAN MIGUEL R., JR.', 'Santos', 'Juan Miguel', 'R.', 'Jr.', false],
    ['SANTOS JR., JUAN', 'Santos', 'Juan', '', 'Jr.', false],
    ['RAMOS, ANA, IV', 'Ramos', 'Ana', '', 'IV', false],
    ['CRUZ, MARIA Vi', 'Cruz', 'Maria', 'Vi', '', true],
  ]) {
    assert.deepEqual({ ...splitRegistrationName({ value, rawText: value, confidence: 0.94 }) },
      { lastName, firstName, middleName, suffix, needsReview }, value)
  }
})

test('ambiguous names retain all words and require confirmation', () => {
  for (const [value, firstName, middleName] of [
    ['CRUZ, MARY JANE', 'Mary', 'Jane'],
    ['CRUZ, MARY JANE REYES', 'Mary Jane Reyes', ''],
    ['RIVERA, ANA DE LOS SANTOS', 'Ana De Los Santos', ''],
    ['CRUZ MARY JANE', '', ''],
  ]) {
    const field = { value, rawText: value, confidence: 0.95 }
    const suggestion = splitRegistrationName(field)
    assert.equal(suggestion.firstName, firstName)
    assert.equal(suggestion.middleName, middleName)
    assert.equal(suggestion.needsReview, true)
    assert.equal(field.rawText, value)
  }
  assert.equal(splitRegistrationName({ value: 'CRUZ, MARY', rawText: 'CRUZ, MARY', confidence: 0.71 }).needsReview, true)
})

test('meeting display expands RTU day codes and preserves both AM and PM boundaries', () => {
  for (const [code, day] of Object.entries(rules.dayLetters)) {
    const meeting = parseMeetingSchedule(`${code} 11:30a – 01:00p`)
    assert.equal(meeting?.day, day)
    assert.equal(meeting?.time, '11:30 AM – 1:00 PM')
    assert.equal(meeting?.formatted, `${code} 11:30a - 1:00p`)
  }
  assert.equal(parseMeetingSchedule('M/H 07:30 AM - 09:00a.m.')?.day, 'Monday, Thursday')
  assert.equal(parseMeetingSchedule('U 12:00a - 12:00p')?.time, '12:00 AM – 12:00 PM')
  for (const invalid of ['R 8:30a - 9:00a', 'M 8:30 - 9:00a', 'N/A', 'MM 8:30a - 9:00a']) assert.equal(parseMeetingSchedule(invalid), null)
})

test('both de-identified RTU form layouts preserve subject order, decimals, continuation rows and room states', () => {
  for (const [lines, width, continuationIndex] of [[pngReferenceFixture(), 901, 6], [referenceFixture(), 1762, 0]]) {
    const { table } = parseForm(lines, width, 2026)
    assert.equal(table.subjects.length, 11)
    assert.equal(table.subjects.reduce((total, row) => total + Number(row.units.value), 0), 24)
    assert.ok(table.subjects.every(row => row.section.value === 'ICS-01-501A' && row.units.rawText.includes('.')))
    assert.equal(table.subjects[continuationIndex].code.value, 'GE-ELEC14')
    const meetings = table.subjects[continuationIndex].meetings
    assert.deepEqual(Array.from(meetings, meeting => [meeting.day, meeting.classroom.value]), [['Monday', 'E403'], ['Thursday', 'N/A']])
    assert.equal(meetings[1].classroomStatus, 'unassigned')
    assert.equal(meetings[1].scheduleStatus, 'timed')
    const tentative = table.subjects.find(row => row.code.value === 'ITP314').meetings[0]
    assert.equal(tentative.scheduleStatus, 'pending')
    assert.equal(tentative.schedule.rawText, 'N/A N/A - N/A')
    assert.equal(tentative.day, null)
  }
})

test('the JPEG false Thursday and actual OCR alternatives remain reviewable without changing the day', () => {
  const printed = 'M 12:30p - 03:30p'
  const replace = text => referenceFixture().map(line => line.text === printed ? { ...line, text } : line)
  for (const alternate of ['HA12:30p-03:30p', printed, 'H12:30a-03:30p']) {
    const form = parseForm(replace('H12:30p-03:30p'), 1762, 2026)
    const { table } = form
    table.scheduleRetry.apply(replace(alternate))
    table.scheduleRetry.apply(replace('H12:30p-03:30p'), true)
    requireScheduleAgreement(table)
    const meeting = table.subjects.find(subject => subject.code.value === 'ITP315').meetings[0]
    assert.equal(meeting.scheduleStatus, 'review')
    assert.equal(meeting.scheduleIssue, 'conflicting')
    assert.equal(meeting.day, null)
    assert.equal(meeting.schedule.rawText, 'H12:30p-03:30p')
    assert.ok(meeting.scheduleReadings.some(reading => reading.rawText === alternate))
    assert.ok(reviewMeetingSchedule(meeting.schedule.value, meeting.schedule.value, false, true).needsConfirmation)
    const scan = scoreForm(form, undefined, 2026)
    const draft = reviewDraftFromScan(scan)
    assert.equal(draft.academic.subjects.at(-1).meetings[0].schedule, '')
    assert.equal(draft.academic.subjects.at(-1).meetings[0].classroom, 'E405')
    assert.equal(scan.extracted.subjects.at(-1).meetings[0].schedule.rawText, 'H12:30p-03:30p')
  }
})

test('garbled pending markers and classroom N/A are preserved as independent evidence', () => {
  const lines = referenceFixture().map(line => line.text === 'N/A N/A - N/A' ? { ...line, text: 'N/ANIA-NA' }
    : line.text === 'N/A' && line.poly[0][1] !== 848 ? { ...line, text: 'NA' } : line)
  const { table } = parseForm(lines, 1762, 2026)
  requireScheduleAgreement(table)
  const scheduled = table.subjects[0].meetings[1]
  assert.equal(scheduled.scheduleIssue, 'uncorroborated')
  assert.equal(scheduled.classroomStatus, 'unassigned')
  assert.equal(scheduled.classroom.rawText, 'NA')
  assert.equal(scheduled.classroom.value, 'N/A')
  const tentative = table.subjects.find(subject => subject.code.value === 'ITP314').meetings[0]
  assert.equal(tentative.scheduleStatus, 'review')
  assert.equal(tentative.schedule.rawText, 'N/ANIA-NA')
  assert.equal(tentative.classroomStatus, 'unassigned')
})

test('credible N/A markers survive weak separator boxes and preserve the original reading', () => {
  const lines = pngReferenceFixture()
  const schedule = lines.find(line => line.text === 'N/A N/A - N/A')
  const room = lines.find(line => line.poly[0][1] === schedule.poly[0][1] && line.text === 'N/A')
  const period = line => {
    const right = Math.max(...line.poly.map(([x]) => x))
    return { ...line, text: '.', score: 0.33, poly: line.poly.map(([, y], index) => [right + (index === 1 || index === 2 ? 6 : 2), y]) }
  }
  const { table } = parseForm(lines.map(line => line === schedule ? { ...line, text: 'N∕A. N/A — N/A' }
    : line === room ? { ...line, text: 'N ⁄ A' } : line).concat([period(schedule), period(room)]), 901, 2026)
  requireScheduleAgreement(table)
  const meeting = table.subjects.find(subject => subject.code.value === 'ITP314').meetings[0]
  assert.equal(meeting.scheduleStatus, 'pending')
  assert.equal(meeting.day, null)
  assert.equal(meeting.schedule.value, 'N/A')
  assert.equal(meeting.schedule.rawText, 'N∕A. N/A — N/A .')
  assert.equal(meeting.classroomStatus, 'unassigned')
  assert.equal(meeting.classroom.value, 'N/A')
  assert.equal(meeting.classroom.rawText, 'N ⁄ A .')
  assert.equal(meeting.review.length, 0)
})

test('a pending schedule stays normal after a weak time candidate but a credible time conflict needs review', () => {
  const lines = referenceFixture()
  const marker = lines.find(line => line.text === 'N/A N/A - N/A')
  const { table } = parseForm(lines, 1762, 2026)
  const meeting = table.subjects.find(subject => subject.code.value === 'ITP314').meetings[0]
  table.scheduleRetry.apply([{ ...marker, text: 'W 01:30p - 04:30p', score: 0.71 }], true)
  requireScheduleAgreement(table)
  assert.equal(meeting.scheduleStatus, 'pending')
  assert.equal(meeting.review.includes('schedule'), false)
  assert.ok(meeting.scheduleReadings.some(reading => reading.rawText === 'W 01:30p - 04:30p'))
  table.scheduleRetry.apply([{ ...marker, text: 'W 01:30p - 04:30p', score: 0.94 }], true)
  requireScheduleAgreement(table)
  assert.equal(meeting.scheduleIssue, 'conflicting')
  assert.equal(meeting.scheduleStatus, 'review')
  assert.equal(meeting.classroomStatus, 'unassigned')
  assert.equal(meeting.day, null)
})

test('GE08 Wednesday and ITP313 Saturday corroborate compact OCR punctuation from both PNG passes', () => {
  const form = pngReferenceFixture()
  const variants = {
    'W 01:30p - 04:30p': ['W0130p:04:30p', 'W01.30p0430p'],
    'S 12:30p - 03:30p': ['S1230ρ-03:30p', 'S1230p-03.30p'],
  }
  const read = index => form.map(line => variants[line.text] ? { ...line, text: variants[line.text][index] } : line)
  const { table } = parseForm(read(0), 901, 2026)
  requireScheduleAgreement(table)
  const entry = code => table.subjects.find(subject => subject.code.value === code).meetings[0]
  assert.equal(entry('GE08').scheduleIssue, 'uncorroborated')
  table.scheduleRetry.apply(read(1), true)
  requireScheduleAgreement(table)
  for (const [code, day, expected, original] of [
    ['GE08', 'Wednesday', 'W 1:30p - 4:30p', variants['W 01:30p - 04:30p']],
    ['ITP313', 'Saturday', 'S 12:30p - 3:30p', variants['S 12:30p - 03:30p']],
  ]) {
    assert.equal(entry(code).day, day)
    assert.equal(entry(code).schedule.value, expected)
    assert.deepEqual(Array.from(entry(code).scheduleReadings, reading => reading.rawText), original)
  }
  table.scheduleRetry.apply(form.map(line => line.text === 'W 01:30p - 04:30p' ? { ...line, text: 'H01.30p0430p' } : line), true)
  requireScheduleAgreement(table)
  assert.equal(entry('GE08').day, null)
  assert.equal(entry('GE08').scheduleIssue, 'conflicting')
})

test('ITP314 needs readable pending evidence and retains the independently unassigned room', () => {
  const form = pngReferenceFixture()
  const originalMarker = form.find(line => line.text === 'N/A N/A - N/A')
  const { table } = parseForm(form.map(line => line === originalMarker ? { ...line, text: 'NANIA.N/A' } : line), 901, 2026)
  const row = table.subjects.find(subject => subject.code.value === 'ITP314')
  const meeting = row.meetings[0]
  const retry = table.cellRetries.get(row).find(item => item.field === 'schedule')
  requireScheduleAgreement(table)
  assert.equal(meeting.scheduleStatus, 'review')
  assert.equal(meeting.classroomStatus, 'unassigned')
  assert.equal(retry.needed(), true)
  retry.apply([{ ...originalMarker, text: 'N∕A · NA - N/A', score: rules.minOcrConfidence - 0.01 }])
  requireScheduleAgreement(table)
  assert.equal(meeting.scheduleStatus, 'review')
  retry.apply([{ ...originalMarker, text: 'NAN/AN/A' }])
  requireScheduleAgreement(table)
  assert.equal(meeting.scheduleStatus, 'pending')
  assert.equal(meeting.schedule.value, 'N/A')
  assert.equal(meeting.day, null)
  assert.equal(meeting.scheduleReadings[0].rawText, 'NANIA.N/A')
  assert.equal(meeting.classroomStatus, 'unassigned')
  assert.equal(retry.needed(), false)
})

test('description retries use subject row geometry and keep damaged or worse readings out of accepted fields', () => {
  const form = pngReferenceFixture()
  const lab = form.find(line => line.text === 'Synthetic subject 4')
  const architecture = form.find(line => line.text === 'Synthetic subject 5')
  const { table } = parseForm(form.filter(line => line !== lab && line !== architecture), 901, 2026)
  const subjects = ['ITP311L', 'ITP312'].map(code => table.subjects.find(subject => subject.code.value === code))
  const [labRetry, architectureRetry] = subjects.map(subject => table.cellRetries.get(subject).find(item => item.field === 'description'))
  assert.ok(labRetry.top < lab.poly[0][1] && labRetry.bottom > lab.poly[0][1])
  assert.ok(architectureRetry.top > labRetry.top)
  labRetry.apply([architecture])
  assert.equal(subjects[0].description.rawText, '')
  labRetry.apply([{ ...lab, text: 'Fundamentals of Database Systems Laboraton' }])
  labRetry.apply([{ ...lab, text: 'Fundamentalsof DatabaseSystemisLaboratory' }])
  assert.equal(subjects[0].description.value, '')
  assert.ok(subjects[0].review.includes('description'))
  assert.match(subjects[0].description.rawText, /Laboraton/)
  assert.match(subjects[0].description.rawText, /DatabaseSystemisLaboratory/)
  architectureRetry.apply([{ ...architecture, text: 'Systems Integration and Architecture' }])
  architectureRetry.apply([{ ...architecture, text: 'Systems Integrationand Architecture', score: 0.9 }])
  assert.equal(subjects[1].description.value, 'Systems Integration and Architecture')
  assert.equal(architectureRetry.needed(), false)
  architectureRetry.apply([{ ...architecture, text: 'Integrated subjects', score: 0.2 }])
  assert.equal(subjects[1].description.value, 'Systems Integration and Architecture')
})

function descriptionFixture(code, syntheticText) {
  const form = pngReferenceFixture()
  const box = form.find(line => line.text === syntheticText)
  const { table } = parseForm(form.filter(line => line !== box), 901, 2026)
  const subject = table.subjects.find(row => row.code.value === code)
  const retry = table.cellRetries.get(subject).find(item => item.field === 'description')
  const reading = (text, score = 0.95) => ({ ...box, text, score })
  return { subject, retry, reading, box }
}

test('description candidates retain overlapping evidence without letting duplicates add support or lower confidence', () => {
  const { subject, retry, reading } = descriptionFixture('ITP312', 'Synthetic subject 5')
  const complete = 'Systems Integration and Architecture'
  const joined = 'Systems Integrationand Architecture'
  retry.apply([reading(complete), reading(complete, 0.49), reading('Damaged text', 0.53)])
  retry.apply([reading(joined, 0.71)])
  assert.equal(subject.description.value, '')
  assert.ok(subject.review.includes('description'))
  retry.apply([reading(joined, 0.94)])
  assert.equal(subject.description.value, complete)
  assert.equal(subject.description.confidence, 0.95)
  assert.equal(subject.description.rawText, `${complete} ${complete} Damaged text\n${joined}\n${joined}`)
})

test('a detached weak box can be excluded only when another pass reads the clean description', () => {
  const { subject, retry, reading, box } = descriptionFixture('ITP312', 'Synthetic subject 5')
  const complete = 'Systems Integration and Architecture'
  const joined = 'Systems Integrationand Architecture'
  const right = Math.max(...box.poly.map(([x]) => x))
  const fragment = { ...reading('1', 0.49), poly: box.poly.map(([, y], index) => [right + (index === 0 || index === 3 ? 7 : 12), y]) }
  retry.apply([reading(complete), fragment])
  retry.apply([reading(joined), fragment])
  retry.apply([reading(joined, 0.71)])
  assert.equal(subject.description.value, '')
  assert.ok(subject.review.includes('description'))
  retry.apply([reading(joined, 0.94)])
  assert.equal(subject.description.value, complete)
  assert.equal(subject.description.confidence, 0.95)
  assert.equal(subject.description.rawText, `${complete} 1\n${joined} 1\n${joined}\n${joined}`)
})

test('candidate recovery keeps contiguous and credible extra words in the reading', () => {
  const complete = 'Systems Integration and Architecture'
  for (const [gap, confidence] of [[0, 0.49], [7, 0.88]]) {
    const { subject, retry, reading, box } = descriptionFixture('ITP312', 'Synthetic subject 5')
    const right = Math.max(...box.poly.map(([x]) => x))
    const extra = { ...reading('Laboratory', confidence), poly: box.poly.map(([, y], index) =>
      [right + gap + (index === 0 || index === 3 ? 0 : 24), y]) }
    retry.apply([reading(complete), extra])
    retry.apply([reading(complete)])
    assert.equal(subject.description.value, '')
    assert.ok(subject.review.includes('description'))
    assert.match(subject.description.rawText, /Laboratory/)
  }
})

test('a weak overlapping box stays as evidence without displacing the original table description', () => {
  const form = pngReferenceFixture()
  const original = form.find(line => line.text === 'Synthetic subject 5')
  const duplicate = { ...original, text: 'Damaged text', score: 0.6 }
  const { table } = parseForm([...form, duplicate], 901, 2026)
  const row = table.subjects.find(subject => subject.code.value === 'ITP312')
  assert.equal(row.description.value, original.text)
  assert.equal(row.description.confidence, original.score)
  assert.match(row.description.rawText, /Damaged text/)
  assert.ok(!row.review.includes('description'))
})

test('later passes can agree using separate word boxes after a credible outlier', () => {
  const { subject, retry, reading, box } = descriptionFixture('ITP312', 'Synthetic subject 5')
  const complete = 'Systems Integration and Architecture'
  retry.apply([reading('Systems Integration and Architecturg')])
  retry.apply([reading('Systems Integrationand Architecture', 0.94)])
  let left = box.poly[0][0]
  const wordBoxes = complete.split(' ').map(word => {
    const right = left + word.length * 5
    const poly = box.poly.map(([, y], index) => [index === 0 || index === 3 ? left : right, y])
    left = right + 4
    return { ...reading(word, 0.91), poly }
  })
  retry.apply(wordBoxes)
  assert.equal(subject.description.value, complete)
  assert.equal(subject.description.confidence, 0.91)
  assert.ok(!subject.review.includes('description'))
})

test('description recovery leaves incompatible word boundaries for review', () => {
  const { subject, retry, reading } = descriptionFixture('ITP312', 'Synthetic subject 5')
  retry.apply([reading('Database Systems')])
  retry.apply([reading('Data baseSystems')])
  assert.equal(subject.description.value, '')
  assert.ok(subject.review.includes('description'))
})

test('a clipped phrase cannot become the recovered description through partial agreement', () => {
  const { subject, retry, reading } = descriptionFixture('ITP312', 'Synthetic subject 5')
  retry.apply([reading('Database Systems')])
  retry.apply([reading('Database Systems Laboratory')])
  retry.apply([reading('Database Systems Management')])
  assert.equal(subject.description.value, '')
  assert.ok(subject.review.includes('description'))
})

test('the wider page and one focused reading can corroborate a missing subject description', async () => {
  const form = pngReferenceFixture(new Date().getFullYear())
  const arch = form.find(line => line.text === 'Synthetic subject 5')
  const joined = 'Systems Integrationand Architecture'
  const complete = 'Systems Integration and Architecture'
  const wide = form.map(line => line === arch ? { ...arch, text: joined } : line)
  const readings = [form.filter(line => line !== arch), wide, wide, [{ ...arch, text: complete }]]
  const crops = []
  const { scanRegistrationPhoto } = load('src/lib/scanner/scanPhoto.ts', {
    './image.ts': { async prepareImage(_file, options) {
      crops.push(options)
      return { image: { data: new Uint8Array(4) }, pageWidth: 901, pageHeight: 886, x: 0, y: 0, scaleX: 1, scaleY: 1 }
    } },
    './engine.ts': { async recognize() { return readings.shift() } },
  })
  const result = await scanRegistrationPhoto({}, undefined)
  const row = result.extracted.subjects.find(subject => subject.code.value === 'ITP312')
  assert.equal(row.description.value, complete)
  assert.equal(row.description.rawText, [joined, complete].join('\n'))
  assert.ok(!row.review.includes('description'))
  assert.equal(crops.length, 4)
})

test('the scanner uses one closer retry when different partial readings corroborate a complete description', async () => {
  const year = new Date().getFullYear()
  const form = pngReferenceFixture(year)
  const lab = form.find(line => line.text === 'Synthetic subject 4')
  const first = 'Fundamentals of Database Systems Laboraton'
  const second = 'Fundamentalsof DatabaseSystemisLaboratory'
  const complete = 'Fundamentals of Database Systems Laboratory'
  const readings = [form.filter(line => line !== lab), form, [{ ...lab, text: first }], [{ ...lab, text: second }], [{ ...lab, text: complete }]]
  const crops = []
  const { scanRegistrationPhoto } = load('src/lib/scanner/scanPhoto.ts', {
    './image.ts': { async prepareImage(_file, options) {
      crops.push(options)
      return { image: { data: new Uint8Array(4) }, pageWidth: 901, pageHeight: 886, x: 0, y: 0, scaleX: 1, scaleY: 1 }
    } },
    './engine.ts': { async recognize() { return readings.shift() } },
  })
  const result = await scanRegistrationPhoto({}, '2026-000011', { fullForm: true })
  const row = result.extracted.subjects.find(subject => subject.code.value === 'ITP311L')
  assert.equal(row.description.value, complete)
  assert.equal(row.description.rawText, [first, second, complete].join('\n'))
  assert.ok(!row.review.includes('description'))
  assert.deepEqual(crops.slice(2).map(crop => [crop.upscale, crop.backgroundRemoval]), [[2, false], [2, true], [3, false]])
  assert.ok(crops[4].top > crops[2].top && crops[4].area < crops[2].area)
  assert.deepEqual(crops[4].horizontal, crops[2].horizontal)
})

test('the scanner tries a wider high-resolution description crop only for unresolved credible disagreements', async () => {
  const form = pngReferenceFixture(new Date().getFullYear())
  const lab = form.find(line => line.text === 'Synthetic subject 4')
  const complete = 'Fundamentals of Database Systems Laboratory'
  const left = 'Fundamentals of Database Systenis Laborator'
  const right = 'Fundamentals of DatabaseSysternisLaboratory'
  for (const [score, extra, expected] of [[0.94, complete, complete], [0.94, 'Unrelated reading', ''], [0.71, complete, '']]) {
    const readings = [form.filter(line => line !== lab), form,
      [{ ...lab, text: left }], [{ ...lab, text: right, score }], [{ ...lab, text: complete }], [{ ...lab, text: extra }]]
    // In the low-confidence case, the tight crop returns no reading.
    if (score < rules.minOcrConfidence) readings[4] = []
    const crops = []
    const { scanRegistrationPhoto } = load('src/lib/scanner/scanPhoto.ts', {
      './image.ts': { async prepareImage(_file, options) {
        crops.push(options)
        return { image: { data: new Uint8Array(4) }, pageWidth: 901, pageHeight: 886, x: 0, y: 0, scaleX: 1, scaleY: 1 }
      } },
      './engine.ts': { async recognize() { return readings.shift() } },
    })
    const result = await scanRegistrationPhoto({}, '2026-000011', { fullForm: true })
    const row = result.extracted.subjects.find(subject => subject.code.value === 'ITP311L')
    assert.equal(row.description.value, expected)
    assert.equal(row.review.includes('description'), !expected)
    const closerCrops = crops.slice(2)
    assert.deepEqual(closerCrops.map(crop => crop.upscale), score >= rules.minOcrConfidence ? [2, 2, 3, 4] : [2, 2, 3])
    if (score >= rules.minOcrConfidence) {
      const [first, , tight, wider] = closerCrops
      assert.deepEqual(wider.horizontal, first.horizontal)
      assert.ok(wider.top < tight.top && wider.area > tight.area)
      assert.equal(row.description.rawText, [left, right, complete, extra].join('\n'))
    }
  }
})

test('the extra description crop changes geometry when upscaling is capped', () => {
  const form = pngReferenceFixture().map(line => ({ ...line, poly: line.poly.map(([x, y]) => [x * 4, y * 4]) }))
  const lab = form.find(line => line.text === 'Synthetic subject 4')
  const { table } = parseForm(form.filter(line => line !== lab), 901 * 4, 2026)
  const row = table.subjects.find(subject => subject.code.value === 'ITP311L')
  const retry = table.cellRetries.get(row).find(item => item.field === 'description')
  retry.apply([{ ...lab, text: 'Fundamentals of Database Systenis Laborator' }])
  retry.apply([{ ...lab, text: 'Fundamentals of DatabaseSysternisLaboratory' }])
  assert.ok(retry.right - retry.left > rules.image.maxSide / 2)
  const extra = retry.conflictCrop()
  const tight = retry.closer()
  assert.equal(extra.left, retry.left)
  assert.equal(extra.right, retry.right)
  assert.ok(retry.top < extra.top && extra.top < tight.top)
  assert.ok(tight.bottom < extra.bottom && extra.bottom < retry.bottom)
})

test('clipped sections require a supported rereading in their own cell', () => {
  const form = pngReferenceFixture()
  const subjectBox = form.find(line => line.text === 'ITP314')
  const section = form.find(line => line.text === 'ICS-01-501A' && line.poly[0][1] === subjectBox.poly[0][1])
  const { table } = parseForm(form.map(line => line === section ? { ...line, text: 'CS-01-501A' } : line), 901, 2026)
  const subject = table.subjects.find(row => row.code.value === 'ITP314')
  const retry = table.cellRetries.get(subject).find(item => item.field === 'section')
  assert.equal(retry.needed(), true)
  retry.apply([{ ...section, text: 'CS-01-501A' }])
  retry.apply([{ ...section, text: 'ABC-01-501A' }])
  retry.apply([{ ...section, score: 0.4 }])
  assert.equal(subject.section.value, 'CS-01-501A')
  assert.equal(retry.needed(), true)
  retry.apply([section])
  assert.equal(subject.section.value, 'ICS-01-501A')
  assert.match(subject.section.rawText, /CS-01-501A/)
  assert.match(subject.section.rawText, /ABC-01-501A/)
  assert.equal(retry.needed(), false)
})

test('a corroborating name crop can add word boundaries while preserving already readable punctuation', () => {
  const field = (value, confidence = 0.95) => ({ value, rawText: value, confidence })
  const name = field('SAMPLE, ROBINLEE')
  const recovered = corroborateStudentName(name, field('SAMPLE:ROBIN LEE'))
  assert.equal(recovered.value, 'SAMPLE, ROBIN LEE')
  assert.equal(recovered.rawText, 'SAMPLE, ROBINLEE\nSAMPLE:ROBIN LEE')
  assert.equal(corroborateStudentName(name, field('SAMPLE, ROBYN LEE')).value, name.value)
  assert.equal(corroborateStudentName(name, field('SAMPLE ROBIN LEE', 0.4)).value, name.value)
  assert.equal(corroborateStudentName(recovered, name).value, recovered.value)
  assert.equal(corroborateStudentName(field('SAMPLE, ROBIN'), field('SAMPLE ROBIN')).value, 'SAMPLE, ROBIN')
  const { nameRetry } = parseForm(pngReferenceFixture().map(line => line.text === 'SAMPLE, ROBIN LEE' ? { ...line, text: name.value } : line), 901, 2026)
  assert.ok(nameRetry)
})

test('schedule edits compare full weekday names and AM/PM times with the scanned reading', () => {
  const scanned = 'M/H 07:30a - 09:00a'
  const equivalent = reviewMeetingSchedule(' Thursday and Monday: 7:30 AM – 9:00 AM ', scanned)
  assert.equal(equivalent.needsReview, false)
  assert.equal(equivalent.needsConfirmation, false)
  assert.equal(reviewMeetingSchedule('Thu, Mon. 7:30 AM - 9:00 AM', scanned).needsReview, false)
  for (const changed of ['Monday 7:30 AM - 9:00 AM', 'Monday and Thursday 7:45 AM - 9:00 AM', 'Monday and Thursday 7:30 PM - 9:00 PM', 'Unscheduled']) {
    assert.equal(reviewMeetingSchedule(changed, scanned).needsReview, true)
  }
  assert.equal(reviewMeetingSchedule('Unscheduled', 'N/A N/A - N/A').needsReview, false)
})

test('an unreadable scan requires confirmation and malformed edits always need review', () => {
  const unreadable = 'M 07:30 - 09:00a'
  const correction = 'Monday 7:30 AM - 9:00 AM'
  assert.equal(reviewMeetingSchedule(correction, unreadable).needsReview, true)
  assert.equal(reviewMeetingSchedule(correction, unreadable, true).needsReview, false)
  assert.equal(reviewMeetingSchedule('Monday 7:30 - 9:00 AM', unreadable, true).needsReview, true)
})

test('block section uses an explicit reading or corroborated rows and leaves mixed sections intact', () => {
  const lines = fixture()
  assert.equal(validateForm(lines, undefined, 2026).extracted.blockSection.value, 'ICS-01-501A')
  const mixed = lines.map(line => line.text === 'ICS-O1-5O1A' ? { ...line, text: 'ICS-01-502B' } : line)
  const mixedResult = validateForm(mixed, undefined, 2026)
  assert.equal(mixedResult.isValid, true)
  assert.equal(mixedResult.extracted.blockSection, undefined)
  assert.equal(mixedResult.extracted.subjects[1].section.value, 'ICS-01-502B')
  const labelled = { ...shiftReading(lines.find(line => line.text === 'Total No. of Units'), 0, 25), text: 'Block Section: ICS-01-503C' }
  assert.equal(validateForm([...mixed, labelled], undefined, 2026).extracted.blockSection.value, 'ICS-01-503C')
})

test('missing header or another program is a hard failure', () => {
  const wrongProgram = fixture().map(line => ({ ...line, text: line.text.replace('BSINFOTECH:', 'BSECE:') }))
  assert.equal(validateForm(wrongProgram, undefined, 2026).isValid, false)
  const wrongHeader = fixture().filter(line => !line.text.includes('TECHNOLOGICAL'))
  assert.equal(validateForm(wrongHeader, undefined, 2026).isValid, false)
  const fuzzyProgram = fixture().map(line => ({ ...line, text: line.text.replace('BSINFOTECH:', 'BSINF0TECH:') }))
  assert.equal(validateForm(fuzzyProgram, undefined, 2026).isValid, true)
})

test('mismatched units reduce score and identity or low OCR confidence blocks an automatic match', () => {
  const wrong = fixture().map(line => ({ ...line, text: line.text === '6.00' ? '8.00' : line.text }))
  const result = validateForm(wrong, undefined, 2026)
  assert.equal(result.isValid, false)
  assert.equal(result.confidence, 0.82)
  assert.equal(result.checks.find(check => check.id === 'units').passed, false)
  const mismatch = validateForm(fixture(), '2026-000022', 2026)
  assert.equal(mismatch.isValid, false)
  assert.equal(mismatch.extracted.studentNumber.value, '2026-000011')
  assert.match(mismatch.checks.find(check => check.id === 'identity').reason, /does not match/)
  const uncertainNumber = fixture().map(line => line.text === '2026-000011' ? { ...line, score: 0.4 } : line)
  assert.equal(checkPassed(validateForm(uncertainNumber, '2026-000011', 2026), 'identity'), false)
  assert.equal(validateForm(fixture().map(line => ({ ...line, score: 0.2 })), undefined, 2026).isValid, false)
  assert.equal(validateForm(fixture(), undefined, 2021).checks.find(check => check.id === 'term').passed, false)
})

test('field patterns and fuzzy keyword checks respect the expected form', () => {
  assert.equal(editDistance('BSINF0TECH', 'BSINFOTECH'), 1)
  assert.equal(fuzzyMatch('Reglstration / Assessment F0rm', rules.headers[1]), true)
  assert.equal(fuzzyMatch('Assessment Details', rules.headers[1]), false)
  for (const code of ['ITP310', 'ITP310L', 'GE08', 'GE-ELEC14']) assert.match(code, rules.patterns.subject)
  for (const code of ['ICS-01-501A', 'ICS-02-12B']) assert.match(code, rules.patterns.section)
  assert.match('SAMPLE, ROBIN LEE', rules.patterns.studentName)
  assert.match('2026-SUM', rules.patterns.term)
  assert.match('U 10:00a - 01:00p', rules.patterns.schedule)
  assert.doesNotMatch('U 13:99a - 01:00p', rules.patterns.schedule)
  assert.doesNotMatch('2026-1234', rules.patterns.studentNumber)
})

test('administrator review prefills the scanned COR and retains multiple meetings on one subject', () => {
  const lines = referenceFixture().map(line => line.text === 'S 07:30a - 09:30a' ? { ...line, text: 'S 07:30 - 09:30a' } : line)
  const draft = reviewDraftFromScan(validateForm(lines, '2026-000011', 2026))
  assert.equal(draft.corStudentNumber, '2026-000011')
  assert.equal(draft.corProgramCode, 'BSINFOTECH')
  assert.equal(draft.academic.schoolYearSemester, '2026-1S')
  assert.equal(draft.academic.courseNumber, 'ICS-01')
  assert.equal(draft.academic.section, 'ICS-01-501A')
  assert.equal(draft.academic.totalUnits, '24.00')
  assert.equal(draft.academic.subjects.length, 11)
  assert.equal(draft.academic.subjects[0].units, '3.00')
  const meetings = draft.academic.subjects[0].meetings
  assert.deepEqual(Array.from(meetings, ({ schedule, classroom }) => [schedule, classroom]), [
    ['M 7:30a - 9:00a', 'E403'], ['H 7:30a - 9:00a', 'N/A'],
  ])
  assert.equal(draft.academic.subjects[2].meetings[0].schedule, '')
  assert.equal(draft.academic.subjects[9].meetings[0].schedule, 'N/A')
})

test('one Thursday candidate and garbled evidence stay in the same meeting and count independent passes', () => {
  function readings(monday, thursday) {
    return referenceFixture().map(line => line.text === 'M 07:30a - 09:00a' ? { ...line, text: monday }
      : line.text === 'H 07:30a - 09:00a' ? { ...line, text: thursday } : line)
  }
  const original = readings('M0730a:09:00a', 'H0730a-09:00a')
  const form = parseForm(original, 1762, 2026)
  const { table } = form
  const [first, second] = table.subjects[0].meetings
  table.scheduleRetry.apply(readings('M0730a:09:00a', 'H07.30a-0900a'), true, 1)
  table.scheduleRetry.apply(readings('M0730a:09:00a', 'H07303-09:00a'), true, 2)
  requireScheduleAgreement(table)
  assert.equal(first.scheduleStatus, 'timed')
  assert.equal(second.scheduleIssue, 'uncorroborated')
  assert.equal(second.classroomStatus, 'unassigned')
  assert.deepEqual(Array.from(meetingScheduleCandidates(second)), ['H 7:30a - 9:00a'])
  assert.deepEqual(Array.from(second.scheduleReadings, reading => [reading.rawText, reading.pass]), [
    ['H0730a-09:00a', 1], ['H07.30a-0900a', 1], ['H07303-09:00a', 2],
  ])
  const draft = reviewDraftFromScan(scoreForm(form, undefined, 2026))
  const pending = validateAcademic(serializeReviewAcademic(draft.academic)).subjects[0]
  assert.deepEqual(Array.from(savedMeetingPairs(pending), ({ schedule, classroom }) => [schedule, classroom]), [
    ['M 7:30a - 9:00a', 'E403'], ['', 'N/A'],
  ])
  draft.academic.subjects[0].meetings[1].schedule = meetingScheduleCandidates(second)[0]
  const approved = validateAcademic(serializeReviewAcademic(draft.academic)).subjects[0]
  assert.equal(approved.schedule, 'M 7:30a - 9:00a; H 7:30a - 9:00a')
  assert.equal(approved.classroom, 'E403; N/A')

  table.scheduleRetry.apply(original, true, 3)
  requireScheduleAgreement(table)
  assert.equal(second.scheduleStatus, 'timed')
  table.scheduleRetry.apply(readings('M0730a:09:00a', 'H0800a-09:00a'), true, 4)
  requireScheduleAgreement(table)
  assert.equal(second.scheduleIssue, 'conflicting')
  assert.equal(table.subjects[0].meetings.length, 2)
})

test('unassigned continuation evidence retains both cells without moving them to a neighboring subject', () => {
  const original = referenceFixture()
  const lines = original.concat({ text: 'X', score: 0.94, poly: [[925, 558], [934, 558], [934, 576], [925, 576]] })
  const form = parseForm(lines, 1762, 2026)
  form.table.scheduleRetry.apply(original, false, 2)
  const result = scoreForm(form, undefined, 2026)
  assert.equal(result.extracted.subjects[0].meetings.length, 1)
  assert.equal(result.extracted.subjects[1].meetings.length, 1)
  assert.equal(result.unassignedRows, 1)
  assert.deepEqual(Array.from(result.unassignedMeetingReadings, reading => [reading.pass, reading.schedule.rawText, reading.classroom.rawText]), [
    [1, 'H 07:30a - 09:00a', 'N/A'], [2, 'H 07:30a - 09:00a', 'N/A'],
  ])
})

test('room readings attach to their own meeting and retain a credible disagreement', () => {
  const lines = referenceFixture()
  const { table } = parseForm(lines, 1762, 2026)
  table.scheduleRetry.apply(lines.map(line =>
    line.text === 'N/A' && line.poly[0][1] === 558 ? { ...line, text: 'E408' } : line), false, 2)
  reconcileClassroomReadings(table)
  const [first, second] = table.subjects[0].meetings
  assert.equal(first.classroom.value, 'E403')
  assert.equal(first.classroomStatus, 'assigned')
  assert.equal(second.classroomStatus, 'review')
  assert.deepEqual(Array.from(second.classroomReadings, reading => reading.rawText), ['N/A', 'E408'])
})

test('historic mismatched or ambiguous lists retain their as-recorded display', () => {
  for (const pair of [
    { schedule: 'M 7:30a - 9:00a', classroom: 'E403; N/A' },
    { schedule: 'See COR; varies', classroom: 'E403; N/A' },
  ]) assert.equal(savedMeetingPairs(pair), null)
})

test('a scan retry keeps edited values and original evidence for the matching application version', () => {
  const draft = emptyReviewDraft()
  const scan = { extracted: { subjects: [] } }
  const initial = addReviewScan({ version: 7, draft: emptyReviewDraft() }, draft, scan)
  assert.equal(initial.scan, scan)

  initial.draft.academic.subjects[0].meetings[0].classroom = 'E403'
  const edited = { ...initial, edited: true }
  const retry = { extracted: { subjects: [] } }
  const result = addReviewScan(edited, emptyReviewDraft(), retry)
  assert.equal(result.draft.academic.subjects[0].meetings[0].classroom, 'E403')
  assert.equal(result.scan, scan)
  assert.equal(result.retryScans[0], retry)
  assert.equal(matchingReviewDraft(result, 7), result)
  assert.equal(matchingReviewDraft(result, 8), undefined)
})

test('reference geometry recovers split and off-baseline metadata, 11 subjects, and 24 units', () => {
  const result = validateForm(referenceFixture(), '2026-000011', 2026)
  const { extracted } = result
  assert.equal(result.isValid, true, JSON.stringify(result.checks))
  assert.equal(extracted.studentNumber.value, '2026-000011')
  assert.equal(extracted.schoolYear.value, '2026')
  assert.equal(extracted.semester.value, '1S')
  assert.equal(extracted.totalUnits.value, '24.00')
  assert.equal(extracted.subjects.length, 11)
  assert.equal(extracted.subjects.reduce((total, subject) => total + Number(subject.units.value), 0), 24)
  assert.equal(extracted.subjects[0].meetings.length, 2)
  assert.equal(extracted.subjects[0].meetings[0].classroom.value, 'E403')
  assert.equal(extracted.subjects[0].meetings[1].classroom.value, 'N/A')
  assert.equal(extracted.subjects[0].meetings[1].scheduleStatus, 'timed')
  assert.equal(extracted.subjects[0].meetings[1].classroomStatus, 'unassigned')
  assert.equal(extracted.subjects[9].meetings[0].scheduleStatus, 'pending')
  assert.ok(extracted.subjects.every(subject => subject.code.value !== 'TEST120'))
})

test('missing right-side labels do not contaminate the name or turn into a table mismatch', () => {
  const lines = referenceFixture().filter(line => line.text !== 'Total No. of Units')
  const result = validateForm(lines, '2026-000011', 2026)
  assert.equal(result.extracted.studentName.value, 'SAMPLE, ROBIN LEE')
  assert.equal(checkPassed(result, 'name'), true)
  assert.equal(checkPassed(result, 'printed-units'), false)
  assert.equal(checkPassed(result, 'units'), undefined)
  assert.equal(result.isValid, false)
})

test('a missing table header does not hide metadata and a missing name comma or term blocks a match', () => {
  const noTable = validateForm(referenceFixture().filter(line => !rules.columns.includes(line.text)), undefined, 2026)
  assert.equal(noTable.extracted.studentNumber.value, '2026-000011')
  assert.equal(noTable.extracted.totalUnits.value, '24.00')
  assert.equal(noTable.extracted.subjects.length, 0)

  const noComma = validateForm(referenceFixture().map(line => line.text === 'SAMPLE, ROBIN LEE' ? { ...line, text: 'SAMPLE ROBIN LEE' } : line), undefined, 2026)
  assert.equal(noComma.extracted.studentName.value, 'SAMPLE ROBIN LEE')
  assert.equal(checkPassed(noComma, 'name'), false)
  assert.equal(noComma.isValid, false)

  const noTerm = validateForm(referenceFixture().filter(line => !['School Year Semester', '2026', '-', '1S'].includes(line.text)), undefined, 2026)
  assert.equal(checkPassed(noTerm, 'term'), false)
  assert.equal(noTerm.isValid, false)
})

test('recovers one missing heading with repeated cell evidence and flags unreadable schedules', () => {
  for (const heading of rules.columns) {
    const result = validateForm(referenceFixture().filter(line => line.text !== heading), undefined, 2026)
    assert.equal(result.isValid, true, 'Unrecovered heading: ' + heading)
  }
  const lines = referenceFixture().filter(line => line.text !== 'Unit(s)' && line.text !== 'M 07:30a - 09:00a')
  const result = validateForm(lines, undefined, 2026)
  assert.equal(result.extracted.subjects.length, 11)
  assert.equal(result.extracted.subjects[0].meetings[0].scheduleStatus, 'review')
  assert.ok(result.extracted.subjects[0].meetings[0].review.includes('schedule'))
  assert.equal(checkPassed(result, 'subjects'), false)
  assert.equal(checkPassed(result, 'units'), true)
  assert.equal(result.isValid, false)
  const ambiguous = validateForm(lines.filter(line => line.poly[0][1] < 560), undefined, 2026)
  assert.equal(ambiguous.extracted.subjects.length, 0)
})

test('recovers merged headings, curved rows, and uniquely corroborated metadata from degraded boxes', () => {
  const lines = referenceFixture().flatMap(line => {
    const [x, y] = line.poly[0]
    if (['Student Name', 'Course Code: Description', 'School Year Semester', 'Total No. of Units', 'Section Code', '-', '1S'].includes(line.text)) return []
    if (line.text === '2026') return [{ ...line, text: 'ScYeSames2026-1s' }]
    if (y < 470 || y > 1000) return [line]
    const shift = x < 290 ? 0 : x < 750 ? 6 : x < 1350 ? 22 : 17
    const text = line.text === 'Unit(s)' ? 'Unitis!Section Code' : line.text === 'Schedule' ? 'Scheukie' : line.text
    const addedWidth = line.text === 'Unit(s)' ? 116 : 0
    const poly = line.poly.map(([a, b], index) => [a + ([1, 2].includes(index) ? addedWidth : 0), b + shift])
    return [{ ...line, text, poly }]
  })
  const result = validateForm(lines, '2026-000011', 2026)
  assert.equal(result.extracted.studentName.value, 'SAMPLE, ROBIN LEE')
  assert.equal(result.extracted.term.value, '2026-1S')
  assert.equal(result.extracted.totalUnits.value, '24.00')
  assert.equal(result.extracted.subjects.length, 11)
  assert.equal(result.extracted.subjects[0].meetings.length, 2)
  assert.equal(result.isValid, true, JSON.stringify(result.checks))
})

test('metadata and full-table retries keep usable readings from the first pass', async () => {
  const year = new Date().getFullYear()
  const lines = referenceFixture(year)
  const crops = []
  const readings = [
    lines.filter(line => line.poly[0][1] < 400 && line.poly[0][0] < 900),
    lines.filter(line => line.poly[0][1] < 630 && line.text !== 'SAMPLE, ROBIN LEE'),
    lines.filter(line => line.poly[0][1] < 470 && line.poly[0][0] < 1000)
      .map(line => line.text === '2026-000011' ? { ...line, text: '2026-000012' } : line),
    lines.map(line => ({
      ...line, text: line.text.replace('SAMPLE, ROBIN LEE', 'OTHER, STUDENT').replace('M 07:30a', 'M07:30a'),
    })),
    lines.filter(line => line.poly[0][0] === 1110),
  ]
  const { scanRegistrationPhoto } = load('src/lib/scanner/scanPhoto.ts', {
    './image.ts': {
      ImageQualityError: class extends Error {},
      async prepareImage(_file, options) {
        crops.push(options)
        return { image: { data: new Uint8Array(4) }, pageWidth: 1762, pageHeight: 2047, x: 0, y: 0, scaleX: 1, scaleY: 1 }
      },
    },
    './engine.ts': { async recognize() { return readings.shift() } },
  })
  const result = await scanRegistrationPhoto({}, '2026-000011')
  assert.equal(result.isValid, true, JSON.stringify(result.checks))
  assert.equal(result.extracted.studentNumber.value, '2026-000011')
  assert.equal(result.extracted.studentName.value, 'SAMPLE, ROBIN LEE')
  assert.equal(result.extracted.subjects.length, 11)
  assert.equal(crops.length, 5)
  assert.equal(crops[0].area, rules.image.identityArea)
  assert.equal(crops[1].area, rules.image.defaultArea)
  assert.equal(crops[2].area, rules.image.metadataArea)
  assert.ok(crops[2].horizontal[1] < 1)
  assert.equal(crops[3].area, 1)
})

test('reads form values when OCR attaches the label separator to a separate value box', () => {
  const values = ['2026-000011', 'SAMPLE , ROBIN LEE', '2026-1S', '6.00']
  const form = fixture().map(line => values.includes(line.text) ? { ...line, text: ':' + line.text } : line)
  const result = validateForm(form, '2026-000011', 2026)
  assert.equal(result.isValid, true)
  assert.equal(result.extracted.studentNumber.value, '2026-000011')
  assert.equal(result.extracted.term.value, '2026-1S')
  assert.equal(result.extracted.totalUnits.value, '6.00')
})

test('stops on the first readable mismatched student number', async () => {
  const wrongForm = fixture().map(line => line.text === '2026-000011' ? { ...line, text: ':2026-000012' } : line)
  const faintNumber = wrongForm.map(line => line.text === ':2026-000012' ? { ...line, score: 0.4 } : line)
  for (const readings of [[wrongForm], [faintNumber, wrongForm]]) {
    const crops = []
    const { scanRegistrationPhoto, StudentNumberMismatchError } = load('src/lib/scanner/scanPhoto.ts', {
      './image.ts': { async prepareImage(_file, options) {
        crops.push(options.area)
        return { image: { data: new Uint8Array(4) }, pageWidth: 1000, pageHeight: 1400, x: 0, y: 0, scaleX: 1, scaleY: 1 }
      } },
      './engine.ts': { async recognize() { return readings[crops.length - 1] } },
    })
    await assert.rejects(scanRegistrationPhoto({}, '2026-000011'), StudentNumberMismatchError)
    assert.deepEqual(crops, [rules.image.identityArea, rules.image.defaultArea].slice(0, readings.length))
  }
})

test('a student can retry if the form number stays unreadable', async () => {
  const lines = fixture().map(line => line.text === '2026-000011' ? { ...line, score: 0.4 } : line)
  const ImageQualityError = class extends Error {}
  const { scanRegistrationPhoto } = load('src/lib/scanner/scanPhoto.ts', {
    './image.ts': { ImageQualityError, async prepareImage() {
      return { image: { data: new Uint8Array(4) }, pageWidth: 1000, pageHeight: 1400, x: 0, y: 0, scaleX: 1, scaleY: 1 }
    } },
    './engine.ts': { async recognize() { return lines } },
  })
  await assert.rejects(scanRegistrationPhoto({}, '2026-000011'), {
    message: /could not confirm the student number.*Registration\/Assessment Form.*Student Number label/,
  })
  const preview = await scanRegistrationPhoto({}, undefined)
  assert.equal(preview.extracted.subjects.length, 2)
})

test('expands an otherwise valid scan to catch a last meeting below the first crop', async () => {
  const form = referenceFixture(new Date().getFullYear())
  const cropped = form.filter(line => line.poly[0][1] < 1050)
  const schedule = { ...shiftReading(form.find(line => line.text === 'H 07:30a - 09:00a'), 0, 344), text: 'F 10:00a - 01:00p' }
  const room = { ...shiftReading(form.find(line => line.text === 'N/A'), 0, 344), text: 'E407' }
  const readings = [form, cropped, [...form, schedule, room], [...form.filter(line => line.poly[0][0] === 1110), schedule]]
  const { scanRegistrationPhoto } = load('src/lib/scanner/scanPhoto.ts', {
    './image.ts': { async prepareImage() { return { image: { data: new Uint8Array(4) }, pageWidth: 1762, pageHeight: 2047, x: 0, y: 0, scaleX: 1, scaleY: 1 } } },
    './engine.ts': { async recognize() { return readings.shift() } },
  })
  const result = await scanRegistrationPhoto({}, '2026-000011')
  assert.equal(result.isValid, true, JSON.stringify(result.checks))
  assert.equal(result.extracted.subjects.at(-1).meetings.length, 2)
  assert.equal(result.extracted.subjects.at(-1).meetings[1].day, 'Friday')
})

test('admin review corroborates full-page schedules and rejects a printed identity mismatch', async () => {
  const lines = referenceFixture(new Date().getFullYear())
  const areas = []
  const { scanRegistrationPhoto } = load('src/lib/scanner/scanPhoto.ts', {
    './image.ts': { async prepareImage(_file, options) {
      areas.push(options.area)
      return { image: { data: new Uint8Array(4) }, pageWidth: 1762, pageHeight: 2047, x: 0, y: 0, scaleX: 1, scaleY: 1 }
    } },
    './engine.ts': { async recognize() { return lines } },
  })
  const result = await scanRegistrationPhoto({}, '2026-000011', { fullForm: true })
  assert.equal(result.isValid, true)
  assert.equal(result.extracted.subjects.length, 11)
  assert.equal(areas[0], 1)
  assert.equal(areas.length, 2)
  assert.ok(areas[1] < 1)
  await assert.rejects(scanRegistrationPhoto({}, '2026-000012', { fullForm: true }), {
    message: /does not match the institutional email/,
  })
})

test('recovers trailing subjects without replacing readable rows from the first crop', async () => {
  const form = referenceFixture(new Date().getFullYear())
  const cropped = form.filter(line => line.poly[0][1] < 780)
  const trailingSchedule = form.find(line => line.text === 'M 12:30p - 03:30p')
  const expanded = form.filter(line => line !== trailingSchedule)
    .map(line => line.text === 'Synthetic subject 1' ? { ...line, text: 'Conflicting OCR description' } : line)
  const readings = [form, cropped, expanded, [trailingSchedule]]
  const { scanRegistrationPhoto } = load('src/lib/scanner/scanPhoto.ts', {
    './image.ts': { async prepareImage() { return { image: { data: new Uint8Array(4) }, pageWidth: 1762, pageHeight: 2047, x: 0, y: 0, scaleX: 1, scaleY: 1 } } },
    './engine.ts': { async recognize() { return readings.shift() } },
  })
  const result = await scanRegistrationPhoto({}, '2026-000011')
  assert.equal(result.isValid, false)
  assert.equal(result.extracted.subjects.length, 11)
  assert.equal(result.extracted.subjects[0].description.value, 'Synthetic subject 1')
  assert.equal(result.extracted.subjects.at(-1).meetings[0].schedule.value, 'M 12:30p - 3:30p')
  assert.equal(result.extracted.subjects.at(-1).meetings[0].scheduleIssue, 'uncorroborated')
})

test('Units retries recover the three affected rows only from new, complete OCR readings', async () => {
  const year = new Date().getFullYear()
  const lines = referenceFixture(year)
  const unitLine = y => lines.find(line => line.poly[0][0] === 817 && line.poly[0][1] === y)
  const first = lines.flatMap(line => {
    const [x, y] = line.poly[0]
    if (x !== 817) return [line]
    if ([525, 592, 656].includes(y)) return []
    if (y === 880) return [{ ...line, text: '3.00B', score: 0.87 }]
    if (y === 688) return [{ ...line, score: 0.57 }]
    return [line]
  })
  const baseline = validateForm(first, undefined, year)
  const find = (result, code) => result.extracted.subjects.find(row => row.code.value === code)
  assert.equal(find(baseline, 'GE-ELEC14').units.value, '')
  assert.equal(find(baseline, 'ITP311L').units.value, '')
  assert.equal(find(baseline, 'ITP315').units.value, '3.008')
  assert.equal(find(baseline, 'ITP315').units.confidence, 0.87)
  assert.equal(find(baseline, 'ITP315').review.includes('units'), true)

  const wider = [
    ...first.map(line => line.text === 'M 07:30a - 09:00a' ? { ...line, text: 'W 07:30a - 09:00a' } : line),
    { ...unitLine(525), score: 0.93 },
  ]
  const retry = [
    { ...unitLine(656), score: 0.89 },
    { ...unitLine(880), score: 0.91 },
    { ...unitLine(624), text: '9.00' }, // An already usable reading stays as it was.
    { ...unitLine(688), text: '3.00' }, // Conflicts with a readable, low-confidence value.
    { ...unitLine(592), text: '1.008' }, // The scanner still has no usable reading here.
    { ...unitLine(1080), text: '1.00' }, // A fee-area number is outside the retry region.
  ]
  const readings = [lines, first, wider, retry]
  const crops = []
  const { scanRegistrationPhoto } = load('src/lib/scanner/scanPhoto.ts', {
    './image.ts': {
      async prepareImage(_file, options) {
        const pageWidth = 1762
        const pageHeight = 2047
        const x = Math.round((options.horizontal?.[0] ?? 0) * pageWidth)
        const y = Math.round((options.top ?? 0) * pageHeight)
        crops.push({ ...options, x, y })
        return { image: { data: new Uint8Array(4) }, pageWidth, pageHeight, x, y, scaleX: 1, scaleY: 1 }
      },
    },
    './engine.ts': {
      async recognize() {
        const { x, y } = crops.at(-1)
        return readings.shift().map(line => shiftReading(line, -x, -y))
      },
    },
  })
  const result = await scanRegistrationPhoto({}, '2026-000011')
  assert.deepEqual(crops.map(crop => Boolean(crop.horizontal)), [true, false, false, true, true])
  assert.ok(crops[3].top > 0 && crops[3].area < rules.image.defaultArea)
  for (const [code, value, confidence] of [
    ['GE-ELEC14', '3.00', 0.93], ['ITP311L', '1.00', 0.89], ['ITP315', '3.00', 0.91], ['ITP310', '2.00', 0.95],
  ]) {
    const subject = find(result, code)
    assert.equal(subject.units.value, value)
    assert.equal(subject.units.confidence, confidence)
    assert.equal(subject.review.includes('units'), false)
  }
  assert.equal(find(result, 'GE-ELEC14').meetings[0].schedule.value, 'M 7:30a - 9:00a')
  assert.equal(find(result, 'ITP310L').units.value, '')
  assert.equal(find(result, 'ITP310L').review.includes('units'), true)
  assert.equal(find(result, 'ITP312').units.value, '2.00')
  assert.equal(find(result, 'ITP312').units.confidence, 0.57)
  assert.equal(find(result, 'ITP312').review.includes('units'), true)
})

test('keeps focused schedule evidence and requires corroboration before accepting a meeting', async () => {
  const form = referenceFixture(new Date().getFullYear())
  const scheduleLine = y => form.find(line => line.poly[0][0] === 1110 && line.poly[0][1] === y)
  const first = form.flatMap(line => {
    const [x, y] = line.poly[0]
    if (x !== 1110) return [line]
    if ([525, 592, 624].includes(y)) return []
    if (y === 558 || y === 656) return [{ ...line, text: line.text.replace('a -', ' -') }]
    if (y === 880) return [{ ...line, text: 'M 1230p - 330p' }]
    return [line]
  })
  const wider = [
    ...first.map(line => line.text === 'Synthetic subject 1' ? { ...line, text: 'Conflicting OCR description' } : line),
    scheduleLine(592),
  ]
  const focused = [
    scheduleLine(525), // Another subject on the first line of the table.
    scheduleLine(558), // A continuation of that subject.
    { ...scheduleLine(624), text: 'N/A N/A - N/A' },
    { ...scheduleLine(656), score: 0.57 },
    shiftReading(scheduleLine(656), 310, 0), // Outside the Schedule column.
    { ...shiftReading(scheduleLine(656), 0, -16), text: 'W 10:30a - 12:00p' }, // Between rows.
    { ...scheduleLine(688), text: 'U 12:30p - 3:30p' }, // Disagrees with the day and time of the first pass.
    { ...scheduleLine(880), text: 'M 1230p - 330p' },
  ]
  const readings = [form, first, wider, focused]
  const crops = []
  const { scanRegistrationPhoto } = load('src/lib/scanner/scanPhoto.ts', {
    './image.ts': { async prepareImage(_file, options) {
      const pageWidth = 1762
      const pageHeight = 2047
      const x = Math.round((options.horizontal?.[0] ?? 0) * pageWidth)
      const y = Math.round((options.top ?? 0) * pageHeight)
      const scale = 1 / (options.upscale ?? 1)
      crops.push({ ...options, x, y, scale })
      return { image: { data: new Uint8Array(4) }, pageWidth, pageHeight, x, y, scaleX: scale, scaleY: scale }
    } },
    './engine.ts': { async recognize() {
      const { x, y, scale } = crops.at(-1)
      return readings.shift().map(line => ({ ...line, poly: line.poly.map(([px, py]) => [(px - x) / scale, (py - y) / scale]) }))
    } },
  })
  const result = await scanRegistrationPhoto({}, '2026-000011')
  assert.deepEqual(crops.map(crop => Boolean(crop.horizontal)), [true, false, false, true])
  assert.equal(crops[3].upscale, 2)
  assert.ok(crops[3].top > 0 && crops[3].area < rules.image.defaultArea && crops[3].x > 1050)
  const subjects = result.extracted.subjects
  assert.equal(subjects[0].description.value, 'Synthetic subject 1')
  assert.deepEqual(Array.from(subjects[0].meetings, meeting => meeting.schedule.value), ['M 7:30a - 9:00a', 'H 7:30a - 9:00a'])
  assert.equal(subjects[0].meetings[1].scheduleIssue, 'uncorroborated')
  assert.equal(subjects[1].meetings[0].schedule.value, 'S 9:30a - 12:30p')
  assert.equal(subjects[2].meetings[0].scheduleStatus, 'pending')
  assert.ok(subjects[3].meetings[0].review.includes('schedule'))
  assert.equal(subjects[4].meetings[0].schedule.value, 'M 3:30p - 5:30p')
  assert.equal(subjects[4].meetings[0].scheduleIssue, 'conflicting')
  const recovered = subjects.at(-1).meetings[0]
  assert.equal(recovered.schedule.value, 'M 12:30p - 3:30p')
  assert.equal(recovered.review.includes('schedule'), false)
  assert.equal(reviewMeetingSchedule(recovered.schedule.value, recovered.schedule.value).needsConfirmation, false)
})

// Exercise the actual decoder in the pinned SDK bundle without maintaining a second decoder.
test('SDK CTC decoder removes blanks, collapses repeats, and averages selected probabilities', () => {
  const sdk = fs.readFileSync(path.join(__dirname, '../node_modules/@paddleocr/paddleocr-js/dist/index.mjs'), 'utf8')
  const decoder = sdk.match(/^function decodeCTCSample\([\s\S]*?^}/m)?.[0]
  assert.ok(decoder, 'Update the decoder contract test when upgrading PaddleOCR.js.')
  const decode = vm.runInNewContext(decoder + '\ndecodeCTCSample')
  const probabilities = [0.1, 0.8, 0.1, 0.1, 0.7, 0.2, 0.9, 0.05, 0.05, 0.1, 0.9, 0, 0.1, 0.2, 0.7]
  const result = decode(probabilities, 0, 5, 3, ['A', 'B'])
  assert.equal(result.text, 'AAB')
  assert.ok(Math.abs(result.score - 0.8) < 1e-6)
})
