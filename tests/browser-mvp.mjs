// Headless browser workflow with synthetic API data. Never connects to live Supabase.
import assert from 'node:assert/strict'

const origin = process.env.ICS_TEST_ORIGIN || 'http://127.0.0.1:5179'
const pages = await (await fetch('http://127.0.0.1:9228/json')).json()
const socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true })
  socket.addEventListener('error', reject, { once: true })
})
let sequence = 0
const waiting = new Map()
const workerRegistrations = new Map()
socket.addEventListener('message', event => {
  const message = JSON.parse(event.data)
  if (message.method === 'ServiceWorker.workerRegistrationUpdated') {
    for (const registration of message.params.registrations) {
      if (registration.isDeleted) workerRegistrations.delete(registration.scopeURL)
      else workerRegistrations.set(registration.scopeURL, registration.registrationId)
    }
  }
  const entry = waiting.get(message.id)
  if (entry) {
    waiting.delete(message.id)
    if (message.error) entry.reject(new Error(message.error.message))
    else entry.resolve(message.result)
  }
})
function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++sequence
    waiting.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
}
async function evaluate(expression) {
  const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
  return result.result.value
}
async function until(expression) {
  for (let i = 0; i < 120; i++) {
    if (await evaluate(`(async () => Boolean(${expression}))()`)) return
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error(`Timed out: ${expression}`)
}
const click = label => evaluate(`Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === ${JSON.stringify(label)}).click()`)
const show = screen => evaluate(`window.mvpFixture.show(${JSON.stringify(screen)})`)
const write = (selector, value) => evaluate(`window.mvpFixture.write(${JSON.stringify(selector)}, ${JSON.stringify(value)})`)

try {
  await call('Page.enable')
  await call('Page.bringToFront')
  await call('Emulation.setFocusEmulationEnabled', { enabled: true })
  await call('Network.enable')
  await call('Network.setBlockedURLs', { urls: ['https://drive.google.com/*'] })
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  await call('Emulation.setTimezoneOverride', { timezoneId: 'America/Los_Angeles' })
  await call('Page.navigate', { url: `${origin}/preview/resources` })
  await until('document.querySelector("h1")?.textContent === "Academic resources" && !document.getElementById("boot-splash")')
  await evaluate(`(async () => {
    const dependency = (name) => performance.getEntriesByType('resource').map(item => item.name).find(url => new URL(url).pathname.endsWith('/' + name));
    const reactModule = await import(dependency('react.js'));
    const react = reactModule.default || reactModule;
    const domModule = await import(dependency('react-dom_client.js'));
    const { createRoot } = domModule.default || domModule;
    const { AcademicResources, AdminResources } = await import('/src/pages/AcademicResources.tsx');
    const { EnrollmentGuides } = await import('/src/pages/EnrollmentGuides.tsx');
    const { ApprovedSchedule, UpcomingClasses } = await import('/src/pages/ApprovedSchedule.tsx');
    const { HelpChat } = await import('/src/components/HelpChat.tsx');
    const { StudentScreen } = await import('/src/pages/StudentScreens.tsx');
    const rootElement = document.getElementById('root');
    rootElement.remove();
    const host = document.createElement('main');
    host.className = 'page-width';
    document.body.append(host);
    const root = createRoot(host);
    const token = 'synthetic-fixture';
    const resources = [
      { id: 'one', title: 'Course PDF', category: 'Handouts', description: 'Synthetic', subject: 'TEST101', resource_type: 'file', status: 'published' },
      { id: 'two', title: 'Department link', category: 'Reference', description: '', subject: null, resource_type: 'link', status: 'published', external_url: 'https://example.invalid/' },
    ];
    const subjects = [
      { code: 'TEST101', description: 'Fixture class', units: '3.00', section: 'ICS-01', schedule: 'M 9:00a - 10:00a', classroom: 'R1' },
      { code: 'TEST102', description: 'Second class', units: '3.00', section: 'ICS-01', schedule: 'M 10:00a - 11:00a', classroom: 'R2' },
    ];
    let correction = {};
    let preferences = { inApp: false, leadMinutes: 15, publicKey: null };
    Date.now = () => Date.parse('2026-12-07T02:10:00Z');
    const calls = [];
    window.fetch = async (url, options) => {
      const path = new URL(url, location.origin).pathname;
      const body = options?.body ? JSON.parse(options.body) : null;
      if (body) calls.push({ path, body });
      let result;
      if (path === '/api/resources') {
        if (body?.action === 'save') resources.push({ ...body, id: 'new-file' });
        if (body?.action === 'delete') resources.splice(resources.findIndex(resource => resource.id === body.id), 1);
        result = body?.action === 'download' ? { url: 'https://example.invalid/signed-download' } : { resources };
      } else if (path === '/api/enrollment') {
        result = { guides: [{ id: 'guide', academic_term: 'Synthetic term', title: 'Enrollment procedure', instructions: 'Read the official guide.', requirements: 'Current COR', official_url: 'https://example.invalid/guide' }] };
      } else if (path === '/api/announcements') {
        result = { announcements: [{ id: 'notice', title: 'Academic notice', message: '**Bring your COR**', priority: 'regular', created_at: '2026-12-01T00:00:00Z' }] };
      } else if (path === '/api/schedule') {
        if (body) correction = { [body.index]: { schedule: body.schedule, classroom: body.classroom } };
        result = { corrections: correction, revision: Number(Boolean(Object.keys(correction).length)) };
      } else if (path === '/api/reminders') {
        if (body?.action === 'preferences') {
          preferences = { ...preferences, inApp: body.inApp, leadMinutes: body.leadMinutes };
        }
        result = body ? { success: true } : preferences;
      } else if (path === '/api/assistant') {
        result = { answer: 'Synthetic guided explanation.', source: 'ai' };
      } else throw new Error('Unexpected fixture request: ' + path);
      return Response.json(result);
    };
    window.mvpFixture = {
      calls,
      write(selector, value) {
        const input = document.querySelector(selector);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value);
        input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
      },
      show(screen) {
        const view = {
          student: react.createElement(AcademicResources, { token, subjects: ['TEST101'] }),
          admin: react.createElement(AdminResources, { token }),
          enrollment: react.createElement(EnrollmentGuides, { token }),
          announcements: react.createElement(StudentScreen, { path: '/announcements', auth: { session: { access_token: token } }, preview: false }),
          schedule: react.createElement(ApprovedSchedule, { token, application: { academic: { subjects, schoolYearSemester: 'Synthetic term', totalUnits: '6.00' } } }),
          upcoming: react.createElement(UpcomingClasses, { token, application: { academic: { subjects } } }),
          help: react.createElement(HelpChat, { token }),
        };
        root.render(view[screen]);
      }
    };
    window.mvpFixture.show('student');
  })()`)
  await until('document.body.innerText.includes("Course PDF")')
  assert.equal(await evaluate('document.body.innerText.includes("Department link")'), false)
  await click('All Resources')
  await until('document.body.innerText.includes("Department link")')
  await click('Get download link')
  await until('document.querySelector("a[href$=signed-download]")')

  await show('admin')
  await until('document.querySelector(".registration-panel form, form.registration-panel")')
  await write('form input[maxlength="150"]', 'Added resource')
  await write('form input[maxlength="80"]', 'Fixture category')
  await write('form input[type="url"]', 'https://example.invalid/new')
  await click('Save resource')
  await until('document.body.innerText.includes("Resource saved.")')
  assert.equal(await evaluate('window.mvpFixture.calls.find(call => call.body.action === "save").body.title'), 'Added resource')
  await until('Array.from(document.querySelectorAll("article h2")).some(heading => heading.textContent === "Added resource")')
  await evaluate(`(() => {
    window.confirm = () => true;
    const item = Array.from(document.querySelectorAll('article')).find(article => article.querySelector('h2')?.textContent === 'Added resource');
    Array.from(item.querySelectorAll('button')).find(button => button.textContent === 'Delete resource').click();
  })()`)
  await until('document.body.innerText.includes("Resource deleted.")')
  assert.equal(await evaluate('window.mvpFixture.calls.find(call => call.body.action === "delete").body.id'), 'new-file')

  await show('enrollment')
  await until('document.body.innerText.includes("Current COR")')
  assert.equal(await evaluate('Boolean(document.querySelector(\'iframe[title="Official RTU Enrollment Guide"]\'))'), true)

  await show('announcements')
  await until('document.querySelector(".announcement-message strong")?.textContent === "Bring your COR"')

  await show('schedule')
  await until('Array.from(document.querySelectorAll("button")).some(button => button.textContent === "Correct TEST101")')
  await click('Correct TEST101')
  await write('form input[maxlength="200"]', 'M 10:30a - 11:30a')
  await until('document.body.innerText.includes("I acknowledge the overlap with TEST102")')
  assert.equal(await evaluate('Array.from(document.querySelectorAll("button")).find(button => button.textContent === "Save correction").disabled'), true)
  await evaluate('document.querySelector(".scanner-edit-confirmation input:not([name])").click()')
  await click('Save correction')
  await until('document.body.innerText.includes("Schedule correction saved.")')
  assert.equal(await evaluate('window.mvpFixture.calls.find(call => call.path === "/api/schedule").body.acknowledgeOverlap'), true)

  await until('document.querySelector("input[name=inApp]")')
  await evaluate('document.querySelector("input[name=inApp]").click()')
  await write('select[name=leadMinutes]', '30')
  await click('Save reminder settings')
  await until('document.body.innerText.includes("Reminder preferences saved.") && document.querySelector("select[name=leadMinutes]")?.value === "30"')
  await show('upcoming')
  await until('document.querySelector(".dashboard-upcoming li .badge")?.textContent === "Class soon"')
  assert.match(await evaluate('document.querySelector(".dashboard-upcoming li").innerText'), /TEST101.*Class soon/s)
  assert.match(await evaluate('document.querySelector(".dashboard-upcoming li p").textContent'), /Mon.*10:30/)
  await show('schedule')
  await until('document.querySelector("input[name=inApp]")?.checked && document.querySelector("select[name=leadMinutes]")?.value === "30"')

  await call('Browser.grantPermissions', { origin, permissions: ['notifications'] })
  await call('ServiceWorker.enable')
  await evaluate(`void navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then(worker => { window.reminderWorker = worker })`)
  await until('window.reminderWorker?.active')
  const registrationId = workerRegistrations.get(`${origin}/`)
  assert.ok(registrationId, 'The reminder service worker should be registered at the app origin.')
  await call('ServiceWorker.deliverPushMessage', { origin, registrationId, data: JSON.stringify({
    body: 'You have a class starting soon. Open My Schedule for the details.', tag: 'icsphere-browser-test',
  }) })
  await until('await window.reminderWorker.getNotifications({ tag: "icsphere-browser-test" }).then(items => items.length === 1)')
  assert.equal(await evaluate('window.reminderWorker.getNotifications({ tag: "icsphere-browser-test" }).then(([item]) => item.title)'), 'ICSphere class reminder')

  const savedPreference = await evaluate('window.icsphereTheme.getPreference()')
  for (const [preference, color] of [['light', '#F5F7FA'], ['dark', '#111B30']]) {
    await evaluate(`window.icsphereTheme.setPreference(${JSON.stringify(preference)})`)
    assert.equal((await evaluate('getComputedStyle(document.documentElement).getPropertyValue("--background").trim()')).toUpperCase(), color)
  }
  assert.match(await evaluate('getComputedStyle(document.documentElement).getPropertyValue("--font-family-sans")'), /Hanken Grotesk/)
  assert.match(await evaluate('getComputedStyle(document.documentElement).getPropertyValue("--font-family-heading")'), /Montserrat/)
  await evaluate(`window.icsphereTheme.setPreference(${JSON.stringify(savedPreference)})`)
  for (const width of [320, 768, 1440]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 })
    assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, `horizontal overflow at ${width}px`)
  }
  await show('help')
  await until('document.querySelector(".help-chat-toggle")')
  await evaluate('document.querySelector(".help-chat-toggle").click()')
  await click('My Schedule')
  await click('Explain this topic')
  await until('document.body.innerText.includes("Synthetic guided explanation.")')
  console.log('Browser MVP passed persisted reminder settings, Manila-time dashboard reminders and a notification from a simulated push, plus the existing MVP checks with mocked APIs.')
} finally {
  await evaluate(`window.reminderWorker?.getNotifications({ tag: 'icsphere-browser-test' }).then(items => {
    for (const item of items) item.close()
    return window.reminderWorker.unregister()
  })`)
  await call('Browser.resetPermissions')
  await call('Network.setBlockedURLs', { urls: [] })
  await call('Emulation.clearDeviceMetricsOverride')
  await call('Emulation.setEmulatedMedia', { features: [] })
  await call('Emulation.setTimezoneOverride', { timezoneId: '' })
  await call('Page.navigate', { url: `${origin}/preview/onboarding` })
  socket.close()
}
