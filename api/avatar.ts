import { api, authorize, readJson, RequestError } from '../server/request.ts'

const maximum = 512 * 1024

export default api(async (request, send) => {
  const { database, user, application } = await authorize(request)
  if (!application) throw new RequestError(403, 'An approved student account is required.')
  const photos = database.storage.from('profile-photos')
  const path = `${user.id}/avatar.jpg`
  if (request.method === 'GET') {
    const files = await photos.list(user.id, { limit: 1, search: 'avatar.jpg' })
    if (files.error) throw new RequestError(503, 'Profile photos are unavailable.')
    if (!files.data.some(file => file.name === 'avatar.jpg')) { send(200, { url: null }); return }
    const signed = await photos.createSignedUrl(path, 120)
    if (signed.error) throw new RequestError(503, 'The profile photo could not be opened.')
    send(200, { url: signed.data.signedUrl })
    return
  }
  const input = await readJson(request, 700000)
  if (input.action === 'remove') {
    const removed = await photos.remove([path])
    if (removed.error) throw new RequestError(503, 'The profile photo could not be removed.')
    send(200, { success: true })
    return
  }
  if (input.action !== 'upload' || typeof input.image !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(input.image))
    throw new RequestError(400, 'Choose a valid profile image.')
  const bytes = Buffer.from(input.image, 'base64')
  if (bytes.length < 8 || bytes.length > maximum || !bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ||
    bytes.at(-2) !== 255 || bytes.at(-1) !== 217) throw new RequestError(400, 'Choose a JPEG profile image up to 512 KiB.')
  const uploaded = await photos.upload(path, bytes, { contentType: 'image/jpeg', upsert: true, cacheControl: '0' })
  if (uploaded.error) throw new RequestError(503, 'The profile photo could not be saved.')
  send(200, { success: true })
})
