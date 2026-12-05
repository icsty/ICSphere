const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const path = require('node:path')
const { renderToStaticMarkup } = require('react-dom/server')
const { createElement } = require('react')


function load(file, globals = {}) {
  const resolvedFile = path.resolve(file)
  const code = ts.transpileModule(fs.readFileSync(resolvedFile, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText

  const exported = {}

  function localRequire(name) {
    if (name === '../lib/supabase') return { supabase: null }
    if (name.startsWith('.')) {
      const target = path.resolve(
        path.dirname(resolvedFile),
        name.replace(/\.js$/, '.ts')
      )

      const source = [
        target,
        `${target}.tsx`,
        `${target}.ts`,
      ].find(candidate => fs.existsSync(candidate))

      if (source) return load(source, globals)
    }

    return require(name)
  }

  vm.runInNewContext(code, {
    exports: exported,
    require: localRequire,
    ...globals,
  })

  return exported
}


const { resolveScreen, readRoute } = load('src/lib/navigation.ts')
const { default: LandingPage } = load('src/pages/LandingPage.tsx')
const { StudentScreen } = load('src/pages/StudentScreens.tsx')
const { ApplicantLayout } = load('src/components/ApplicantLayout.tsx')
const { Onboarding, Verification } = load('src/pages/ApplicantScreens.tsx')
const { default: RegistrationScanResults } = load('src/pages/RegistrationScanResults.tsx')
const { default: RegistrationReviewEditor } = load('src/pages/RegistrationReviewEditor.tsx')
const { default: RecordedMeetings } = load('src/components/RecordedMeetings.tsx')
const { default: ApprovedProfile } = load('src/pages/ApprovedProfile.tsx')
const auth = { session: null, loading: false, action: null, configured: true, message: '', signIn() {}, signOut() {} }

test('all academic routes remain restricted to signed-in but unverified users', () => {
  for (const path of ['/dashboard', '/schedule', '/announcements', '/enrollment', '/resources', '/profile']) {
    assert.equal(resolveScreen(path, false, true).access, 'restricted')
    assert.equal(resolveScreen(path, false, false).access, 'signin')
  }
})

test('trusted approval unlocks student routes while administrator review requires an administrator', () => {
  assert.equal(resolveScreen('/dashboard', false, true, true, false).access, 'screen')
  assert.equal(resolveScreen('/admin/registrations', false, true, true, false).access, 'restricted')
  assert.equal(resolveScreen('/admin/registrations', false, true, false, true).access, 'screen')
  assert.equal(resolveScreen('/admin/registrations', true, false).access, 'signin')
})

test('saved application states expose the corresponding action without inventing approval', () => {
  for (const status of ['pending','approved','rejected','deactivated']) {
    const registration={data:{application:{status,personal:{studentNumber:'2020-000001'},submitted_at:'2026-01-01',review_reason:status==='rejected' ? 'Provide a readable official form.':null}},loading:false,error:'',refresh(){}}
    const html=renderToStaticMarkup(createElement(Verification,{preview:false,auth,registration}))
    assert.match(html,new RegExp(`registration-status--${status}`))
    assert.doesNotMatch(html, /Refresh status|Retry connection/)
    assert.equal(/href="\/dashboard"/.test(html),status==='approved')
    assert.equal(/href="\/onboarding"/.test(html),status==='rejected')
    if(status==='rejected')assert.match(html,/Provide a readable official form/)
  }
})

test('previews are development-only, including guessed URLs in production', () => {
  assert.equal(resolveScreen('/preview/dashboard', false, true).access, 'missing')
  assert.equal(resolveScreen('/preview/dashboard', false, false).access, 'missing')
  assert.equal(resolveScreen('/preview/dashboard', true, false).access, 'screen')
  assert.equal(resolveScreen('/preview/unknown', true, false).access, 'missing')
})

test('onboarding and verification require sign-in outside previews', () => {
  for (const path of ['/onboarding', '/verification']) {
    assert.equal(resolveScreen(path, false, false).access, 'signin')
    assert.equal(resolveScreen(path, false, true).access, 'screen')
  }
})

test('student applicant screens render without navigation tabs and keep sign-out', () => {
  const signedIn = { ...auth, session: { user: { email: '2020-000001@rtu.edu.ph' } } }
  for (const path of ['/onboarding', '/verification']) {
    const html = renderToStaticMarkup(createElement(ApplicantLayout, { auth: signedIn, path, preview: false }, createElement(StudentScreen, { path, auth: signedIn, preview: false })))
    assert.match(html, /Sign out/)
    assert.doesNotMatch(html, /<nav|workspace-sidebar/)
  }
})

test('clean pathname routes support direct links and trailing slashes', () => {
  assert.equal(readRoute('/'), '/')
  assert.equal(readRoute('/schedule/'), '/schedule')
  assert.equal(readRoute('/preview/dashboard'), '/preview/dashboard')
  assert.equal(readRoute('/unknown'), '/unknown')
})

test('student registration blocks accounts outside the supplied institutional email format', () => {
  const html = renderToStaticMarkup(createElement(Onboarding, {
    auth: { ...auth, session: { user: { email: 'student@example.com' } } }, preview: false,
  }))
  assert.match(html, /Use your RTU student account/)
  assert.doesNotMatch(html, /registration-panel|Scan your registration form|Opening the scanner/)
})

test('institutional accounts open the scanner without a personal-details step', () => {
  const html = renderToStaticMarkup(createElement(Onboarding, {
    auth: { ...auth, session: { user: { email: '2020-000001@rtu.edu.ph' } } }, preview: false,
  }))
  assert.match(html, /<h1>Scan your registration form<\/h1>/)
  assert.match(html, /Opening the scanner/)
  assert.doesNotMatch(html, /<form|registration-steps|Personal details|Google account|<dt>Program<\/dt>|BSINFOTECH|Continue to scanner|Application submitted|Application approved/)
})

function renderScanReview(overrides = {}, scheduleStatus = 'pending', submission, expectedNumber = '2026-000011') {
  const field = (value, rawText = value) => ({ value, rawText, confidence: 0.95 })
  const subject = {
    code: field('TEST101'), description: field('Recovered subject description', 'Recoveredsubject description'),
    units: field('3.00'), section: field('ICS-01-501A'), review: [],
    meetings: [{
      schedule: field('N/A', 'N/A - N/A - N/A'), scheduleReadings: [field('N/A', 'N/A - N/A - N/A')],
      classroom: field('N/A'), day: null, scheduleStatus, classroomStatus: 'unassigned',
      scheduleIssue: scheduleStatus === 'review' ? 'conflicting' : null,
      review: scheduleStatus === 'review' ? ['schedule'] : [],
    }],
  }
  const checks = ['university', 'form', 'program', 'identity', 'name', 'term', 'printed-units', 'course-number', 'units', 'ocr']
    .map(id => ({ id, passed: true, reason: 'Check passed.' }))
    .concat({ id: 'labels', passed: false, reason: 'Check missing registration fields.' })
  const result = {
    isValid: true, confidence: 0.95, checks, extracted: { subjects: [subject], studentNumber: field(expectedNumber) },
    failureReasons: ['Check missing registration fields.'], unassignedRows: 0, unassignedMeetingReadings: [], tableArtifactReadings: [], ...overrides,
  }
  return renderToStaticMarkup(createElement(RegistrationScanResults, { result, file: {}, onReset() {}, submission, expectedNumber }))
}

test('valid pending and unassigned statuses and a recovered description render without review warnings', () => {
  const html = renderScanReview()
  assert.match(html, /Scan completed/)
  assert.match(html, /<h4>Recovered subject description<\/h4>/)
  assert.match(html, /Schedule Pending/)
  assert.match(html, /Classroom Unassigned/)
  assert.doesNotMatch(html, /badge--warning|scanner-review-note|scanner-warnings|Some rows could not be assigned/)
})

test('a genuinely unresolved row or conflicting schedule keeps its review indicator', () => {
  const row = renderScanReview({ unassignedRows: 1 })
  assert.match(row, /badge--warning/)
  assert.match(row, /Some rows could not be assigned to a subject/)
  const schedule = renderScanReview({}, 'review')
  assert.match(schedule, /badge--warning/)
  assert.match(schedule, /Schedule readings disagree/)
  assert.match(schedule, /Classroom Unassigned/)
  assert.doesNotMatch(schedule, /Check classroom against the form/)
})

test('administrator review displays the schedule candidate and its unassigned classroom within one meeting', () => {
  const field = (value, rawText = value, pass = 1) => ({ value, rawText, confidence: 0.95, pass })
  const monday = field('M 7:30a - 9:00a', 'M0730a:09:00a')
  const thursday = field('H 7:30a - 9:00a', 'H0730a-09:00a')
  const room = field('N/A')
  const subject = {
    code: field('GE-ELEC14'), description: field('Synthetic elective'), units: field('3.00'), section: field('ICS-01-501A'), review: [],
    meetings: [
      { scheduleReadings: [monday, { ...monday, pass: 2 }], classroomReadings: [field('E403')] },
      { scheduleIssue: 'uncorroborated', scheduleReadings: [thursday, field('H07303-09:00a', 'H07303-09:00a', 2)], classroomReadings: [room] },
    ],
  }
  const draft = {
    corStudentNumber: '2026-000011', corProgramCode: 'BSINFOTECH',
    academic: { schoolYearSemester: '2026-1S', courseNumber: 'ICS-01', section: 'ICS-01-501A', totalUnits: '3.00',
      subjects: [{ code: 'GE-ELEC14', description: 'Synthetic elective', units: '3.00', section: 'ICS-01-501A', sourceIndex: 0, meetings: [
        { id: 'first', sourceIndex: 0, schedule: monday.value, classroom: 'E403',
          needsReview: { schedule: false, classroom: false }, verified: { schedule: false, classroom: false } },
        { id: 'second', sourceIndex: 1, schedule: '', classroom: 'N/A',
          needsReview: { schedule: true, classroom: false }, verified: { schedule: false, classroom: false } },
      ] }],
    },
  }
  const scan = { extracted: { subjects: [subject] }, unassignedRows: 0, unassignedMeetingReadings: [] }
  const html = renderToStaticMarkup(createElement(RegistrationReviewEditor, { draft, scan, onChange() {} }))
  assert.match(html, /Meeting 1.*value="M 7:30a - 9:00a".*value="E403".*M0730a:09:00a · Passes 1, 2.*Meeting 2/s)
  assert.match(html, /Meeting 2.*Use H 7:30a - 9:00a from the form.*Classroom Unassigned.*H07303-09:00a/s)
  assert.doesNotMatch(html, /E403; N\/A/)

  draft.academic.subjects[0].meetings.pop()
  const removed = renderToStaticMarkup(createElement(RegistrationReviewEditor, { draft, scan, onChange() {} }))
  assert.match(removed, /Readings for removed meetings.*H07303-09:00a/s)
})

test('saved meeting display labels independent N/A fields and preserves ambiguous legacy values', () => {
  const html = renderToStaticMarkup(createElement(RecordedMeetings, { subject: {
    schedule: 'M 7:30a - 9:00a; N/A', classroom: 'E403; N/A',
  } }))
  assert.match(html, /M 7:30a - 9:00a.*E403.*Schedule Pending.*Classroom Unassigned/s)
  const legacy = renderToStaticMarkup(createElement(RecordedMeetings, { subject: {
    schedule: 'M 7:30a - 9:00a', classroom: 'E403; N/A',
  } }))
  assert.match(legacy, /As recorded.*E403; N\/A/s)
})

test('registration confirmation receives split name fields and keeps the raw OCR name available', () => {
  const html = renderScanReview({ extracted: {
    subjects: [], studentName: { value: 'CUNANAN, JADE ALLOSADA', rawText: 'CUNANAN, JADEALLOSADA', confidence: 0.96 },
    studentNumber: { value: '2026-000011', rawText: '2026-000011', confidence: 0.99 },
  } }, 'pending', {
    email: '2026-000011@rtu.edu.ph', token: 'synthetic', eligible: true, previousApplication: null,
    onConfirmed() {}, onLockChange() {},
  })
  assert.match(html, /Last name<input[^>]*value="Cunanan"/)
  assert.match(html, /Given name\(s\)<input[^>]*value="Jade"/)
  assert.match(html, /Middle name \(optional\)<input[^>]*value="Allosada"/)
  assert.match(html, /Suffix \(optional\)<input[^>]*value=""/)
  assert.match(html, /CUNANAN, JADEALLOSADA/)
  assert.match(html, /These name fields match my registration form/)
})

test('submission requires the original RTU form, BSIT and matching identity checks', () => {
  const submission = {
    email: '2026-000011@rtu.edu.ph', token: 'synthetic', eligible: true, previousApplication: null,
    onConfirmed() {}, onLockChange() {},
  }
  const criticalChecks = ['university', 'form', 'program', 'identity']
  for (const failed of criticalChecks) {
    const checks = criticalChecks.map(id => ({ id, passed: id !== failed, reason: `Synthetic ${id} result` }))
    const html = renderScanReview({ checks }, 'pending', submission)
    assert.match(html, /Scan another photo showing the RTU form title/)
    assert.doesNotMatch(html, />Submit for review<|These name fields match my registration form/)
  }
  const mismatch = renderScanReview({ extracted: { subjects: [], studentNumber: { value: '2026-000012' } } }, 'pending', submission)
  assert.doesNotMatch(mismatch, />Submit for review</)
  const unreadableSchedule = renderScanReview({ isValid: false }, 'review', submission)
  assert.match(unreadableSchedule, />Submit for review</)
})
test('navigation uses browser history and emits route updates without fragments', () => {
  const calls = []
  const events = []
  const { navigate } = load('src/lib/navigation.ts', {
    window: {
      history: {
        state: null,
        pushState: (_state, _title, path) => calls.push(['push', path]),
        replaceState: (_state, _title, path) => calls.push(['replace', path]),
      },
      dispatchEvent: event => events.push(event.type),
    },
    PopStateEvent: class { constructor(type) { this.type = type } },
  })
  navigate('/preview/dashboard')
  navigate('/onboarding', true)
  navigate('/', true)
  assert.deepEqual(calls, [['push', '/preview/dashboard'], ['replace', '/onboarding'], ['replace', '/']])
  assert.deepEqual(events, ['popstate', 'popstate', 'popstate'])
})

test('landing and student screen links contain no fragments', () => {
  const landing = renderToStaticMarkup(createElement(LandingPage, { auth }))
  assert.doesNotMatch(landing, /href="[^"]*#/)
  for (const path of ['/onboarding', '/verification', '/dashboard']) {
    const html = renderToStaticMarkup(createElement(StudentScreen, { path, auth, preview: true }))
    assert.doesNotMatch(html, /href="[^"]*#/)
  }
})

function findElement(node, predicate) {
  if (!node || typeof node !== 'object') return null
  if (predicate(node)) return node
  const children = node.props?.children
  for (const child of Array.isArray(children) ? children.flat(Infinity) : [children]) {
    const match = findElement(child, predicate)
    if (match) return match
  }
  return null
}

test('Continue with Google calls sign-in directly rather than using a scroll anchor', () => {
  let calls = 0
  const tree = LandingPage({ auth: { ...auth, signIn() { calls++ } } })
  const cta = findElement(tree, node => node.props?.children === 'Continue with Google')
  assert.equal(cta.type, 'button')
  assert.equal(cta.props.href, undefined)
  cta.props.onClick()
  assert.equal(calls, 1)
})

test('theme buttons expose the selected preference and call the shared controller', () => {
  const changes = []
  const { ThemeSelect } = load('src/components/ThemeSelect.tsx', {
    require(name) {
      if (name === 'react') return { useSyncExternalStore: () => 'dark' }
      return require(name)
    },
    window: { icsphereTheme: { setPreference: value => changes.push(value) } },
  })
  const tree = ThemeSelect()
  assert.equal(tree.props.role, 'group')
  for (const value of ['light', 'dark', 'system']) {
    const label = `${value[0].toUpperCase()}${value.slice(1)} theme`
    const button = findElement(tree, node => node.props?.['aria-label'] === label)
    assert.equal(button.type, 'button')
    assert.equal(button.props.children, label.replace(' theme', ''))
    assert.equal(button.props['aria-pressed'], value === 'dark')
    button.props.onClick()
  }
  assert.deepEqual(changes, ['light', 'dark', 'system'])
})

test('editorial landing exposes all four tools without tabs or hidden panels', () => {
  const html = renderToStaticMarkup(createElement(LandingPage, { auth }));
  for (const title of ['My Schedule', 'Announcements', 'Enrollment Information', 'Academic Resources']) assert.ok(html.includes(title));
  assert.doesNotMatch(html, /role="tab(?:list|panel)?"/);
  assert.match(html, /An administrator must review your application/);
});

test('closing sign-in calls OAuth directly', () => {
  let calls = 0;
  const tree = LandingPage({ auth: { ...auth, signIn() { calls++; } } });
  const closing = findElement(tree, node => node.props?.className === 'editorial-closing');
  const button = findElement(closing, node => node.type === 'button');
  button.props.onClick();
  assert.equal(calls, 1);
});

test('all primary screens render meaningful headings and no demo academic records', () => {
  for (const path of ['/onboarding', '/verification', '/dashboard', '/schedule', '/announcements', '/enrollment', '/resources']) {
    const html = renderToStaticMarkup(createElement(StudentScreen, { path, auth, preview: true }))
    assert.match(html, /<h1/)
    assert.doesNotMatch(html, /Application approved|Pending administrator review|CS101/)
  }
})

const approvedApplication = {
  id: 'synthetic-registration', version: 2, status: 'approved',
  personal: { firstName: 'Ana', middleName: 'Santos', lastName: 'Dela Cruz', suffix: 'Jr.', studentNumber: '2020-000001' },
  academic: { schoolYearSemester: '2026-1S', section: 'ICS-01-101A', courseNumber: 'ICS-01', totalUnits: '3.00', subjects: [{ code: 'TEST101' }] },
  original: { programCode: 'BSINFOTECH' }, submitted_at: '2026-10-12T12:00:00Z', reviewed_at: '2026-10-13T14:15:00Z',
  document_path: 'private/student-original.jpeg',
}

test('approved profiles show saved account and COR metadata with the same dates as verification', () => {
  const email = '2020-000001@rtu.edu.ph'
  const html = renderToStaticMarkup(createElement(ApprovedProfile, {
    application: approvedApplication, email, token: 'synthetic-only-token', preferredName: 'Ani', refresh() {},
  }))
  const registration = { data: { application: approvedApplication }, loading: false, error: '', refresh() {} }
  const status = renderToStaticMarkup(createElement(Verification, { auth, preview: false, registration }))
  for (const text of ['Ana Santos Dela Cruz Jr.', 'Active student account', 'Bachelor of Science in Information Technology', '2026-1S', 'ICS-01-101A', '3.00', email, 'Verified', 'Ani', 'Edit profile', 'View submitted document']) {
    assert.ok(html.includes(text), text)
  }
  for (const [label, value] of [['Submitted', approvedApplication.submitted_at], ['Approved on', approvedApplication.reviewed_at]]) {
    const field = `<dt>${label}</dt><dd>${new Date(value).toLocaleString()}</dd>`
    assert.ok(html.includes(field), label)
    assert.ok(status.includes(field), label)
  }
  assert.match(html, /profile-avatar[^>]+>AD</)
  assert.match(html, /href="\/schedule"/)
  assert.match(html, /href="\/verification"/)
  assert.doesNotMatch(html, /TEST101|private\/student-original|synthetic-only-token|Year level|Enrollment status/)
  assert.equal((html.match(/<input\b/g) || []).length, 2)
  assert.match(html, /<input[^>]*type="file"/)
  assert.match(html, /<input[^>]*id="preferred-name"/)
})

test('legacy profiles recognize saved program evidence and label missing COR values', () => {
  const application = {
    ...approvedApplication,
    personal: { firstName: 'Ana', lastName: 'Dela Cruz', middleName: '   ' },
    academic: { schoolYearSemester: '2025-2S' },
    original: { programField: 'BSINFOTECH: Bachelor of Science in Information Technology' },
    reviewed_at: null,
  }
  function render(record) {
    return renderToStaticMarkup(createElement(ApprovedProfile, { application: record }))
  }
  const html = render(application)
  assert.match(html, /<dt>Program<\/dt><dd>Bachelor of Science in Information Technology<\/dd>/)
  assert.match(html, /<dt>School year \/ semester<\/dt><dd>2025-2S<\/dd>/)
  for (const label of ['Total units', 'Course number', 'Approved on', 'RTU Google email']) {
    assert.ok(html.includes(`<dt>${label}</dt><dd>Not recorded</dd>`), label)
  }
  assert.doesNotMatch(html, /Middle name|Suffix|Invalid Date/)
  const unknown = render({ ...application, original: { programField: 'BSINFOTECH-OTHER' } })
  assert.match(unknown, /<dt>Program<\/dt><dd>Not recorded<\/dd>/)
})

test('profile previews stay empty even when account values are supplied', () => {
  const html = renderToStaticMarkup(createElement(ApprovedProfile, {
    preview: true, application: approvedApplication, email: 'signed-in@rtu.edu.ph', token: 'signed-in-token', preferredName: 'Private name',
  }))
  assert.match(html, /<h1>My profile<\/h1>/)
  assert.match(html, /href="\/preview\/schedule"/)
  assert.match(html, /href="\/preview\/verification"/)
  assert.doesNotMatch(html, /Dela Cruz|signed-in@|Private name|ICS-01|registration-status--approved|Edit profile|View submitted document/)
})

test('verification does not claim an application was submitted', () => {
  const html = renderToStaticMarkup(createElement(StudentScreen, { path: '/verification', auth, preview: true }))
  assert.match(html, /No application submitted/)
  assert.match(html, /registration has not been submitted/)
})
