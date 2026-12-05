import { api, authorize, readJson, RequestError } from '../server/request.ts'
import { helpTopics } from '../src/lib/helpTopics.ts'

export default api(async (request, send) => {
  const { database, application, accountId } = await authorize(request)
  if (!application) throw new RequestError(403, 'An approved student account is required.')
  const input = await readJson(request, 1024)
  const topic = helpTopics.find(entry => entry.page === input.topic)
  if (!topic) throw new RequestError(400, 'Choose a topic from the ICSphere help catalog.')
  const fallback = () => send(200, { answer: topic.answer, source: 'guide' })
  const key = process.env.OPENROUTER_API_KEY
  const model = process.env.OPENROUTER_MODEL
  if (!key || !model) return fallback()
  const quota = await database.rpc('consume_assistant_request', { p_user: accountId })
  if (quota.error || quota.data !== true) return fallback()
  try {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model, max_completion_tokens: 220, temperature: 0.2, provider: { data_collection: 'deny' },
        messages: [
          { role: 'system', content: 'Explain only the supplied ICSphere portal guidance in at most two short plain-text sentences. Do not invent university policies, class information, deadlines, approvals or links. Refer the student to the corresponding portal page for official details.' },
          { role: 'user', content: topic.answer },
        ],
      }),
    })
    if (!response.ok) return fallback()
    const result = await response.json() as { choices?: { message?: { content?: unknown } }[] }
    const answer = result.choices?.[0]?.message?.content
    if (typeof answer !== 'string' || !answer.trim() || answer.length > 1400) return fallback()
    send(200, { answer: answer.trim(), source: 'ai' })
  } catch { fallback() }
})
