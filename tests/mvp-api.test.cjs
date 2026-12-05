const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const ts = require('typescript')

const first = '00000000-0000-4000-8000-000000000001'
const second = '00000000-0000-4000-8000-000000000002'
const admin = '00000000-0000-4000-8000-000000000003'
const pending = '00000000-0000-4000-8000-000000000004'
const published = '00000000-0000-4000-8000-000000000005'
const draft = '00000000-0000-4000-8000-000000000006'
const validPdf = `${admin}/00000000-0000-4000-8000-000000000007.pdf`
const invalidPdf = `${admin}/00000000-0000-4000-8000-000000000008.pdf`
const originalFetch = global.fetch
const keys = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'OPENROUTER_API_KEY', 'OPENROUTER_MODEL']
const originalSettings = Object.fromEntries(keys.map(key => [key, process.env[key]]))
const subjects = [
  { code: 'TEST101', description: 'First subject', schedule: 'M 9:00a - 10:00a', classroom: 'R1' },
  { code: 'TEST102', description: 'Second subject', schedule: 'M 10:00a - 11:00a', classroom: 'R2' },
]
const tables = {
  users: [first, second, admin, pending].map(id => ({ id, auth_user_id: id, status: 'ACTIVE', role: id === admin ? 'ADMIN' : 'STUDENT' })),
  registration_applications: [first, second, pending].map(id => ({ id, auth_user_id: id, status: id === pending ? 'pending' : 'approved', version: 1, academic: { subjects } })),
  academic_resources: [
    { id: published, title: 'Published PDF', file_path: `${admin}/test.pdf`, resource_type: 'file', status: 'published' },
    { id: draft, title: 'Draft PDF', file_path: `${admin}/draft.pdf`, resource_type: 'file', status: 'draft' },
  ],
  enrollment_guides: [{ id: published, status: 'published', title: 'Published guide' }, { id: draft, status: 'draft', title: 'Draft guide' }],
  announcements: [
    { id: published, status: 'published', title: 'Current notice', published_at: '2025-01-01T00:00:00Z' },
    { id: draft, status: 'draft', title: 'Draft notice', published_at: null },
    { id: '00000000-0000-4000-8000-000000000009', status: 'published', title: 'Future notice', published_at: '2100-01-01T00:00:00Z' },
  ],
  student_schedule_corrections: [],
  reminder_preferences: [],
  push_subscriptions: [],
  reminder_deliveries: [],
}
const calls = []
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

