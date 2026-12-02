/* Apply the saved appearance before the application and styles load. */
(() => {
  const key = 'icsphere.theme'
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  const root = document.documentElement
  const listeners = new Set()
  const valid = value => value === 'light' || value === 'dark' || value === 'system'
  let preference = 'system'
  let storage

  try {
    storage = window.localStorage
    const saved = storage.getItem(key)
    if (valid(saved)) preference = saved
  } catch { /* Keep an in-memory preference if storage is unavailable. */ }

  function apply() {
    const dark = preference === 'dark' || (preference === 'system' && media.matches)
    root.classList.toggle('dark', dark)
    root.classList.toggle('light', !dark)
    root.style.colorScheme = dark ? 'dark' : 'light'
    listeners.forEach(listener => listener())
  }

  window.icsphereTheme = {
    getPreference: () => preference,
    setPreference(value) {
      if (!valid(value)) return
      preference = value
      try { storage?.setItem(key, value) } catch { /* Appearance still applies in this tab. */ }
      apply()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }

  media.addEventListener('change', () => {
    if (preference === 'system') apply()
  })
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return
    if (event.storageArea && event.storageArea !== storage) return
    preference = valid(event.newValue) ? event.newValue : 'system'
    apply()
  })
  apply()
})()
