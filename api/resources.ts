import { randomUUID } from 'node:crypto'
import { api, authorize, field, httpsLink, readJson, RequestError, uuid } from '../server/request.ts'
import { hasResourceFileHeader } from '../server/resourceFiles.ts'
import { resourceBucket, resourceFileLimit, resourceMimeTypes } from '../src/lib/resourceTypes.ts'

const columns = 'id,title,description,category,subject,resource_type,external_url,status,updated_at'
const subjectCode = /^[A-Z0-9][A-Z0-9 ._-]{0,39}$/

export default api(async (request, send) => {
  const { database, user, accountId, admin } = await authorize(request)
  const resources = () => database.from('academic_resources')
  const storage = database.storage.from(resourceBucket)

  if (request.method === 'GET') {
    const filters = new URL(request.url || '/', 'https://icsphere.invalid').searchParams
    const page = Number(filters.get('page') || 0)
    if (!Number.isSafeInteger(page) || page < 0 || page > 1000) throw new RequestError(400, 'Choose a valid page.')
    const query = resources().select(columns)
    const visible = admin && filters.get('type') !== 'file' ? query : query.eq('status', 'published')
    if (filters.get('type') === 'file') visible.eq('resource_type', 'file')
    const result = await visible.order('created_at', { ascending: false })
      .order('id').range(page * 40, page * 40 + 40)
    if (result.error) throw new RequestError(503, 'Resources could not be loaded.')
    send(200, { resources: result.data.slice(0, 40), more: result.data.length > 40 })
    return
  }

  const input = await readJson(request)
  if (input.action === 'download') {
    if (!uuid(input.id)) throw new RequestError(400, 'Choose a valid resource.')
    const query = resources().select('title,file_path').eq('id', input.id).eq('resource_type', 'file')
    const file = await (admin ? query : query.eq('status', 'published')).maybeSingle()
    if (file.error) throw new RequestError(503, 'The file could not be opened.')
    if (!file.data?.file_path) throw new RequestError(404, 'This file is unavailable.')
    const path = file.data.file_path as string
    if (path.startsWith('/') || !path.split('/').every(segment => segment && segment !== '.' && segment !== '..' && !segment.includes('\\')))
      throw new RequestError(404, 'This file is unavailable.')
    const extension = path.split('.').at(-1)
    const name = String(file.data.title).replace(/[^\p{L}\p{N} ._-]/gu, '_').slice(0, 120)
    const signed = await storage.createSignedUrl(path, 60, { download: extension && Object.hasOwn(resourceMimeTypes, extension) ? `${name}.${extension}` : true })
    if (signed.error) throw new RequestError(503, 'The file could not be opened.')
    send(200, { url: signed.data.signedUrl })
    return
  }

  if (!admin) throw new RequestError(403, 'Administrator access is required.')
  if (input.action === 'prepare-upload') {
    const extension = field(input.extension, 4, 'the file extension').toLowerCase()
    if (!Object.hasOwn(resourceMimeTypes, extension) || !Number.isSafeInteger(input.size) || Number(input.size) <= 0 || Number(input.size) > resourceFileLimit)
      throw new RequestError(400, 'Choose a supported PDF or Office file up to 10 MiB.')
    const path = `${user.id}/${randomUUID()}.${extension}`
    const result = await storage.createSignedUploadUrl(path, { upsert: false })
    if (result.error) throw new RequestError(503, 'The upload could not be authorized.')
    send(200, { path, token: result.data.token })
    return
  }
  if (input.action !== 'save' && input.action !== 'delete') throw new RequestError(400, 'Choose a resource action.')
  const id = input.id
  if ((id !== undefined || input.action === 'delete') && !uuid(id)) throw new RequestError(400, 'Choose a valid resource.')
  const current = id ? await resources().select('file_path,updated_at').eq('id', id).maybeSingle() : null
  if (current?.error) throw new RequestError(503, 'The resource could not be loaded.')
  if (id && !current?.data) throw new RequestError(404, 'The resource no longer exists.')
  if (current?.data && current.data.updated_at !== input.updated_at) throw new RequestError(409, 'The resource changed. Reload it before continuing.')

  async function removeUnusedFile(path: string | null | undefined) {
    if (!path) return
    const references = await resources().select('id').eq('file_path', path).limit(1)
    if (!references.error && references.data.length === 0) await storage.remove([path])
  }

  if (input.action === 'delete') {
    const removed = await resources().delete().eq('id', id).eq('updated_at', current!.data!.updated_at).select('id').maybeSingle()
    if (removed.error) throw new RequestError(503, 'The resource could not be deleted.')
    if (!removed.data) throw new RequestError(409, 'The resource changed. Reload it before continuing.')
    await removeUnusedFile(current!.data!.file_path)
    send(200, { success: true })
    return
  }

  const title = field(input.title, 150, 'the title')
  const description = field(input.description, 2000, 'the description', false)
  const category = field(input.category, 80, 'the category')
  const subject = field(input.subject, 40, 'the subject code', false).toUpperCase()
  if (subject && !subjectCode.test(subject)) throw new RequestError(400, 'Enter a valid course code.')
  const type = input.resource_type
  const status = input.status
  if ((type !== 'file' && type !== 'link') || (status !== 'draft' && status !== 'published'))
    throw new RequestError(400, 'Choose a resource type and publication status.')

  let filePath = type === 'file' ? current?.data?.file_path ?? null : null
  if (type === 'file' && typeof input.uploadPath === 'string' && input.uploadPath) {
    const [owner, name, extra] = input.uploadPath.split('/')
    const [fileId, extension, suffix] = (name || '').split('.')
    if (owner !== user.id || extra !== undefined || suffix !== undefined || !uuid(fileId) || !extension || !Object.hasOwn(resourceMimeTypes, extension))
      throw new RequestError(400, 'Upload a file for this resource.')
    const object = await storage.download(input.uploadPath)
    if (object.error || !object.data || !object.data.size || object.data.size > resourceFileLimit ||
      object.data.type !== resourceMimeTypes[extension as keyof typeof resourceMimeTypes] ||
      !(await hasResourceFileHeader(object.data, extension)))
      throw new RequestError(400, 'The uploaded file is unavailable or has an unsupported type.')
    filePath = input.uploadPath
  }
  if (type === 'file' && !filePath) throw new RequestError(400, 'Choose a file to upload.')
  const record = {
    title, description, category, subject: subject || null, resource_type: type, status,
    file_path: filePath, external_url: type === 'link' ? httpsLink(input.external_url) : null,
    updated_at: new Date().toISOString(),
  }
  const query = id
    ? resources().update(record).eq('id', id).eq('updated_at', current!.data!.updated_at)
    : resources().insert({ ...record, created_by: accountId })
  const saved = await query.select(columns).maybeSingle()
  if (saved.error) throw new RequestError(503, 'The resource could not be saved.')
  if (!saved.data) throw new RequestError(409, 'The resource changed. Reload it before saving.')
  if (current?.data?.file_path !== filePath) await removeUnusedFile(current?.data?.file_path)
  send(200, { resource: saved.data })
})