before(() => {
  process.env.SUPABASE_URL = 'https://crzgazzspwarsbjvtfsl.supabase.co'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-local-test-key'
  delete process.env.OPENROUTER_API_KEY
  delete process.env.OPENROUTER_MODEL
  global.fetch = async (input, options) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
    if (url.origin === 'https://openrouter.ai') {
      assert.equal(url.pathname, '/api/v1/chat/completions')
      const body = JSON.parse(options.body)
      assert.doesNotMatch(JSON.stringify(body), /synthetic\.invalid|test@|TEST10|00000000-0000/)
      assert.equal(body.provider.data_collection, 'deny')
      return json({ choices: [{ message: { content: 'A synthetic guided explanation.' } }] })
    }
    assert.equal(url.origin, process.env.SUPABASE_URL, 'Tests cannot reach an external service.')
    const headers = new Headers(options?.headers)
    const method = options?.method || 'GET'
    calls.push({ path: url.pathname, method, search: url.searchParams })
    if (url.pathname === '/auth/v1/user') {
      const id = headers.get('authorization')?.replace('Bearer ', '')
      return tables.users.some(row => row.id === id) ? json({ id, email_confirmed_at: '2026-01-01', email: 'test@synthetic.invalid' }) : json({}, 401)
    }
    if (url.pathname.startsWith('/storage/v1/object/sign/academic-resources/'))
      return json({ signedURL: '/object/sign/academic-resources/synthetic?token=synthetic' })
    if (url.pathname.endsWith(validPdf) || url.pathname.endsWith(invalidPdf))
      return new Response(url.pathname.endsWith(validPdf) ? '%PDF-1.7' : 'not a PDF', {
        headers: { 'Content-Type': 'application/pdf' },
      })
    if (url.pathname === '/storage/v1/object/academic-resources' && method === 'DELETE') {
      assert.deepEqual(JSON.parse(options.body).prefixes, [validPdf])
      return json([])
    }
    if (url.pathname === '/rest/v1/rpc/consume_assistant_request') {
      assert.equal(JSON.parse(options.body).p_user, first)
      return json(true)
    }
    const rowset = tables[url.pathname.split('/').at(-1)]
    assert.ok(rowset, `Unexpected fixture endpoint ${url.pathname}`)
    const matches = row => [...url.searchParams].every(([key, value]) => {
      const actual = key.split('.').reduce((parent, segment) => parent?.[segment], row)
      if (value.startsWith('eq.')) return String(actual) === value.slice(3)
      if (value.startsWith('lt.')) return actual != null && String(actual) < value.slice(3)
      if (value.startsWith('in.(')) return value.slice(4, -1).split(',').includes(String(actual))
      return true
    })
    if (method === 'POST') {
      const row = JSON.parse(options.body)
      if (url.pathname.endsWith('/reminder_preferences') && headers.get('prefer')?.includes('resolution=merge-duplicates')) {
        const existing = rowset.find(preference => preference.user_id === row.user_id)
        if (existing) {
          Object.assign(existing, row)
          return json([existing], 201)
        }
      }
      if (url.pathname.endsWith('/reminder_deliveries') &&
        rowset.some(existing => existing.subscription_id === row.subscription_id && existing.class_key === row.class_key))
        return json({ code: '23505', message: 'Fixture duplicate' }, 409)
      row.id ||= `00000000-0000-4000-8000-${String(90 + rowset.length).padStart(12, '0')}`
      rowset.push(row)
      return json([row], 201)
    }
    if (method === 'PATCH') {
      for (const row of rowset.filter(matches)) Object.assign(row, JSON.parse(options.body))
    }
    let rows = rowset.filter(matches)
    if (method === 'DELETE') {
      for (const row of rows) rowset.splice(rowset.indexOf(row), 1)
    }
    const visibility = url.searchParams.get('or')?.match(/^\(published_at\.is\.null,published_at\.lte\.(.+)\)$/)
    if (visibility) rows = rows.filter(row => !row.published_at || Date.parse(row.published_at) <= Date.parse(visibility[1]))
    const columns = url.searchParams.get('select')
    if (columns && columns !== '*') rows = rows.map(row => columns.includes('users!inner') ? row :
      Object.fromEntries(columns.split(',').map(column => [column, row[column]])))
    return json(rows)
  }
})

