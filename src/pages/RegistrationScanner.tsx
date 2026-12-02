import { useEffect, useId, useRef, useState, type DragEvent } from 'react'
import { ImageQualityError } from '../lib/scanner/image'
import { rules } from '../lib/scanner/registrationFormRules'
import type { ScanResult } from '../lib/scanner/registrationForm'
import { scanRegistrationPhoto, StudentNumberMismatchError, type ScanStage } from '../lib/scanner/scanPhoto'
import RegistrationScanResults, { PhotoPreview, ViewForm } from './RegistrationScanResults'
import type { RegistrationSubmissionProps } from './RegistrationSubmission'

const photoLimitMiB = rules.image.maxFileBytes / (1024 * 1024)
const stageLabels: Record<ScanStage, string> = {
  'preparing-photo': 'Preparing the photo…',
  'getting-ocr-ready': 'Getting text recognition ready…',
  'reading-text': 'Reading text from the form…',
  'checking-details': 'Checking the scanned details…',
  'rechecking-details': 'Reading parts of the form again…',
}

type ScanState =
  | { status: 'scanning'; stage: ScanStage }
  | { status: 'cancelling' }
  | { status: 'cancelled' }
  | { status: 'failed'; message: string }

async function validatePhoto(photo: File) {
  if (!photo.type.startsWith('image/')) return 'This file is not a supported image. Choose a JPEG, PNG, or another image your browser can open.'
  if (!photo.size) return 'This image file is empty. Choose a different photo.'
  if (photo.size > rules.image.maxFileBytes) return `This photo exceeds the ${photoLimitMiB} MiB limit. Choose a smaller photo.`
  try {
    const bitmap = await createImageBitmap(photo)
    bitmap.close()
    return ''
  } catch {
    return 'This photo could not be opened. It may be corrupted or in a format your browser cannot read. Try a JPEG or PNG.'
  }
}

