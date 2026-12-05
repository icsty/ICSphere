import type { IncomingMessage, ServerResponse } from 'node:http'
import { createClient } from '@supabase/supabase-js'

export type ApiRequest = IncomingMessage & { body?: unknown }

export class RequestError extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export function serviceClient() {
  const url = 'https://crzgazzspwarsbjvtfsl.supabase.co'
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (process.env.SUPABASE_URL !== url || !secret) throw new RequestError(503, 'The service is temporarily unavailable.')
  return createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(12000) }) },
  })
}

export async function authorize(request: ApiRequest) {
  const match = request.headers.authorization?.match(/^Bearer ([^\s]{1,8192})$/i)
  if (!match) throw new RequestError(401, 'Sign in to continue.')
  const database = serviceClient()
  const { data, error } = await database.auth.getUser(match[1])
  if (error || !data.user?.email_confirmed_at) throw new RequestError(401, 'Sign in again to continue.')
  const user = data.user
  const account = await database.from('users').select('id,role,status').eq('auth_user_id', user.id).maybeSingle()
  if (account.error) throw new RequestError(503, 'Your account could not be checked.')
  if (account.data?.status !== 'ACTIVE') throw new RequestError(403, 'An active account is required.')
  if (account.data.role === 'ADMIN') return { database, user, accountId: account.data.id as string, admin: true, application: null }
  if (account.data.role !== 'STUDENT') throw new RequestError(403, 'An approved student account is required.')
  const application = await database.from('registration_applications').select('id,academic,version')
    .eq('auth_user_id', user.id).eq('status', 'approved').maybeSingle()
  if (application.error) throw new RequestError(503, 'Your approval status could not be checked.')
  if (!application.data) throw new RequestError(403, 'An approved student account is required.')
  return { database, user, accountId: account.data.id as string, admin: false, application: application.data }
}

export async function readJson(request: ApiRequest, maximum = 32768): Promise<Record<string, unknown>> {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] || '')) throw new RequestError(415, 'Send a JSON request.')
  if (Number(request.headers['content-length']) > maximum) throw new RequestError(413, 'The request is too large.')
  let value = request.body
  if (value === undefined) {
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of request) {
      size += Buffer.byteLength(chunk)
      if (size > maximum) throw new RequestError(413, 'The request is too large.')
      chunks.push(Buffer.from(chunk))
    }
    value = Buffer.concat(chunks)
  }
  if (Buffer.isBuffer(value)) value = value.toString('utf8')
  if (Buffer.byteLength(typeof value === 'string' ? value : JSON.stringify(value) ?? '') > maximum)
    throw new RequestError(413, 'The request is too large.')
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { throw new RequestError(400, 'Invalid request.') }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new RequestError(400, 'Invalid request.')
  return value as Record<string, unknown>
}

export function api(handler: (request: ApiRequest, send: (status: number, data: unknown) => void, response: ServerResponse) => Promise<void>) {
  return async (request: ApiRequest, response: ServerResponse) => {
    response.setHeader('Cache-Control', 'private, no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    const send = (status: number, data: unknown) => {
      response.statusCode = status
      response.end(JSON.stringify(data))
    }
    try {
      if (request.method !== 'GET' && request.method !== 'POST') {
        response.setHeader('Allow', 'GET, POST')
        throw new RequestError(405, 'Method not allowed.')
      }
      await handler(request, send, response)
    } catch (error) {
      if (error instanceof RequestError) send(error.status, { error: error.message })
      else send(503, { error: 'The service is temporarily unavailable. Try again.' })
    }
  }
}

export function uuid(value: unknown): value is string {
  return typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value)
}

export function field(value: unknown, max: number, label: string, required = true) {
  const normalized = typeof value === 'string' ? value.trim() : ''
  if ((required && !normalized) || normalized.length > max || normalized.includes('\0'))
    throw new RequestError(400, `Check ${label}.`)
  return normalized
}

export function httpsLink(value: unknown) {
  const input = field(value, 2048, 'the link')
  let url: URL
  try { url = new URL(input) } catch { throw new RequestError(400, 'Enter a valid HTTPS link.') }
  if (url.protocol !== 'https:' || url.username || url.password) throw new RequestError(400, 'Enter a valid HTTPS link.')
  return url.href
}
