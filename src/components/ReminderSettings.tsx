import { useEffect, useState, type FormEvent } from 'react'
import { usePortalData } from '../hooks/usePortalData'
import { portalApi } from '../lib/portalApi'

export type ReminderPreferences = { inApp: boolean; leadMinutes: number; publicKey: string | null }

function vapidBytes(value: string) {
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), character => character.charCodeAt(0))
}

export function ReminderSettings({ token }: { token: string }) {
  const data = usePortalData<ReminderPreferences>('reminders', token)
  const [message, setMessage] = useState<{ text: string; error?: boolean }>()
  const [busy, setBusy] = useState(false)
  const [subscribed, setSubscribed] = useState(false)
  const supported = typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  useEffect(() => {
    if (!supported) return
    let active = true
    void navigator.serviceWorker.getRegistration('/').then(worker => worker?.pushManager.getSubscription()).then(subscription => {
      if (active) setSubscribed(Boolean(subscription))
    }).catch(() => undefined)
    return () => { active = false }
  }, [supported])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setBusy(true)
    try {
      await portalApi('reminders', token, {
        action: 'preferences', inApp: fields.has('inApp'), leadMinutes: Number(fields.get('leadMinutes')),
      })
      setMessage({ text: 'Reminder preferences saved.' })
      data.reload()
    } catch (error) { setMessage({ text: error instanceof Error ? error.message : 'Preferences could not be saved.', error: true }) }
    finally { setBusy(false) }
  }

  async function enablePush() {
    if (!supported || !data.data?.publicKey || busy) return
    setBusy(true)
    let created: PushSubscription | undefined
    try {
      if (await Notification.requestPermission() !== 'granted') throw new Error('Allow notifications in your browser to enable reminders.')
      await navigator.serviceWorker.register('/sw.js')
      const worker = await navigator.serviceWorker.ready
      const existing = await worker.pushManager.getSubscription()
      if (!existing) created = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidBytes(data.data.publicKey) })
      const subscription = existing ?? created
      const keys = subscription?.toJSON().keys
      if (!subscription || !keys) throw new Error('The browser could not subscribe.')
      await portalApi('reminders', token, { action: 'subscribe', endpoint: subscription.endpoint, p256dh: keys.p256dh, auth: keys.auth })
      setSubscribed(true)
      setMessage({ text: 'Browser reminders enabled on this device.' })
    } catch (error) {
      await created?.unsubscribe().catch(() => undefined)
      setMessage({ text: error instanceof Error ? error.message : 'Browser reminders could not be enabled.', error: true })
    } finally { setBusy(false) }
  }

  async function disablePush() {
    if (!supported || busy) return
    setBusy(true)
    try {
      const worker = await navigator.serviceWorker.getRegistration('/')
      const subscription = await worker?.pushManager.getSubscription()
      if (subscription) {
        await portalApi('reminders', token, { action: 'unsubscribe', endpoint: subscription.endpoint })
        await subscription.unsubscribe()
      }
      setSubscribed(false)
      setMessage({ text: 'Browser reminders disabled on this device.' })
    } catch (error) { setMessage({ text: error instanceof Error ? error.message : 'Browser reminders could not be disabled.', error: true }) }
    finally { setBusy(false) }
  }

  return <section className="registration-panel" aria-labelledby="class-reminders-heading">
    <h2 id="class-reminders-heading">Class reminders</h2>
    {data.error && <p role="alert">{data.error} <button type="button" className="text-button" onClick={data.reload}>Retry</button></p>}
    {data.loading && <p role="status">Loading reminder settings…</p>}
    {data.data && <form key={`${data.data.inApp}-${data.data.leadMinutes}`} onSubmit={event => void save(event)}>
      <div className="registration-name-grid">
        <label className="scanner-edit-confirmation"><input type="checkbox" name="inApp" defaultChecked={data.data.inApp} /> Show reminders on my dashboard</label>
        <label>Notify before class<select name="leadMinutes" defaultValue={data.data.leadMinutes}>
          {[5, 10, 15, 30, 60].map(minutes => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
        </select></label>
      </div>
      <div className="registration-actions">
        <button className="primary-button" disabled={busy}>Save reminder settings</button>
        {supported && subscribed && <button type="button" className="secondary-button" disabled={busy} onClick={() => void disablePush()}>Disable browser reminders</button>}
        {supported && !subscribed && data.data.publicKey && <button type="button" className="secondary-button" disabled={busy} onClick={() => void enablePush()}>Enable browser reminders</button>}
      </div>
      {(!supported || !data.data.publicKey) && <p className="muted">Browser push is unavailable here. You can still use dashboard reminders.</p>}
      {supported && data.data.publicKey && <p className="muted">Browser notifications are best effort and depend on the device and browser.</p>}
    </form>}
    {message && <p role={message.error ? 'alert' : 'status'}>{message.text}</p>}
  </section>
}
