import { api, authorize, field, httpsLink, readJson, RequestError, uuid } from '../server/request.ts'

const columns = 'id,academic_term,title,instructions,requirements,official_url,status,updated_at'

export default api(async (request, send) => {
  const { database, admin, accountId } = await authorize(request)
  if (request.method === 'GET') {
    const query = database.from('enrollment_guides').select(columns)
    const result = await (admin ? query : query.eq('status', 'published')).order('updated_at', { ascending: false })
    if (result.error) throw new RequestError(503, 'Enrollment guides could not be loaded.')
    send(200, { guides: result.data })
    return
  }
  if (!admin) throw new RequestError(403, 'Administrator access is required.')
  const input = await readJson(request)
  const id = input.id
  if (id !== undefined && (!uuid(id) || typeof input.updated_at !== 'string')) throw new RequestError(400, 'Choose a valid guide.')
  const status = input.status
  if (status !== 'draft' && status !== 'published') throw new RequestError(400, 'Choose a publication status.')
  const row = {
    academic_term: field(input.academic_term, 80, 'the academic term'),
    title: field(input.title, 150, 'the guide title'),
    instructions: field(input.instructions, 8000, 'the instructions'),
    requirements: field(input.requirements, 4000, 'the requirements', false),
    official_url: input.official_url ? httpsLink(input.official_url) : null,
    status, updated_at: new Date().toISOString(), updated_by: accountId,
  }
  const guides = database.from('enrollment_guides')
  const saved = await (id ? guides.update(row).eq('id', id).eq('updated_at', input.updated_at) : guides.insert(row))
    .select(columns).maybeSingle()
  if (saved.error) throw new RequestError(503, 'The enrollment guide could not be saved.')
  if (!saved.data) throw new RequestError(409, 'The guide changed. Reload it before saving.')
  send(200, { guide: saved.data })
})
