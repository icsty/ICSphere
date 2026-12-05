import { createHash, timingSafeEqual } from 'node:crypto'
import { createRequire } from 'node:module'
import { api, RequestError, serviceClient } from '../server/request.ts'
import { pushEndpoint, vapidDetails } from '../server/pushSettings.ts'
import type { Subject } from '../src/lib/registration.ts'
import { upcomingMeetings, type ScheduleCorrections } from '../src/lib/studentSchedule.ts'

type Vapid = NonNullable<ReturnType<typeof vapidDetails>>
type PushSubscription = { endpoint: string; keys: { p256dh: string; auth: string } }
const webPush = createRequire(import.meta.url)('web-push') as {
  sendNotification(subscription: PushSubscription, payload: string, options: {
    vapidDetails: Vapid; TTL: number; timeout: number; topic: string
  }): Promise<unknown>
}
type SubscriptionRow = {
  id: string; user_id: string; endpoint: string; p256dh: string; auth: string
  users: { auth_user_id: string }
}

export const config = { maxDuration: 60 }
const digest = (value: string) => createHash('sha256').update(value).digest()

export default api(async (request, send) => {
  const secret = process.env.ICS_CRON_SECRET
  const vapid = vapidDetails()
  if (!secret || secret.length < 32 || !vapid) throw new RequestError(503, 'Scheduled reminders are unavailable.')
  if (request.method !== 'POST' || !timingSafeEqual(digest(request.headers.authorization || ''), digest(`Bearer ${secret}`)))
    throw new RequestError(401, 'Scheduler authorization is required.')
  const database = serviceClient()
  const now = Date.now()
  let cursor: string | undefined
  let delivered = 0
  let attempted = 0

  do {
    const query = database.from('push_subscriptions').select('id,user_id,endpoint,p256dh,auth,users!inner(auth_user_id)')
      .eq('users.role', 'STUDENT').eq('users.status', 'ACTIVE').order('id').limit(30)
    if (cursor) query.gt('id', cursor)
    const batch = await query
    if (batch.error) throw new RequestError(503, 'The reminder queue could not be loaded.')
    const subscriptions = batch.data as unknown as SubscriptionRow[]
    if (!subscriptions.length) break
    cursor = subscriptions.length === 30 ? subscriptions.at(-1)?.id : undefined
    const [applications, preferences] = await Promise.all([
      database.from('registration_applications').select('id,auth_user_id,academic,version').eq('status', 'approved')
        .in('auth_user_id', subscriptions.map(row => row.users.auth_user_id)),
      database.from('reminder_preferences').select('user_id,lead_minutes').in('user_id', subscriptions.map(row => row.user_id)),
    ])
    if (applications.error || preferences.error) throw new RequestError(503, 'Reminder schedules could not be loaded.')
    if (!applications.data.length) continue
    const corrections = await database.from('student_schedule_corrections').select('application_id,application_version,corrections')
      .in('application_id', applications.data.map(application => application.id))
    if (corrections.error) throw new RequestError(503, 'Schedule corrections could not be loaded.')
    const byStudent = new Map(applications.data.map(row => [row.auth_user_id, row]))
    const leads = new Map(preferences.data.map(row => [row.user_id, row.lead_minutes]))
    const edited = new Map(corrections.data.map(row => [row.application_id, row]))

    await Promise.all(subscriptions.map(async subscription => {
      const application = byStudent.get(subscription.users.auth_user_id)
      if (!application || !Array.isArray(application.academic?.subjects)) return
      let endpoint: string
      try { endpoint = pushEndpoint(subscription.endpoint) } catch { return }
      const corrections = edited.get(application.id)
      const effective = (corrections?.application_version === application.version ? corrections?.corrections ?? {} : {}) as ScheduleCorrections
      const lead = (leads.get(subscription.user_id) ?? 15) * 60000
      const due = upcomingMeetings(application.academic.subjects as Subject[], effective, now)
        .filter(meeting => meeting.timestamp > now && meeting.timestamp <= now + lead).slice(0, 3)
      await Promise.all(due.map(async meeting => {
        const key = digest(`${application.id}/${meeting.index}/${meeting.slot}/${meeting.timestamp}`).toString('hex')
        const claimed = await database.from('reminder_deliveries').insert({ subscription_id: subscription.id, class_key: key })
        if (claimed.error) return
        attempted++
        try {
          await webPush.sendNotification({ endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
            JSON.stringify({ body: 'You have a class starting soon. Open My Schedule for the details.', tag: key.slice(0, 32) }),
            { vapidDetails: vapid, timeout: 5500, TTL: Math.min(300, Math.max(1, Math.floor((meeting.timestamp - now) / 1000))), topic: key.slice(0, 32) })
          delivered++
        } catch (error) {
          const status = error && typeof error === 'object' && 'statusCode' in error ? error.statusCode : null
          if (status === 404 || status === 410)
            await database.from('push_subscriptions').delete().eq('id', subscription.id).eq('endpoint', endpoint)
        }
      }))
    }))
  } while (cursor && Date.now() - now < 42000)

  await database.from('reminder_deliveries').delete().lt('attempted_at', new Date(now - 30 * 86400000).toISOString())
  send(200, { attempted, delivered, scannedAll: !cursor })
})
