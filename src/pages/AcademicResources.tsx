import { useState, type FormEvent } from 'react'
import { usePortalData } from '../hooks/usePortalData'
import { portalApi } from '../lib/portalApi'
import { resourceBucket, resourceFileLimit, resourceMimeTypes, type Resource } from '../lib/resourceTypes'
import { supabase } from '../lib/supabase'

type ResourcePage = { resources: Resource[]; more: boolean }

function externalLink(value: string | null) {
  try {
    const url = new URL(value || '')
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined
  } catch { return undefined }
}

export function AcademicResources({ token, subjects = [] }: { token?: string; subjects?: string[] }) {
  const library = useResourceLibrary(token)
  const [collection, setCollection] = useState<'mine' | 'all'>('mine')
  const [search, setSearch] = useState('')
  const [download, setDownload] = useState<{ id: string; url?: string; error?: string }>()
  const codes = new Set(subjects.map(code => code.trim().toUpperCase()))
  const visible = library.items.filter(item =>
    (collection === 'all' || (item.subject && codes.has(item.subject.trim().toUpperCase()))) &&
    [item.title, item.description, item.category, item.subject].join(' ').toLowerCase().includes(search.trim().toLowerCase()),
  )

  async function prepareDownload(id: string) {
    if (!token) return
    setDownload({ id })
    try {
      const result = await portalApi<{ url: string }>('resources', token, { action: 'download', id })
      setDownload({ id, url: result.url })
    } catch (error) {
      setDownload({ id, error: error instanceof Error ? error.message : 'Download unavailable.' })
    }
  }

  return <>
    <header className="page-heading"><h1>Academic resources</h1><p>Find department materials for your courses.</p></header>
    <div className="screen-toolbar">
      <div className="segmented-control" role="group" aria-label="Resource collection">
        <button type="button" aria-pressed={collection === 'mine'} onClick={() => setCollection('mine')}>My Subjects</button>
        <button type="button" aria-pressed={collection === 'all'} onClick={() => setCollection('all')}>All Resources</button>
      </div>
      <label className="search-field">Search resources<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
    </div>
    <LibraryStatus library={library} empty={!visible.length} />
    <div className="announcement-list">{visible.map(item => {
      const href = externalLink(item.external_url)
      return <article className="announcement-card" key={item.id}>
        <h2>{item.title}</h2>
        <p>{item.category}{item.subject && <> · <span className="font-mono">{item.subject}</span></>}</p>
        {item.description && <p>{item.description}</p>}
        {item.resource_type === 'link' ? href && <a className="secondary-button" href={href} target="_blank" rel="noopener noreferrer">Open resource</a> :
          download?.id === item.id && download.url
            ? <a className="secondary-button" href={download.url} onClick={() => window.setTimeout(() => setDownload(undefined), 0)}>Download file</a>
            : <button className="secondary-button" type="button" disabled={download?.id === item.id && !download.error}
                onClick={() => void prepareDownload(item.id)}>{download?.id === item.id && !download.error ? 'Preparing download…' : 'Get download link'}</button>}
        {download?.id === item.id && download.error && <p role="alert">{download.error}</p>}
      </article>
    })}</div>
    {library.more && <button className="secondary-button" type="button" disabled={library.loading} onClick={library.next}>Load more</button>}
  </>
}

function useResourceLibrary(token?: string) {
  const [page, setPage] = useState(0)
  const [previous, setPrevious] = useState<Resource[]>([])
  const result = usePortalData<ResourcePage>(`resources?page=${page}`, token)
  return {
    ...result, items: [...previous, ...(result.data?.resources ?? [])], more: Boolean(result.data?.more),
    next: () => { if (result.data?.more) { setPrevious([...previous, ...result.data.resources]); setPage(page + 1) } },
    restart: () => { setPage(0); setPrevious([]); result.reload() },
  }
}

function LibraryStatus({ library, empty }: { library: ReturnType<typeof useResourceLibrary>; empty: boolean }) {
  if (library.loading) return <p role="status">Loading resources…</p>
  if (library.error) return <p role="alert">{library.error} <button type="button" className="text-button" onClick={library.reload}>Retry</button></p>
  return empty ? <p role="status">No resources match this view.</p> : null
}

const empty = { title: '', description: '', category: '', subject: '', resource_type: 'link', external_url: '', status: 'draft' }

