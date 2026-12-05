import { api, authorize, readJson, RequestError } from '../server/request.ts'
import { leadTimes, pushEndpoint, pushKey, vapidDetails } from '../server/pushSettings.ts'

export default api(async (request, send) => {
  const { database, accountId, application } = await authorize(request)
  if (!application) throw new RequestError(403, 'An approved student account is required.')
  const subscriptions = () => database.from('push_subscriptions')
  if (request.method === 'GET') {
    const result = await database.from('reminder_preferences').select('in_app,lead_minutes').eq('user_id', accountId).maybeSingle()
    if (result.error) throw new RequestError(503, 'Reminder settings could not be loaded.')
    send(200, { inApp: result.data?.in_app ?? false, leadMinutes: result.data?.lead_minutes ?? 15,
      publicKey: vapidDetails()?.publicKey ?? null })
    return
  }

  const input = await readJson(request)
  if (input.action === 'preferences') {
    if (typeof input.inApp !== 'boolean' || typeof input.leadMinutes !== 'number' || !leadTimes.includes(input.leadMinutes))
      throw new RequestError(400, 'Choose valid reminder preferences.')
    const saved = await database.from('reminder_preferences').upsert({
      user_id: accountId, in_app: input.inApp, lead_minutes: input.leadMinutes,
    })
    if (saved.error) throw new RequestError(503, 'Reminder settings could not be saved.')
  } else if (input.action === 'subscribe') {
    if (!vapidDetails()) throw new RequestError(503, 'Browser push is unavailable.')
    const endpoint = pushEndpoint(input.endpoint)
    const p256dh = pushKey(input.p256dh, 65)
    const auth = pushKey(input.auth, 16)
    const saved = await subscriptions().insert({ endpoint, p256dh, auth, user_id: accountId })
    if (saved.error?.code === '23505') {
      const existing = await subscriptions().update({ p256dh, auth }).eq('endpoint', endpoint).eq('user_id', accountId).select('id').maybeSingle()
      if (existing.error) throw new RequestError(503, 'The browser subscription could not be saved.')
      if (!existing.data) throw new RequestError(409, 'This browser subscription belongs to another account. Reset it and try again.')
    } else if (saved.error) throw new RequestError(503, 'The browser subscription could not be saved.')
  } else if (input.action === 'unsubscribe') {
    const removed = await subscriptions().delete().eq('endpoint', pushEndpoint(input.endpoint)).eq('user_id', accountId)
    if (removed.error) throw new RequestError(503, 'The browser subscription could not be removed.')
  } else throw new RequestError(400, 'Choose a reminder action.')
  send(200, { success: true })
})