after(() => {
  global.fetch = originalFetch
  for (const [key, value] of Object.entries(originalSettings)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

async function request(route, id, body, url = '/') {
  const { default: handler } = await import(`../api/${route}.ts`)
  const response = { setHeader() {}, end(value) { this.body = JSON.parse(value) } }
  await handler({ method: body ? 'POST' : 'GET', url, body, headers: {
    ...(id ? { authorization: `Bearer ${id}` } : {}), 'content-type': 'application/json',
  } }, response)
  return response
}

test('resources protect drafts, sign published downloads and validate administrator links', async () => {
  assert.equal((await request('resources', null)).statusCode, 401)
  assert.equal((await request('resources', pending)).statusCode, 403)
  assert.deepEqual((await request('resources', first)).body.resources.map(row => row.id), [published])
  assert.equal((await request('resources', first, { action: 'download', id: draft })).statusCode, 404)
  const signed = await request('resources', first, { action: 'download', id: published })
  assert.equal(signed.statusCode, 200)
  assert.match(signed.body.url, /token=synthetic/)
  const link = { action: 'save', title: 'Official link', category: 'Guide', resource_type: 'link', status: 'published', external_url: 'https://example.invalid/guide' }
  assert.equal((await request('resources', first, link)).statusCode, 403)
  assert.equal((await request('resources', admin, { ...link, external_url: 'javascript:alert(1)' })).statusCode, 400)
  assert.equal((await request('resources', admin, link)).statusCode, 200)
  assert.equal(tables.academic_resources.at(-1).created_by, admin)
})

test('resource file publication checks the document header and deletion protects against stale edits', async () => {
  const file = { action: 'save', title: 'Synthetic upload', category: 'Guide', resource_type: 'file', status: 'draft' }
  assert.equal((await request('resources', admin, { ...file, uploadPath: invalidPdf })).statusCode, 400)
  const saved = await request('resources', admin, { ...file, uploadPath: validPdf })
  assert.equal(saved.statusCode, 200)
  const { id, updated_at } = saved.body.resource
  const deletion = { action: 'delete', id, updated_at }
  assert.equal((await request('resources', first, deletion)).statusCode, 403)
  assert.equal((await request('resources', admin, { ...deletion, updated_at: 'stale' })).statusCode, 409)
  assert.equal((await request('resources', admin, deletion)).statusCode, 200)
  assert.ok(!tables.academic_resources.some(resource => resource.id === id && resource.file_path === validPdf))
  assert.ok(calls.some(call => call.path === '/storage/v1/object/academic-resources' && call.method === 'DELETE'))
})

test('enrollment filters drafts and accepts published guides only from administrators', async () => {
  assert.deepEqual((await request('enrollment', first)).body.guides.map(row => row.id), [published])
  const guide = { academic_term: 'Synthetic term', title: 'Term guide', instructions: 'Read the procedure.', status: 'published' }
  assert.equal((await request('enrollment', first, guide)).statusCode, 403)
  assert.equal((await request('enrollment', admin, guide)).statusCode, 200)
  assert.equal(tables.enrollment_guides.at(-1).updated_by, admin)
})

test('schedule validates times, requires overlap acknowledgement and isolates corrections', async () => {
  const correction = { index: 0, revision: 0, classroom: 'R3', schedule: 'M 10:30a - 11:30a' }
  assert.equal((await request('schedule', first, { ...correction, schedule: 'M 12:00p - 11:00a' })).statusCode, 400)
  const conflict = await request('schedule', first, correction)
  assert.equal(conflict.statusCode, 409)
  assert.match(conflict.body.error, /TEST102/)
  assert.equal(tables.student_schedule_corrections.length, 0)
  const saved = await request('schedule', first, { ...correction, acknowledgeOverlap: true })
  assert.equal(saved.statusCode, 200)
  assert.equal(saved.body.corrections[0].overlapAcknowledged, true)
  assert.equal(subjects[0].schedule, 'M 9:00a - 10:00a')
  assert.deepEqual((await request('schedule', second)).body.corrections, {})
  assert.equal((await request('schedule', first, { ...correction, reset: true })).statusCode, 409)
})

test('assistant fallback is approved-student only and accepts catalog topics', async () => {
  assert.equal((await request('assistant', pending, { topic: 'dashboard' })).statusCode, 403)
  assert.equal((await request('assistant', admin, { topic: 'dashboard' })).statusCode, 403)
  assert.equal((await request('assistant', first, { topic: 'unknown' })).statusCode, 400)
  const response = await request('assistant', first, { topic: 'schedule' })
  assert.equal(response.body.source, 'guide')
  assert.match(response.body.answer, /acknowledge/)
  process.env.OPENROUTER_API_KEY = 'synthetic-provider-key'
  process.env.OPENROUTER_MODEL = 'synthetic-model'
  try {
    const generated = await request('assistant', first, { topic: 'schedule' })
    assert.deepEqual(generated.body, { answer: 'A synthetic guided explanation.', source: 'ai' })
  } finally {
    delete process.env.OPENROUTER_API_KEY
    delete process.env.OPENROUTER_MODEL
  }
})

test('announcement student feed excludes drafts and future notices and requests priority order', async () => {
  assert.equal((await request('announcements', pending)).statusCode, 403)
  const result = await request('announcements', first)
  assert.equal(result.statusCode, 200)
  assert.deepEqual(result.body.announcements.map(row => row.title), ['Current notice'])
  assert.match(calls.findLast(call => call.path.endsWith('/announcements')).search.get('order'), /^priority_rank\.desc/)
  assert.equal((await request('announcements', admin)).body.announcements.length, 3)
})

test('in-app reminder settings are private and push providers are restricted', async () => {
  assert.equal((await request('reminders', pending)).statusCode, 403)
  assert.equal((await request('reminders', first, { action: 'preferences', inApp: true, leadMinutes: 7 })).statusCode, 400)
  assert.equal((await request('reminders', first, { action: 'preferences', inApp: true, leadMinutes: 30 })).statusCode, 200)
  const enabled = await request('reminders', first)
  assert.equal(enabled.body.inApp, true)
  assert.equal(enabled.body.leadMinutes, 30)
  assert.equal((await request('reminders', second)).body.inApp, false)
  assert.equal((await request('reminders', first, { action: 'preferences', inApp: false, leadMinutes: 10 })).statusCode, 200)
  const disabled = await request('reminders', first)
  assert.equal(disabled.body.inApp, false)
  assert.equal(disabled.body.leadMinutes, 10)
  assert.equal(tables.reminder_preferences.filter(row => row.user_id === first).length, 1)
  assert.equal((await request('reminders', first, { action: 'unsubscribe', endpoint: 'https://localhost/internal' })).statusCode, 400)
  assert.ok(calls.every(call => !call.path.includes('localhost')))
})

test('the reminder function declares web-push as a traceable dependency and starts without scheduler settings', async () => {
  const path = require.resolve('../api/reminder-job.ts')
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.ESNext)
  assert.ok(source.statements.some(statement => ts.isImportDeclaration(statement) &&
    ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text === 'web-push' &&
    statement.importClause?.name && !statement.importClause.isTypeOnly))
  const secret = process.env.ICS_CRON_SECRET
  delete process.env.ICS_CRON_SECRET
  try {
    const response = await request('reminder-job', null)
    assert.equal(response.statusCode, 503)
    assert.deepEqual(response.body, { error: 'Scheduled reminders are unavailable.' })
  } finally {
    if (secret !== undefined) process.env.ICS_CRON_SECRET = secret
  }
})

test('upcoming classes use corrected Manila weekdays across midnight and omit past or pending slots', async () => {
  const { upcomingMeetings } = await import('../src/lib/studentSchedule.ts')
  const source = [{ ...subjects[0], schedule: 'S 11:30p - 11:45p; N/A' }]
  const corrections = { 0: { schedule: `${source[0].schedule}; U 12:10a - 1:00a`, classroom: 'R1; N/A; R3' } }
  const now = Date.parse('2026-12-05T15:55:00Z') // Saturday 11:55 p.m. in Manila
  const next = upcomingMeetings(source, corrections, now)[0]
  assert.deepEqual(next.days, ['U'])
  assert.equal(next.timestamp, Date.parse('2026-12-05T16:10:00Z'))
  assert.equal(next.timestamp - now, 15 * 60000)
  assert.equal(next.classroom, 'R3')
  assert.equal(source[0].schedule, 'S 11:30p - 11:45p; N/A')
})

test('authenticated cron sends one generic push per eligible occurrence', async () => {
  const settings = {
    ICS_CRON_SECRET: 'synthetic-scheduler-key-long-enough-for-test',
    VAPID_PUBLIC_KEY: 'synthetic-public-key', VAPID_PRIVATE_KEY: 'synthetic-private-key',
    VAPID_SUBJECT: 'mailto:synthetic@example.invalid',
  }
  const original = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]))
  const webPush = require('web-push')
  const send = webPush.sendNotification
  const dateNow = Date.now
  const delivered = []
  Object.assign(process.env, settings)
  Date.now = () => Date.parse('2026-12-07T00:50:00Z')
  webPush.sendNotification = async (subscription, payload, options) => {
    delivered.push({ subscription, payload: JSON.parse(payload), options })
  }
  tables.push_subscriptions.push({
    id: published, user_id: second, endpoint: 'https://fcm.googleapis.com/synthetic', p256dh: 'synthetic', auth: 'synthetic',
    users: { auth_user_id: second, role: 'STUDENT', status: 'ACTIVE' },
  })
  try {
    assert.equal((await request('reminder-job', 'wrong-key', {})).statusCode, 401)
    assert.equal((await request('reminder-job', settings.ICS_CRON_SECRET)).statusCode, 401)
    const result = await request('reminder-job', settings.ICS_CRON_SECRET, {})
    assert.equal(result.statusCode, 200)
    assert.deepEqual(result.body, { attempted: 1, delivered: 1, scannedAll: true })
    assert.equal(delivered[0].payload.body, 'You have a class starting soon. Open My Schedule for the details.')
    assert.equal(delivered[0].options.TTL, 300)
    assert.equal((await request('reminder-job', settings.ICS_CRON_SECRET, {})).body.delivered, 0)
    assert.equal(delivered.length, 1)
  } finally {
    Date.now = dateNow
    webPush.sendNotification = send
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})