export function AdminResources({ token }: { token: string }) {
  const library = useResourceLibrary(token)
  const [editing, setEditing] = useState<Resource>()
  const [draft, setDraft] = useState(empty)
  const [file, setFile] = useState<File>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [fileInputKey, setFileInputKey] = useState(0)
  const change = (key: keyof typeof empty, value: string) => setDraft(current => ({ ...current, [key]: value }))

  function edit(item?: Resource) {
    setEditing(item)
    setDraft(item ? { ...item, subject: item.subject ?? '', external_url: item.external_url ?? '' } : empty)
    setFile(undefined)
    setFileInputKey(value => value + 1)
    setNotice('')
    setError('')
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      let uploadPath: string | undefined
      if (draft.resource_type === 'file' && file) {
        const extension = file.name.split('.').at(-1)?.toLowerCase() ?? ''
        if (!supabase || !Object.hasOwn(resourceMimeTypes, extension) || !file.size || file.size > resourceFileLimit)
          throw new Error('Choose a supported PDF or Office file up to 10 MiB.')
        const upload = await portalApi<{ token: string; path: string }>('resources', token, { action: 'prepare-upload', extension, size: file.size })
        const result = await supabase.storage.from(resourceBucket).uploadToSignedUrl(upload.path, upload.token, file,
          { contentType: resourceMimeTypes[extension as keyof typeof resourceMimeTypes] })
        if (result.error) throw new Error('The file could not be uploaded. Try again.')
        uploadPath = upload.path
      }
      await portalApi('resources', token, { ...draft, id: editing?.id, updated_at: editing?.updated_at, action: 'save', uploadPath })
      edit()
      setNotice('Resource saved.')
      library.restart()
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The resource could not be saved.') }
    finally { setBusy(false) }
  }

  async function remove(item: Resource) {
    if (busy || !window.confirm(`Delete “${item.title}”?`)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await portalApi('resources', token, { action: 'delete', id: item.id, updated_at: item.updated_at })
      if (editing?.id === item.id) edit()
      setNotice('Resource deleted.')
      library.restart()
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The resource could not be deleted.') }
    finally { setBusy(false) }
  }

  return <>
    <header className="page-heading"><h1>Manage academic resources</h1><p>Publish links and private files for approved students.</p></header>
    <form className="registration-panel" onSubmit={event => void save(event)}>
      <h2>{editing ? 'Edit resource' : 'Add resource'}</h2>
      <fieldset className="registration-name-grid" disabled={busy}>
        <label>Title<input value={draft.title} required maxLength={150} onChange={e => change('title', e.target.value)} /></label>
        <label>Category<input value={draft.category} required maxLength={80} onChange={e => change('category', e.target.value)} /></label>
        <label>Subject code (optional)<input value={draft.subject} maxLength={40} onChange={e => change('subject', e.target.value)} /></label>
        <label>Description<textarea value={draft.description} maxLength={2000} onChange={e => change('description', e.target.value)} /></label>
        <label>Type<select value={draft.resource_type} onChange={e => change('resource_type', e.target.value)}><option value="link">External link</option><option value="file">Private file</option></select></label>
        <label>Status<select value={draft.status} onChange={e => change('status', e.target.value)}><option value="draft">Draft</option><option value="published">Published</option></select></label>
        {draft.resource_type === 'link' ? <label>HTTPS link<input type="url" value={draft.external_url} required onChange={e => change('external_url', e.target.value)} /></label> :
          <label>{editing?.resource_type === 'file' ? 'Replace file (optional)' : 'Resource file'}<input key={fileInputKey} type="file"
            accept={Object.keys(resourceMimeTypes).map(ext => `.${ext}`).join(',')} required={editing?.resource_type !== 'file'}
            onChange={e => setFile(e.target.files?.[0])} /></label>}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <div className="registration-actions"><button type="submit" className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save resource'}</button>
        {editing && <button type="button" className="secondary-button" disabled={busy} onClick={() => edit()}>Cancel</button>}</div>
    </form>
    <LibraryStatus library={library} empty={!library.items.length} />
    <div className="announcement-list">{library.items.map(item => <article className="announcement-card" key={item.id}>
      <h2>{item.title}</h2><p>{item.status === 'published' ? 'Published' : 'Draft'} · {item.category}</p>
      <div className="registration-actions">
        <button type="button" className="secondary-button" disabled={busy} onClick={() => edit(item)}>Edit resource</button>
        <button type="button" className="button button--destructive" disabled={busy} onClick={() => void remove(item)}>Delete resource</button>
      </div>
    </article>)}</div>
    {library.more && <button className="secondary-button" type="button" onClick={library.next}>Load more</button>}
  </>
}
