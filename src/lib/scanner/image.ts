import { rules } from './registrationFormRules.ts'

export type ImageOptions = {
  area: number
  top?: number
  horizontal?: readonly [number, number]
  upscale?: number
  grayscale: boolean
  contrast: boolean
  backgroundRemoval: boolean
}

export class ImageQualityError extends Error {}

function context(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new ImageQualityError('This browser could not open the image.')
  return context
}

const gray = (data: Uint8ClampedArray, pixel: number) =>
  data[pixel * 4] * 0.299 + data[pixel * 4 + 1] * 0.587 + data[pixel * 4 + 2] * 0.114

function checkSharpness(source: HTMLCanvasElement) {
  const scale = Math.min(1, rules.image.qualitySample / Math.max(source.width, source.height))
  const sample = context(Math.round(source.width * scale), Math.round(source.height * scale))
  const { width, height } = sample.canvas
  sample.drawImage(source, 0, 0, width, height)
  const { data } = sample.getImageData(0, 0, width, height)
  let sum = 0
  let squares = 0
  let count = 0
  const margin = Math.floor(Math.min(width, height) * 0.08)
  for (let y = margin; y < height - margin; y++) {
    for (let x = margin; x < width - margin; x++) {
      const p = y * width + x
      const laplacian = 4 * gray(data, p) - gray(data, p - 1) - gray(data, p + 1) - gray(data, p - width) - gray(data, p + width)
      sum += laplacian
      squares += laplacian * laplacian
      count++
    }
  }
  sample.canvas.width = 0
  if (!count || squares / count - (sum / count) ** 2 < rules.image.minSharpness) {
    throw new ImageQualityError('Image too blurry. Retake the photo with the text in focus and good lighting.')
  }
}

function enhance(image: ImageData, options: ImageOptions) {
  const { data, width, height } = image
  if (!options.grayscale && !options.contrast && !options.backgroundRemoval) return
  const luminance = new Uint8Array(width * height)
  const histogram = new Uint32Array(256)
  for (let p = 0; p < luminance.length; p++) histogram[luminance[p] = Math.round(gray(data, p))]++
  function quantile(fraction: number) {
    let count = 0
    return histogram.findIndex(value => (count += value) >= luminance.length * fraction)
  }
  const low = options.contrast ? quantile(rules.image.darkPercentile) : 0
  const high = options.contrast ? Math.max(low + rules.image.minContrastSpan, quantile(rules.image.lightPercentile)) : 255
  // Estimate uneven paper illumination using a summed-area table.
  const stride = width + 1
  const integral = options.backgroundRemoval ? new Float64Array(stride * (height + 1)) : null
  if (integral) {
    for (let y = 1; y <= height; y++) {
      let sum = 0
      for (let x = 1; x <= width; x++) {
        sum += luminance[(y - 1) * width + x - 1]
        integral[y * stride + x] = integral[(y - 1) * stride + x] + sum
      }
    }
  }
  const radius = Math.max(1, Math.round(width * rules.image.backgroundWindow))
  for (let p = 0; p < luminance.length; p++) {
    let adjustment = 0
    if (integral) {
      const x = p % width, y = Math.floor(p / width)
      const left = Math.max(0, x - radius), right = Math.min(width, x + radius + 1)
      const top = Math.max(0, y - radius), bottom = Math.min(height, y + radius + 1)
      const area = integral[bottom * stride + right] - integral[top * stride + right] - integral[bottom * stride + left] + integral[top * stride + left]
      adjustment = Math.max(0, high - area / ((right - left) * (bottom - top)))
    }
    for (let channel = 0; channel < 3; channel++) {
      const source = options.grayscale ? luminance[p] : data[p * 4 + channel]
      data[p * 4 + channel] = (source + adjustment - low) * 255 / (high - low)
    }
  }
}

export async function prepareImage(file: File, options: ImageOptions) {
  if (!file.size || file.size > rules.image.maxFileBytes || !file.type.startsWith('image/')) {
    throw new ImageQualityError('Choose a JPEG, PNG, or other supported photo up to 25 MB.')
  }
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new ImageQualityError('This photo could not be opened. Try taking a new photo.')
  }
  try {
    if (Math.min(bitmap.width, bitmap.height) < rules.image.minSide)
      throw new ImageQualityError('Image too small. Move closer and capture the entire registration section.')
    const [left, right] = options.horizontal ?? [0, 1]
    const x = Math.round(bitmap.width * left)
    const y = Math.round(bitmap.height * (options.top ?? 0))
    const sourceWidth = Math.round(bitmap.width * right) - x
    const sourceHeight = Math.round(bitmap.height * options.area) - y
    const resizeSide = options.horizontal ? Math.max(sourceWidth, sourceHeight) : Math.max(bitmap.width, bitmap.height)
    const scale = Math.min(options.upscale ?? 1, rules.image.maxSide / resizeSide)
    const width = Math.round(sourceWidth * scale)
    const height = Math.round(sourceHeight * scale)
    const target = context(width, height)
    try {
      target.fillStyle = '#fff'
      target.fillRect(0, 0, width, height)
      target.drawImage(bitmap, x, y, sourceWidth, sourceHeight, 0, 0, width, height)
      checkSharpness(target.canvas)
      const image = target.getImageData(0, 0, width, height)
      enhance(image, options)
      return { image, pageWidth: bitmap.width, pageHeight: bitmap.height, x, y, scaleX: sourceWidth / width, scaleY: sourceHeight / height }
    } finally {
      target.canvas.width = 0
    }
  } finally {
    bitmap.close()
  }
}
