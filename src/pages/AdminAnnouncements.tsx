import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { portalApi } from '../lib/portalApi'
import type { Resource } from '../lib/resourceTypes'

type Announcement = {
  id: string
  title: string
  message: string
  priority: 'regular' | 'important' | 'urgent'
  status: 'draft' | 'published'
  created_at?: string
  updated_at?: string
  published_at?: string | null
  external_url?: string | null
  attachment_resource_id?: string | null
}

type ApiResult = {
  announcement?: Announcement
  announcements?: Announcement[]
  success?: boolean
  error?: string
  revisions?: { snapshot: Announcement; recorded_at: string }[]
}

async function getAccessToken() {
  if (!supabase) {
    throw new Error('Supabase is not configured.')
  }

  const { data, error } = await supabase.auth.getSession()

  if (error || !data.session?.access_token) {
    throw new Error('Please sign in again.')
  }

  return data.session.access_token
}

async function requestApi(
  action: string,
  payload: Record<string, unknown> = {},
): Promise<ApiResult> {
  const token = await getAccessToken()

  const response = await fetch('/api/announcements', {
    method: action === 'load' ? 'GET' : 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(action !== 'load'
        ? { 'Content-Type': 'application/json' }
        : {}),
    },
    ...(action !== 'load'
      ? { body: JSON.stringify({ action, ...payload }) }
      : {}),
  })

  const result = await response.json() as ApiResult

  if (!response.ok) {
    throw new Error(result.error || 'The request could not be completed.')
  }

  return result
}

