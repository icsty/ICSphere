import type { PaddleOCR } from '@paddleocr/paddleocr-js'
import { loadModelArchives } from './modelAssets.ts'
import type { OcrLine } from './registrationForm.ts'
import { rules } from './registrationFormRules.ts'

type Engine = Awaited<ReturnType<typeof PaddleOCR.create>>
export type RecognitionStage = 'getting-ocr-ready' | 'reading-text'
let session: Promise<Engine> | undefined

async function initialize() {
  const [{ PaddleOCR }, archives] = await Promise.all([
    import('@paddleocr/paddleocr-js'), loadModelArchives(),
  ])
  const urls = archives.map(blob => URL.createObjectURL(blob))
  try {
    return await PaddleOCR.create({
      textDetectionModelName: 'PP-OCRv5_mobile_det',
      textRecognitionModelName: 'PP-OCRv5_mobile_rec',
      textDetectionModelAsset: { url: urls[0] },
      textRecognitionModelAsset: { url: urls[1] },
      worker: true,
      ortOptions: {
        backend: 'wasm', numThreads: 1,
        // Matches the runtime embedded in the SDK's distributed worker.
        wasmPaths: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.3/dist/',
      },
    })
  } finally {
    urls.forEach(url => URL.revokeObjectURL(url))
  }
}

export async function recognize(image: ImageData, { signal, onStage }: {
  signal?: AbortSignal; onStage?: (stage: RecognitionStage) => void
} = {}): Promise<OcrLine[]> {
  onStage?.('getting-ocr-ready')
  session ??= initialize().catch(error => {
    session = undefined
    throw error
  })
  const engine = await session
  signal?.throwIfAborted()
  onStage?.('reading-text')
  try {
    // Only a local worker receives pixels. No scan result belongs in a network request or log.
    const [result] = await engine.predict(image, {
      textDetLimitSideLen: rules.image.maxSide,
      textDetLimitType: 'max',
      textDetMaxSideLimit: rules.image.maxSide,
    })
    return result.items
  } catch (error) {
    session = undefined
    await engine.dispose()
    throw error
  }
}
