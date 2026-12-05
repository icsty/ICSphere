import { useState, type ChangeEvent } from 'react'
import { UserRound } from 'lucide-react'
import { usePortalData } from '../hooks/usePortalData'
import { portalApi } from '../lib/portalApi'

async function thumbnail(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > 10 * 1024 * 1024)
    throw new Error('Choose a JPEG, PNG, or WebP image up to 10 MiB.')
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    const context = canvas.getContext('2d')
    if (!context) throw new Error('The image could not be prepared.')
    const size = Math.min(bitmap.width, bitmap.height)
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, 256, 256)
    context.drawImage(bitmap, (bitmap.width - size) / 2, (bitmap.height - size) / 2, size, size, 0, 0, 256, 256)
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1]
  } finally { bitmap.close() }
}

export function ProfilePhoto({ token, initials }: { token?: string; initials: string }) {
  const profile = usePortalData<{ url: string | null }>('avatar', token)
  const [failedUrl, setFailedUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>()

  async function save(file?: File) {
    if (!token || busy) return
    setBusy(true)
    setNotice(undefined)
    try {
      await portalApi('avatar', token, file ? { action: 'upload', image: await thumbnail(file) } : { action: 'remove' })
      setFailedUrl('')
      profile.reload()
      setNotice({ text: file ? 'Profile photo saved.' : 'Profile photo removed.' })
    } catch (error) { setNotice({ text: error instanceof Error ? error.message : 'The profile photo could not be saved.', error: true }) }
    finally { setBusy(false) }
  }

  function select(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (file) void save(file)
    event.target.value = ''
  }

  return <div className="profile-photo">
    <div className="profile-avatar" aria-hidden="true">
      {profile.data?.url && profile.data.url !== failedUrl
        ? <img src={profile.data.url} alt="" referrerPolicy="no-referrer" onError={() => setFailedUrl(profile.data?.url || '')} />
        : initials || <UserRound className="ui-icon" />}
    </div>
    {token && <details className="profile-photo-controls">
      <summary>Profile photo</summary>
      <label>Choose a profile photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={select} disabled={busy} /></label>
      {profile.data?.url && <button type="button" className="text-button" disabled={busy} onClick={() => void save()}>Remove photo</button>}
      {profile.error && <p role="alert">{profile.error} <button type="button" className="text-button" onClick={profile.reload}>Retry</button></p>}
      {busy && <p role="status">Updating photo…</p>}
      {notice && <p role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
    </details>}
  </div>
}