export default function AdminAnnouncements() {
  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [priority, setPriority] =
    useState<Announcement['priority']>('regular')
  const [status, setStatus] =
    useState<Announcement['status']>('draft')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [link, setLink] = useState('')
  const [schedule, setSchedule] = useState('')
  const [attachment, setAttachment] = useState('')
  const [files, setFiles] = useState<Resource[]>([])
  const [filesMore, setFilesMore] = useState(false)
  const [filesPage, setFilesPage] = useState(0)
  const [filesError, setFilesError] = useState('')
  const [history, setHistory] = useState<{ id: string; entries: NonNullable<ApiResult['revisions']> }>()

  async function loadFiles(page: number) {
    try {
      const result = await portalApi<{ resources: Resource[]; more: boolean }>(`resources?type=file&page=${page}`, await getAccessToken())
      setFilesError('')
      setFiles(current => page ? [...current, ...result.resources] : result.resources)
      setFilesPage(page)
      setFilesMore(result.more)
    } catch (err) { setFilesError(err instanceof Error ? err.message : 'Resource files could not be loaded.') }
  }

  useEffect(() => {
    let active = true

    async function loadAnnouncements() {
      try {
        const result = await requestApi('load')

        if (active) {
          setAnnouncements(result.announcements ?? [])
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Announcements could not be loaded.',
          )
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadAnnouncements()
    void Promise.resolve().then(() => { if (active) void loadFiles(0) })

    return () => {
      active = false
    }
  }, [])

  function resetForm() {
    setEditingId(null)
    setTitle('')
    setMessage('')
    setPriority('regular')
    setStatus('draft')
    setLink('')
    setSchedule('')
    setAttachment('')
  }

  async function saveAnnouncement(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault()
    setError('')
    setSaving(true)

    try {
      const action = editingId ? 'update' : 'create'

      const result = await requestApi(action, {
        ...(editingId ? { id: editingId, updated_at: announcements.find(item => item.id === editingId)?.updated_at } : {}),
        title: title.trim(),
        message: message.trim(),
        priority,
        status,
        external_url: link,
        scheduled_at: schedule ? `${schedule}:00+08:00` : null,
        attachment_resource_id: attachment || null,
      })

      if (!result.announcement) {
        throw new Error('The saved announcement was not returned.')
      }

      const saved = result.announcement

      setAnnouncements(current =>
        editingId
          ? current.map(item =>
              item.id === editingId ? saved : item,
            )
          : [saved, ...current],
      )

      resetForm()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Announcement could not be saved.',
      )
    } finally {
      setSaving(false)
    }
  }

  function editAnnouncement(item: Announcement) {
    setEditingId(item.id)
    setTitle(item.title)
    setMessage(item.message)
    setPriority(item.priority)
    setStatus(item.status)
    setLink(item.external_url || '')
    setAttachment(item.attachment_resource_id || '')
    const publishTime = item.published_at ? Date.parse(item.published_at) : 0
    setSchedule(publishTime > Date.now() ? new Date(publishTime + 8 * 3600000).toISOString().slice(0, 16) : '')
    setError('')
  }

  async function loadHistory(id: string) {
    try {
      const result = await requestApi('revisions', { id })
      setHistory({ id, entries: result.revisions ?? [] })
    } catch (err) { setError(err instanceof Error ? err.message : 'Revision history could not be loaded.') }
  }

  async function deleteAnnouncement(id: string) {
    if (
      !window.confirm(
        'Delete this announcement? This action cannot be undone.',
      )
    ) {
      return
    }

    setError('')

    try {
      await requestApi('delete', { id })

      setAnnouncements(current =>
        current.filter(item => item.id !== id),
      )

      if (editingId === id) resetForm()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Announcement could not be deleted.',
      )
    }
  }

  return (
    <section className="admin-announcements">
      <header className="page-heading">
        <p className="section-kicker">Administration</p>
        <h1>Announcements</h1>
        <p>Create and manage department announcements for students.</p>
      </header>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      <form className="announcement-editor" onSubmit={saveAnnouncement}>
        <h2>{editingId ? 'Edit announcement' : 'Create announcement'}</h2>

        <label>
          Announcement title
          <input
            value={title}
            onChange={event => setTitle(event.target.value)}
            required
            maxLength={150}
            placeholder="Enter a clear title"
          />
        </label>

        <label>
          Message
          <textarea
            value={message}
            onChange={event => setMessage(event.target.value)}
            required
            rows={6}
            maxLength={5000}
            placeholder="Write the announcement details"
          />
        </label>

        <div className="announcement-editor-options">
          <label>
            Priority
            <select
              value={priority}
              onChange={event =>
                setPriority(
                  event.target.value as Announcement['priority'],
                )
              }
            >
              <option value="regular">Regular</option>
              <option value="important">Important</option>
              <option value="urgent">Urgent</option>
            </select>
          </label>

          <label>
            Status
            <select
              value={status}
              onChange={event =>
                setStatus(
                  event.target.value as Announcement['status'],
                )
              }
            >
              <option value="draft">Draft</option>
              <option value="published">Published</option>
            </select>
          </label>
        </div>

        <div className="announcement-editor-actions">
          <label>External HTTPS link (optional)<input type="url" value={link} onChange={event => setLink(event.target.value)} /></label>
          {status === 'published' && <label>Schedule publication (Philippine time)<input type="datetime-local"
            value={schedule} onChange={event => setSchedule(event.target.value)} /></label>}
          <label>Published resource file (optional)<select value={attachment} onChange={event => setAttachment(event.target.value)}>
            <option value="">No attachment</option>
            {attachment && !files.some(file => file.id === attachment) && <option value={attachment}>Current attachment</option>}
            {files.map(file => <option value={file.id} key={file.id}>{file.title}</option>)}
          </select></label>
          {filesMore && <button type="button" className="text-button" onClick={() => void loadFiles(filesPage + 1)}>Load more files</button>}
          {filesError && <button type="button" className="text-button" onClick={() => void loadFiles(0)}>Retry loading files</button>}
          <button
            className="primary-button"
            type="submit"
            disabled={saving}
          >
            {saving
              ? 'Saving...'
              : editingId
                ? 'Save changes'
                : 'Create announcement'}
          </button>

          {editingId && (
            <button
              className="secondary-button"
              type="button"
              onClick={resetForm}
              disabled={saving}
            >
              Cancel editing
            </button>
          )}
        </div>
      </form>

      <section
        className="announcement-list"
        aria-labelledby="announcement-list-title"
      >
        <h2 id="announcement-list-title">Your announcements</h2>

        {loading ? (
          <p>Loading announcements...</p>
        ) : announcements.length === 0 ? (
          <p>No announcements created yet.</p>
        ) : (
          announcements.map(item => (
            <article
              className="announcement-admin-item"
              key={item.id}
            >
              <div>
                <p className="announcement-admin-meta">
                  {item.priority} · {item.status}
                </p>
                <h3>{item.title}</h3>
                <p className="whitespace-pre-wrap break-words">{item.message}</p>
                {item.status === 'published' && item.published_at && <p className="muted">
                  Publication time {new Date(item.published_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })}
                </p>}
                <button type="button" className="text-button" onClick={() => void loadHistory(item.id)}>Revision history</button>
                {history?.id === item.id && <details open><summary>Previous published versions</summary>
                  {history.entries.length ? <ul>{history.entries.map((entry, index) => <li key={index}>
                    <p>{new Date(entry.recorded_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })} · {entry.snapshot.title}</p>
                    <p className="whitespace-pre-wrap break-words">{entry.snapshot.message}</p>
                  </li>)}</ul> : <p>No published revisions recorded.</p>}
                </details>}
              </div>

              <div className="announcement-admin-actions">
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => editAnnouncement(item)}
                >
                  Edit
                </button>
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => void deleteAnnouncement(item.id)}
                >
                  Delete
                </button>
              </div>
            </article>
          ))
        )}
      </section>
    </section>
  )
}
