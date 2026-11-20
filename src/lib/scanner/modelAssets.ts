const release = 'https://paddle-model-ecology.bj.bcebos.com/paddlex/official_inference_model/paddle3.0.0/'
const models = [
  { name: 'PP-OCRv5_mobile_det', bytes: 4843520, sha256: '781056046c9ed77a15c94681605db6a0f62317c2e9cce6931c71da2478d4bc30' },
  { name: 'PP-OCRv5_mobile_rec', bytes: 16701440, sha256: 'f7e792bc836f36e7ef895ad47c426d75b0b75b1650caa6d63fe9418441ffba8c' },
] as const

const cacheName = 'icsphere-ocr-models-v1'
type Model = typeof models[number]

async function verified(blob: Blob, model: Model) {
  if (blob.size !== model.bytes) return false
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('') === model.sha256
}

async function loadModel(model: Model, cache: Cache | undefined) {
  const url = release + model.name + '_onnx_infer.tar'
  const key = new URL('/__ocr_cache/' + model.sha256, location.origin).href
  const cached = await cache?.match(key).catch(() => undefined)
  if (cached) {
    const blob = await cached.blob()
    if (await verified(blob, model)) return blob
    await cache?.delete(key).catch(() => undefined)
  }

  const response = await fetch(url, {
    credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(120_000),
  })
  if (!response.ok || !response.body) throw new Error('Model download failed')
  const reader = response.body.getReader()
  const bytes = new Uint8Array(model.bytes)
  let offset = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (offset + value.length > bytes.length) {
        await reader.cancel()
        throw new Error('Unexpected model size')
      }
      bytes.set(value, offset)
      offset += value.length
    }
  } finally {
    reader.releaseLock()
  }
  const blob = new Blob([bytes.subarray(0, offset)])
  if (!(await verified(blob, model))) throw new Error('Model checksum mismatch')
  await cache?.put(key, new Response(blob)).catch(() => undefined)
  return blob
}

export async function loadModelArchives() {
  const cache = typeof caches === 'undefined' ? undefined : await caches.open(cacheName).catch(() => undefined)
  const archives: Blob[] = []
  for (const model of models) archives.push(await loadModel(model, cache))
  return archives
}
