import { httpsLink, RequestError } from './request.ts'

export const leadTimes = [5, 10, 15, 30, 60]

export function vapidDetails() {
  const publicKey = process.env.VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  const subject = process.env.VAPID_SUBJECT
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null
}

export function pushEndpoint(value: unknown) {
  const url = new URL(httpsLink(value))
  const host = url.hostname
  const allowed = host === 'fcm.googleapis.com' || host === 'updates.push.services.mozilla.com' ||
    host === 'web.push.apple.com' || host.endsWith('.notify.windows.com')
  if (!allowed || url.port || url.hash) throw new RequestError(400, 'This browser push service is unsupported.')
  return url.href
}

export function pushKey(value: unknown, length: number) {
  if (typeof value !== 'string' || !/^[\w-]+$/.test(value) || value.length > 90)
    throw new RequestError(400, 'The browser push subscription is invalid.')
  const decoded = Buffer.from(value, 'base64url')
  if (decoded.length !== length || (length === 65 && decoded[0] !== 4))
    throw new RequestError(400, 'The browser push subscription is invalid.')
  return value
}
