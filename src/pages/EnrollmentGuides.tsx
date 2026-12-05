import { useState, type FormEvent } from 'react'
import { usePortalData } from '../hooks/usePortalData'
import { portalApi } from '../lib/portalApi'

const empty = { academic_term: '', title: '', instructions: '', requirements: '', official_url: '', status: 'draft' }
type Guide = Omit<typeof empty, 'official_url'> & { id: string; official_url: string | null; updated_at: string }

export function EnrollmentGuides({ token, admin = false }: { token?: string; admin?: boolean }) {
  const data = usePortalData<{ guides: Guide[] }>('enrollment', token)
  const [term, setTerm] = useState('')
  const [editing, setEditing] = useState<Guide>()
  const [draft, setDraft] = useState(empty)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; error?: boolean }>()
  const guides = data.data?.guides ?? []
  const terms = [...new Set(guides.map(guide => guide.academic_term))]
  const visible = admin || !term ? guides : guides.filter(guide => guide.academic_term === term)
  function edit(guide?: Guide) {
    setEditing(guide)
    setDraft(guide ? { ...guide, official_url: guide.official_url ?? '' } : empty)
    setMessage(undefined)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!token || busy) return
    setBusy(true)
    setMessage(undefined)
    try {
      await portalApi('enrollment', token, { ...draft, id: editing?.id, updated_at: editing?.updated_at })
      edit()
      setMessage({ text: 'Guide saved.' })
      data.reload()
    } catch (failure) { setMessage({ text: failure instanceof Error ? failure.message : 'The guide could not be saved.', error: true }) }
    finally { setBusy(false) }
  }

  function field(key: keyof typeof empty, value: string) { setDraft(current => ({ ...current, [key]: value })) }

  return <>
    <header className="page-heading"><h1>{admin ? 'Manage enrollment guides' : 'Enrollment information'}</h1>
      <p>{admin ? 'Prepare and publish procedures by academic term.' : 'Find enrollment procedures and requirements by academic term.'}</p></header>
    {admin ? <form className="registration-panel" onSubmit={event => void save(event)}>
      <h2>{editing ? 'Edit guide' : 'Add guide'}</h2>
      <fieldset className="registration-name-grid" disabled={busy}>
        <label>Academic term<input value={draft.academic_term} required maxLength={80} onChange={e => field('academic_term', e.target.value)} /></label>
        <label>Title<input value={draft.title} required maxLength={150} onChange={e => field('title', e.target.value)} /></label>
        <label>Instructions<textarea value={draft.instructions} required maxLength={8000} rows={6} onChange={e => field('instructions', e.target.value)} /></label>
        <label>Requirements<textarea value={draft.requirements} maxLength={4000} rows={6} onChange={e => field('requirements', e.target.value)} /></label>
        <label>Official HTTPS link (optional)<input type="url" value={draft.official_url} onChange={e => field('official_url', e.target.value)} /></label>
        <label>Status<select value={draft.status} onChange={e => field('status', e.target.value)}><option value="draft">Draft</option><option value="published">Published</option></select></label>
      </fieldset>
      {message && <p role={message.error ? 'alert' : 'status'}>{message.text}</p>}
      <div className="registration-actions"><button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save guide'}</button>
        {editing && <button type="button" className="secondary-button" disabled={busy} onClick={() => edit()}>Cancel</button>}</div>
    </form> : terms.length > 0 && <div className="screen-toolbar"><label className="filter-field">Academic term
      <select value={term} onChange={e => setTerm(e.target.value)}><option value="">All terms</option>{terms.map(value => <option key={value}>{value}</option>)}</select>
    </label></div>}
    {data.error ? <p role="alert">{data.error} <button type="button" className="text-button" onClick={data.reload}>Retry</button></p> :
      data.loading ? <p role="status">Loading enrollment guides…</p> : !visible.length && <p>No enrollment guides are available for this view.</p>}
    <div className="announcement-list">{visible.map(guide => <article key={guide.id} className="announcement-card">
      <h2>{guide.title}</h2><p>{guide.academic_term}{admin && ` · ${guide.status}`}</p>
      {admin ? <button className="secondary-button" type="button" disabled={busy} onClick={() => edit(guide)}>Edit guide</button> : <>
        <p className="whitespace-pre-wrap">{guide.instructions}</p>
        {guide.requirements && <><h3>Requirements</h3><p className="whitespace-pre-wrap">{guide.requirements}</p></>}
        {guide.official_url?.startsWith('https://') && <a href={guide.official_url} target="_blank" rel="noopener noreferrer" className="secondary-button">Open official link</a>}
      </>}
    </article>)}</div>
    {!admin && token && <section className="registration-panel mt-6" aria-labelledby="enrollment-video-title">
      <h2 id="enrollment-video-title">Official enrollment video guide</h2>
      <div className="aspect-video w-full overflow-hidden rounded-xl border border-border">
        <iframe
          src="https://drive.google.com/file/d/1qGuENVWn1s9jVLCB4lYLhKxqvr7s91oK/preview"
          title="Official RTU Enrollment Guide"
          className="h-full w-full border-0"
          allow="encrypted-media; picture-in-picture"
          allowFullScreen
          loading="lazy"
        />
      </div>
    </section>}
  </>
}
