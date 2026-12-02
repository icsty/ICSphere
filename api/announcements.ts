
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createClient } from '@supabase/supabase-js'

export const config = { maxDuration: 30 }

type AnnouncementRequest = IncomingMessage & {
  body?: unknown
}

type Priority = 'regular' | 'important' | 'urgent'
type Status = 'draft' | 'published'

class RequestError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const projectUrl = 'https://crzgazzspwarsbjvtfsl.supabase.co'

async function readBody(
  request: AnnouncementRequest,
): Promise<Record<string, unknown>> {
  if (Number(request.headers['content-length']) > 20000) {
    throw new RequestError(413, 'Request is too large.')
  }

  let value = request.body

  if (value === undefined) {
    const chunks: Buffer[] = []
    let size = 0

    for await (const chunk of request) {
      size += Buffer.byteLength(chunk)

      if (size > 20000) {
        throw new RequestError(413, 'Request is too large.')
      }

      chunks.push(Buffer.from(chunk))
    }

    value = Buffer.concat(chunks).toString('utf8')
  }

  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      throw new RequestError(400, 'Invalid request.')
    }
  }

  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new RequestError(400, 'Invalid request.')
  }

  return value as Record<string, unknown>
}

function validId(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function validPriority(value: unknown): value is Priority {
  return value === 'regular' ||
    value === 'important' ||
    value === 'urgent'
}

function validStatus(value: unknown): value is Status {
  return value === 'draft' || value === 'published'
}

export default async function handler(
  request: AnnouncementRequest,
  response: ServerResponse,
) {
  response.setHeader('Cache-Control', 'no-store, private')
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('X-Content-Type-Options', 'nosniff')

  const send = (status: number, result: unknown) => {
    response.statusCode = status
    response.end(JSON.stringify(result))
  }

  try {
    if (!['GET', 'POST'].includes(request.method || '')) {
      response.setHeader('Allow', 'GET, POST')
      throw new RequestError(405, 'Method not allowed.')
    }

    const authorization = request.headers.authorization

    if (
      !authorization?.startsWith('Bearer ') ||
      authorization.length > 8192
    ) {
      throw new RequestError(401, 'Please sign in to continue.')
    }

    const secret = process.env.SUPABASE_SERVICE_ROLE_KEY

    if (process.env.SUPABASE_URL !== projectUrl || !secret) {
      throw new RequestError(
        503,
        'Announcements are temporarily unavailable.',
      )
    }

    const database = createClient(projectUrl, secret, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
      global: {
        fetch: (input, init) =>
          fetch(input, {
            ...init,
            signal: AbortSignal.timeout(12000),
          }),
      },
    })

    const { data: identity, error: authError } =
      await database.auth.getUser(authorization.slice(7))

    if (
      authError ||
      !identity.user?.email ||
      !identity.user.email_confirmed_at
    ) {
      throw new RequestError(
        401,
        'Your session could not be verified. Sign in again.',
      )
    }

    const user = identity.user

    const { data: account, error: accountError } = await database
      .from('users')
      .select('role,status')
      .eq('auth_user_id', user.id)
      .maybeSingle()

    if (accountError) {
      throw new RequestError(
        503,
        'Your account status could not be checked.',
      )
    }

    if (!account) {
      throw new RequestError(
        403,
        'Your account is not registered in ICSphere.',
      )
    }

    const admin =
      account.role === 'ADMIN' &&
      account.status === 'ACTIVE'

    if (request.method === 'GET') {
      if (!admin) {
        if (account.role !== 'STUDENT' || account.status !== 'ACTIVE') {
          throw new RequestError(403, 'An approved student account is required.')
        }
        const application = await database.from('registration_applications')
          .select('status').eq('auth_user_id', user.id).maybeSingle()
        if (application.error) throw new RequestError(503, 'Your registration status could not be checked.')
        if (application.data?.status !== 'approved') throw new RequestError(403, 'An approved student account is required.')
      }
      const columns =
  'id,title,message,priority,status,created_at,updated_at,published_at'

    const result = admin
  ? await database
      .from('announcements')
      .select(columns)
      .order('created_at', { ascending: false })
  : await database
      .from('announcements')
      .select(columns)
      .eq('status', 'published')
      .order('published_at', { ascending: false })

      if (result.error) {
        throw new RequestError(
          503,
          'Announcements could not be loaded.',
        )
      }

      return send(200, { announcements: result.data })
    }

    if (!admin) {
      throw new RequestError(
        403,
        'Administrator access is required.',
      )
    }

    if (!/^application\/json(?:;|$)/i.test(
      request.headers['content-type'] || '',
    )) {
      throw new RequestError(415, 'Send a JSON request.')
    }

    const input = await readBody(request)

    if (input.action === 'create' || input.action === 'update') {
      const title =
        typeof input.title === 'string' ? input.title.trim() : ''

      const message =
        typeof input.message === 'string' ? input.message.trim() : ''

      if (
        title.length < 1 ||
        title.length > 150 ||
        message.length < 1 ||
        message.length > 5000 ||
        !validPriority(input.priority) ||
        !validStatus(input.status)
      ) {
        throw new RequestError(
          400,
          'Enter a valid title, message, priority, and status.',
        )
      }

      const publishedAt =
        input.status === 'published'
          ? new Date().toISOString()
          : null

      if (input.action === 'create') {
        const result = await database
          .from('announcements')
          .insert({
            title,
            message,
            priority: input.priority,
            status: input.status,
            created_by: user.id,
            published_at: publishedAt,
          })
          .select(
            'id,title,message,priority,status,created_at,updated_at,published_at',
          )
          .single()

        if (result.error) {
          throw new RequestError(
            503,
            'Announcement could not be created.',
          )
        }

        return send(201, { announcement: result.data })
      }

      if (!validId(input.id)) {
        throw new RequestError(400, 'Choose a valid announcement.')
      }

      const result = await database
        .from('announcements')
        .update({
          title,
          message,
          priority: input.priority,
          status: input.status,
          published_at: publishedAt,
        })
        .eq('id', input.id)
        .select(
          'id,title,message,priority,status,created_at,updated_at,published_at',
        )
        .maybeSingle()

      if (result.error) {
        throw new RequestError(
          503,
          'Announcement could not be updated.',
        )
      }

      if (!result.data) {
        throw new RequestError(404, 'Announcement not found.')
      }

      return send(200, { announcement: result.data })
    }

    if (input.action === 'delete') {
      if (!validId(input.id)) {
        throw new RequestError(400, 'Choose a valid announcement.')
      }

      const result = await database
        .from('announcements')
        .delete()
        .eq('id', input.id)
        .select('id')
        .maybeSingle()

      if (result.error) {
        throw new RequestError(
          503,
          'Announcement could not be deleted.',
        )
      }

      if (!result.data) {
        throw new RequestError(404, 'Announcement not found.')
      }

      return send(200, { success: true })
    }

    throw new RequestError(400, 'Unknown announcement action.')
  } catch (error) {
  if (error instanceof RequestError) {
    return send(error.status, { error: error.message })
  }

  console.error('Announcements API error:', error)

  return send(503, {
    error: 'Announcements could not be processed. Please try again.',
  })
  }
}
