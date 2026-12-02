const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

function boot({ saved = null, dark = false, blocked = false } = {}) {
  const classes = new Set()
  const style = {}
  const events = {}
  const writes = []
  const media = { matches: dark, addEventListener: (_name, listener) => { events.system = listener } }
  const storage = {
    getItem(key) { assert.equal(key, 'icsphere.theme'); if (blocked) throw new Error('Storage blocked'); return saved },
    setItem(key, value) { if (blocked) throw new Error('Storage blocked'); writes.push([key, value]) },
  }
  const window = {
    matchMedia(query) { assert.equal(query, '(prefers-color-scheme: dark)'); return media },
    get localStorage() { if (blocked === 'property') throw new Error('Storage unavailable'); return storage },
    addEventListener: (name, listener) => { events[name] = listener },
  }
  vm.runInNewContext(fs.readFileSync('public/theme.js', 'utf8'), {
    window,
    document: { documentElement: { style, classList: { toggle: (name, enabled) => { if (enabled) classes.add(name); else classes.delete(name) } } } },
  })
  return { store: window.icsphereTheme, classes, style, media, events, writes, storage }
}

function assertTheme(h, preference, appearance) {
  assert.equal(h.store.getPreference(), preference)
  assert.deepEqual([...h.classes], [appearance])
  assert.equal(h.style.colorScheme, appearance)
}

test('startup applies a valid saved appearance and defaults to System', () => {
  for (const saved of [null, 'invalid', 'light', 'system', 'dark']) {
    for (const dark of [false, true]) {
      const preference = saved === 'light' || saved === 'dark' ? saved : 'system'
      const appearance = preference === 'system' ? (dark ? 'dark' : 'light') : preference
      assertTheme(boot({ saved, dark }), preference, appearance)
    }
  }
  const html = fs.readFileSync('index.html', 'utf8')
  assert.match(html, /<script src="\/theme\.js"><\/script>[\s\S]*?<link rel="stylesheet"/)
  assert.doesNotMatch(html, /<html[^>]+class="[^"]*\bdark\b/)
})

test('only System follows OS changes and selections persist under the existing key', () => {
  const h = boot()
  const themes = []
  const unsubscribe = h.store.subscribe(() => themes.push(h.store.getPreference()))
  function changeSystem(dark) {
    h.media.matches = dark
    h.events.system()
  }
  changeSystem(true)
  assertTheme(h, 'system', 'dark')
  h.store.setPreference('light')
  changeSystem(false)
  changeSystem(true)
  assertTheme(h, 'light', 'light')
  h.store.setPreference('dark')
  changeSystem(false)
  assertTheme(h, 'dark', 'dark')
  h.store.setPreference('invalid')
  assertTheme(h, 'dark', 'dark')
  assert.deepEqual(themes, ['system', 'light', 'dark'])
  unsubscribe()
  h.store.setPreference('system')
  assertTheme(h, 'system', 'light')
  assert.equal(themes.length, 3)
  assert.deepEqual(h.writes, ['light', 'dark', 'system'].map(value => ['icsphere.theme', value]))
})

test('appearance still switches when localStorage access or writes are blocked', () => {
  for (const blocked of [true, 'property']) {
    const h = boot({ saved: 'light', dark: true, blocked })
    assertTheme(h, 'system', 'dark')
    h.store.setPreference('light')
    assertTheme(h, 'light', 'light')
    assert.equal(h.writes.length, 0)
  }
})

test('localStorage updates sync across tabs and removing the preference restores System', () => {
  const h = boot({ dark: true })
  function sync(key, newValue, storageArea = h.storage) {
    h.events.storage({ key, newValue, storageArea })
  }
  sync('other', 'light')
  sync('icsphere.theme', 'light', {})
  assertTheme(h, 'system', 'dark')
  sync('icsphere.theme', 'light')
  assertTheme(h, 'light', 'light')
  sync('icsphere.theme', 'invalid')
  assertTheme(h, 'system', 'dark')
  sync('icsphere.theme', 'light')
  sync('icsphere.theme', null)
  assertTheme(h, 'system', 'dark')
  sync('icsphere.theme', 'light')
  sync(null, null)
  assertTheme(h, 'system', 'dark')
  assert.equal(h.writes.length, 0)
})

function luminance(hex) {
  const channels = hex.match(/[a-f\d]{2}/gi).map(value => parseInt(value, 16) / 255)
    .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722
}

test('theme text, action labels, and semantic statuses meet AA contrast', () => {
  const css = fs.readFileSync('src/styles/tokens.css', 'utf8')
  const blocks = [...css.matchAll(/:root(?:\.dark)?\s*\{([^}]+)\}/g)]
  const tokens = {}
  for (const [index, block] of blocks.entries()) {
    for (const [, name, value] of block[1].matchAll(/(--[\w-]+):\s*([^;]+);/g)) tokens[name] = value.trim()
    function resolve(name) {
      const value = tokens[name]
      return value.startsWith('var(') ? resolve(value.slice(4, -1)) : value
    }
    const pairs = [
      ...['--foreground', '--muted-foreground', '--secondary-foreground', '--link'].flatMap(foreground =>
        ['--background', '--surface', '--surface-muted', '--sidebar-surface'].map(background => [foreground, background])),
      ['--link', '--primary-subtle'],
      ['--primary-foreground', '--primary-action'], ['--primary-foreground', '--primary-hover'],
      ['--destructive-foreground', '--destructive-action'], ['--destructive-foreground', '--destructive-hover'],
      ['--success', '--success-subtle'], ['--warning', '--warning-subtle'],
      ['--danger', '--danger-subtle'], ['--info', '--info-subtle'],
    ]
    for (const [foreground, background] of pairs) {
      const values = [luminance(resolve(foreground)), luminance(resolve(background))].sort((a, b) => a - b)
      const ratio = (values[1] + .05) / (values[0] + .05)
      assert.ok(ratio >= 4.5, `${index === 0 ? 'light' : 'dark'} ${foreground}/${background}: ${ratio.toFixed(2)}`)
    }
    const controls = ['--primary', '--input-border'].flatMap(foreground =>
      ['--background', '--surface', '--surface-muted', '--sidebar-surface'].map(background => [foreground, background]))
    for (const [foreground, background] of controls) {
      const values = [luminance(resolve(foreground)), luminance(resolve(background))].sort((a, b) => a - b)
      assert.ok((values[1] + .05) / (values[0] + .05) >= 3, `${foreground} control/focus contrast`)
    }
  }
})
