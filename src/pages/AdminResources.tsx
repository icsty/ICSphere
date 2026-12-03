import { Download, ExternalLink } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from '../lib/supabase'

type Resource = {
  id: string
  title: string
  description: string
  category: string
  subject: string | null
  resource_type: 'file' | 'link'
  file_path: string | null
  external_url: string | null
  status: 'draft' | 'published'
  downloadUrl?: string | null
  created_at?: string
  updated_at?: string
}

type ApiResult = {
  resource?: Resource
  resources?: Resource[]
  path?: string
  token?: string
  signedUrl?: string
  success?: boolean
  error?: string
}

const MAX_FILE_SIZE = 10 * 1024 * 1024

const ALLOWED_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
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

  const response = await fetch('/api/academic-resources', {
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

async function uploadResourceFile(file: File) {
  if (!supabase) {
    throw new Error('Supabase is not configured.')
  }

  const extension = file.name.split('.').pop()?.toLowerCase() || ''
  const expectedType = ALLOWED_TYPES[extension]

  if (!expectedType || file.type !== expectedType) {
    throw new Error('Choose a supported PDF, Word, PowerPoint, or Excel file.')
  }

  if (file.size <= 0 || file.size > MAX_FILE_SIZE) {
    throw new Error('The file must be smaller than 10 MB.')
  }

  const prepared = await requestApi('prepare-upload', {
    fileName: file.name,
    contentType: file.type,
    size: file.size,
  })

  if (!prepared.path || !prepared.token) {
    throw new Error('The upload could not be prepared.')
  }

  const { error } = await supabase.storage
    .from('academic-resources')
    .uploadToSignedUrl(
      prepared.path,
      prepared.token,
      file,
      { contentType: file.type },
    )

  if (error) {
    throw new Error(error.message || 'File upload failed.')
  }

  return prepared.path
}

export default function AdminResources() {
  const [resources, setResources] = useState<Resource[]>([])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('')
  const [subject, setSubject] = useState('')
  const [resourceType, setResourceType] =
    useState<'file' | 'link'>('file')
  const [externalUrl, setExternalUrl] = useState('')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [existingFilePath, setExistingFilePath] = useState<string | null>(null)
  const [status, setStatus] =
    useState<Resource['status']>('draft')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true

    async function loadResources() {
      try {
        const result = await requestApi('load')

        if (active) {
          setResources(result.resources ?? [])
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Resources could not be loaded.',
          )
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadResources()

    return () => {
      active = false
    }
  }, [])

  function resetForm() {
    setEditingId(null)
    setTitle('')
    setDescription('')
    setCategory('')
    setSubject('')
    setResourceType('file')
    setExternalUrl('')
    setSelectedFile(null)
    setExistingFilePath(null)
    setStatus('draft')

    const input = document.getElementById(
      'resource-file',
    ) as HTMLInputElement | null

    if (input) input.value = ''
  }

  async function saveResource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setSaving(true)

    try {
      let filePath = resourceType === 'file'
        ? existingFilePath
        : null

      if (resourceType === 'file' && selectedFile) {
        filePath = await uploadResourceFile(selectedFile)
      }

      if (resourceType === 'file' && !filePath) {
        throw new Error('Please select a resource file.')
      }

      if (resourceType === 'link' && !externalUrl.trim()) {
        throw new Error('Please enter the external resource URL.')
      }

      const action = editingId ? 'update' : 'create'

      const result = await requestApi(action, {
        ...(editingId ? { id: editingId } : {}),
        title: title.trim(),
        description: description.trim(),
        category: category.trim(),
        subject: subject.trim() || null,
        resource_type: resourceType,
        file_path: filePath,
        external_url: resourceType === 'link'
          ? externalUrl.trim()
          : null,
        status,
      })

      if (!result.resource) {
        throw new Error('The saved resource was not returned.')
      }

      const saved = result.resource

      setResources(current =>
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
          : 'Resource could not be saved.',
      )
    } finally {
      setSaving(false)
    }
  }

  function editResource(item: Resource) {
    setEditingId(item.id)
    setTitle(item.title)
    setDescription(item.description)
    setCategory(item.category)
    setSubject(item.subject ?? '')
    setResourceType(item.resource_type)
    setExternalUrl(item.external_url ?? '')
    setSelectedFile(null)
    setExistingFilePath(item.file_path)
    setStatus(item.status)
    setError('')

    const input = document.getElementById(
      'resource-file',
    ) as HTMLInputElement | null

    if (input) input.value = ''
  }

  async function deleteResource(id: string) {
    if (
      !window.confirm(
        'Delete this academic resource? This action cannot be undone.',
      )
    ) {
      return
    }

    setError('')

    try {
      await requestApi('delete', { id })

      setResources(current =>
        current.filter(item => item.id !== id),
      )

      if (editingId === id) resetForm()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Resource could not be deleted.',
      )
    }
  }

  return (
    <section className="admin-announcements">
      <header className="page-heading">
        <p className="section-kicker">Administration</p>
        <h1>Academic resources</h1>
        <p>Upload and manage learning materials for ICS students.</p>
      </header>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      <form className="announcement-editor" onSubmit={saveResource}>
        <h2>{editingId ? 'Edit resource' : 'Add academic resource'}</h2>

        <label>
          Resource title
          <input
            value={title}
            onChange={event => setTitle(event.target.value)}
            required
            maxLength={150}
            placeholder="e.g. Introduction to Computing Reviewer"
          />
        </label>

        <label>
          Description
          <textarea
            value={description}
            onChange={event => setDescription(event.target.value)}
            rows={4}
            maxLength={2000}
            placeholder="Describe what students will find in this resource"
          />
        </label>

        <div className="announcement-editor-options">
          <label>
            Category
            <input
              value={category}
              onChange={event => setCategory(event.target.value)}
              required
              maxLength={80}
              placeholder="e.g. Reviewer, Module, Reference"
            />
          </label>

          <label>
            Subject code (optional)
            <input
              value={subject}
              onChange={event => setSubject(event.target.value)}
              maxLength={80}
              placeholder="e.g. IT 101"
            />
          </label>
        </div>

        <div className="announcement-editor-options">
          <label>
            Resource type
            <select
              value={resourceType}
              onChange={event => {
                setResourceType(event.target.value as 'file' | 'link')
                setSelectedFile(null)
                setExistingFilePath(null)
              }}
            >
              <option value="file">Upload a file</option>
              <option value="link">External link</option>
            </select>
          </label>

          <label>
            Status
            <select
              value={status}
              onChange={event =>
                setStatus(event.target.value as Resource['status'])
              }
            >
              <option value="draft">Draft</option>
              <option value="published">Published</option>
            </select>
          </label>
        </div>

        {resourceType === 'file' ? (
          <label>
            Resource file (PDF, Word, PowerPoint, Excel; max 10 MB)
            <input
              id="resource-file"
              type="file"
              accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx"
              onChange={event =>
                setSelectedFile(event.target.files?.[0] ?? null)
              }
              required={!editingId || !existingFilePath}
            />
            {existingFilePath && !selectedFile && (
              <small>A file is already attached. Select another file to replace it.</small>
            )}
          </label>
        ) : (
          <label>
            External URL
            <input
              type="url"
              value={externalUrl}
              onChange={event => setExternalUrl(event.target.value)}
              required
              placeholder="https://example.com/resource"
            />
          </label>
        )}

        <div className="announcement-editor-actions">
          <button
            className="primary-button"
            type="submit"
            disabled={saving}
          >
            {saving
              ? 'Saving...'
              : editingId
                ? 'Save changes'
                : 'Add resource'}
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
        aria-labelledby="resource-list-title"
      >
        <h2 id="resource-list-title">Resource library</h2>

        {loading ? (
          <p>Loading resources...</p>
        ) : resources.length === 0 ? (
          <p>No academic resources added yet.</p>
        ) : (
          resources.map(item => (
            <article
              className="announcement-admin-item"
              key={item.id}
            >
              <div>
                <p className="announcement-admin-meta">
                  {item.category} · {item.subject || 'General'} · {item.status}
                </p>
                <h3>{item.title}</h3>
                {item.description && <p>{item.description}</p>}
                <div className="resource-action-wrapper">
                {item.resource_type === 'file' ? (
                  item.downloadUrl ? (
                    <a
                      className="resource-download-button"
                      href={item.downloadUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Download size={16} />
                      <span>Download file</span>
                    </a>
                  ) : (
                    <span className="resource-unavailable">
                      File link unavailable. Refresh the page to try again.
                    </span>
                  )
                ) : (
                  item.external_url && (
                    <a
                      className="resource-download-button"
                      href={item.external_url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink size={16} />
                      <span>Open resource</span>
                    </a>
                  )
                )}
                </div>
              </div>

              <div className="announcement-admin-actions">
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => editResource(item)}
                >
                  Edit
                </button>
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => void deleteResource(item.id)}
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