export default function RegistrationScanner({ expectedNumber, submission }: { expectedNumber?: string; submission?: RegistrationSubmissionProps }) {
  const progressId = useId()
  const [file, setFile] = useState<File | null>(null)
  const [selectionError, setSelectionError] = useState('')
  const [checkingPhoto, setCheckingPhoto] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [result, setResult] = useState<ScanResult | null>(null)
  const [scanState, setScanState] = useState<ScanState | null>(null)
  const galleryInput = useRef<HTMLInputElement>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const chooseButton = useRef<HTMLButtonElement>(null)
  const scanButton = useRef<HTMLButtonElement>(null)
  const progressHeading = useRef<HTMLHeadingElement>(null)
  const nextFocus = useRef<'choose' | 'scan' | null>(null)
  const selectionAttempt = useRef<symbol | null>(null)
  const scanAttempt = useRef<AbortController | null>(null)
  const dragDepth = useRef(0)
  const scanning = scanState?.status === 'scanning' || scanState?.status === 'cancelling'
  const dropActive = dragging && !scanning

  useEffect(() => () => {
    selectionAttempt.current = null
    scanAttempt.current?.abort()
    scanAttempt.current = null
  }, [])

  useEffect(() => {
    if (scanning) {
      progressHeading.current?.focus()
    } else if (!checkingPhoto && nextFocus.current) {
      const control = nextFocus.current === 'choose' ? chooseButton : scanButton
      control.current?.focus()
      nextFocus.current = null
    }
  }, [checkingPhoto, file, result, scanning])

  async function selectPhoto(photos: FileList | null) {
    if (!photos?.length || scanAttempt.current) return
    const attempt = Symbol()
    selectionAttempt.current = attempt
    setSelectionError('')
    setCheckingPhoto(true)

    const photo = photos[0]
    const problem = photos.length === 1 ? await validatePhoto(photo) : 'Add one photo at a time.'
    if (selectionAttempt.current !== attempt) return
    selectionAttempt.current = null
    if (problem) {
      setSelectionError(problem)
    } else {
      nextFocus.current = 'scan'
      setFile(photo)
      setScanState(null)
    }
    setCheckingPhoto(false)
  }

  function chooseFile(input: HTMLInputElement) {
    void selectPhoto(input.files)
    input.value = ''
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    if (scanAttempt.current) return
    dragDepth.current++
    setDragging(true)
  }

  function handleDragLeave() {
    if (dragDepth.current > 0) dragDepth.current--
    if (!dragDepth.current) setDragging(false)
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = scanAttempt.current ? 'none' : 'copy'
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    void selectPhoto(event.dataTransfer.files)
  }

  async function scan() {
    if (!file || scanAttempt.current || selectionAttempt.current) return
    const attempt = new AbortController()
    scanAttempt.current = attempt
    setSelectionError('')
    setScanState({ status: 'scanning', stage: 'preparing-photo' })
    try {
      const scanned = await scanRegistrationPhoto(file, expectedNumber, {
        signal: attempt.signal,
        onStage: stage => {
          if (!attempt.signal.aborted) setScanState({ status: 'scanning', stage })
        },
      })
      if (!attempt.signal.aborted) {
        setResult(scanned)
        setScanState(null)
      }
    } catch (error) {
      if (!attempt.signal.aborted) {
        nextFocus.current = 'scan'
        const message = error instanceof ImageQualityError || error instanceof StudentNumberMismatchError
          ? error.message
          : 'Try scanning again. If it keeps failing, check your connection or choose a new photo.'
        setScanState({ status: 'failed', message })
      }
    } finally {
      if (scanAttempt.current === attempt) {
        scanAttempt.current = null
        if (attempt.signal.aborted) {
          nextFocus.current = 'scan'
          setScanState({ status: 'cancelled' })
        }
      }
    }
  }

  function cancelScan() {
    const attempt = scanAttempt.current
    if (!attempt || attempt.signal.aborted) return
    attempt.abort()
    setScanState({ status: 'cancelling' })
  }

  function resetScan() {
    nextFocus.current = 'choose'
    setFile(null)
    setResult(null)
    setSelectionError('')
    setScanState(null)
  }

  if (result && file) return <RegistrationScanResults result={result} file={file} expectedNumber={expectedNumber} onReset={resetScan} submission={submission} />

  return <section className="scanner-workspace" aria-label="Scan registration form">
    <input ref={galleryInput} type="file" accept="image/*" hidden onChange={event => chooseFile(event.currentTarget)} />
    <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={event => chooseFile(event.currentTarget)} />
    <div className="scanner-intake" data-dragging={dropActive || undefined} data-scanning={scanning || undefined} onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave} onDragOver={handleDragOver} onDrop={handleDrop}>
      <div className="scanner-photo-heading">
        <div>
          <h2>{file ? 'Selected photo' : 'Add your Registration/Assessment Form'}</h2>
          {file && <p className="scanner-filename"><bdi>{file.name}</bdi></p>}
        </div>
        {file && <ViewForm file={file} disabled={scanning} />}
      </div>
      <p className="scanner-drop-hint">{dropActive ? 'Drop the photo here.' : file ? 'Drop a new photo here to replace it.' : 'Drag and drop your form photo here.'}</p>
      <div className="scanner-photo-actions">
        <button ref={chooseButton} type="button" disabled={scanning} className={file ? 'secondary-button' : 'primary-button'} onClick={() => galleryInput.current?.click()}>{file ? 'Replace photo' : 'Choose photo'}</button>
        <button type="button" className="secondary-button" disabled={scanning} onClick={() => cameraInput.current?.click()}>{file ? 'Retake photo' : 'Take photo'}</button>
      </div>
      {checkingPhoto && <p className="scanner-caption" role="status">Checking the photo…</p>}
      {selectionError && <p className="scanner-feedback" role="alert">{selectionError}</p>}
      {file && <div className="scanner-stage"><PhotoPreview file={file} /></div>}
    </div>

    {scanning && <div className="scanner-progress">
      <h3 id={progressId} ref={progressHeading} tabIndex={-1}>Scanning registration form</h3>
      <p role="status">{scanState.status === 'cancelling' ? 'Stopping the scan…' : stageLabels[scanState.stage]}</p>
      <div className="scanner-progress-track" role="progressbar" aria-labelledby={progressId} />
      <p className="scanner-caption">{scanState.status === 'cancelling'
        ? 'Please wait for the current step to finish. Your photo is kept.'
        : 'The first scan may take longer while text recognition (OCR) resources load.'}</p>
      <button className="secondary-button" type="button" disabled={scanState.status === 'cancelling'} onClick={cancelScan}>Cancel scan</button>
    </div>}
    {scanState?.status === 'failed' && <div className="scanner-feedback" role="alert"><strong>Scan failed</strong><p>{scanState.message}</p></div>}
    {scanState?.status === 'cancelled' && <p role="status" className="scanner-caption">Scan cancelled. Your photo is ready to scan again.</p>}
    {file && !scanning && <div className="scanner-toolbar">
      <button ref={scanButton} type="button" className="primary-button" disabled={checkingPhoto} onClick={() => void scan()}>{scanState?.status === 'failed' ? 'Retry scan' : 'Scan form'}</button>
    </div>}
    <p className="scanner-privacy">{submission ? 'Scanning runs on your device. Your photo is sent privately when you submit it for review.' : 'Your photo and scan results stay on this device.'}</p>
  </section>
}
