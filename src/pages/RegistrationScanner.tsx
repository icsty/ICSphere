import { useEffect, useRef, useState } from 'react'
import { ImageQualityError } from '../lib/scanner/image'
import { rules } from '../lib/scanner/registrationFormRules'
import type { ScanResult } from '../lib/scanner/registrationForm'
import { scanRegistrationPhoto, StudentNumberMismatchError } from '../lib/scanner/scanPhoto'
import RegistrationScanResults, { PhotoPreview } from './RegistrationScanResults'
import type { RegistrationSubmissionProps } from './RegistrationSubmission'

export default function RegistrationScanner({ expectedNumber, submission }: { expectedNumber?: string; submission?: RegistrationSubmissionProps }) {
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [result, setResult] = useState<ScanResult | null>(null)
  const [busy, setBusy] = useState(false)
  const galleryInput = useRef<HTMLInputElement>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const chooseButton = useRef<HTMLButtonElement>(null)
  const scanButton = useRef<HTMLButtonElement>(null)
  const scanStatus = useRef<HTMLParagraphElement>(null)
  const nextFocus = useRef<'choose' | 'scan' | null>(null)

  useEffect(() => {
    if (busy) {
      scanStatus.current?.focus()
      return
    }
    const control = nextFocus.current === 'choose' ? chooseButton : nextFocus.current === 'scan' ? scanButton : null
    control?.current?.focus()
    nextFocus.current = null
  }, [busy, file, result, error])

  async function scan() {
    if (!file || busy) return
    setBusy(true)
    setError('')
    try {
      setResult(await scanRegistrationPhoto(file, expectedNumber))
    } catch (error) {
      if (error instanceof ImageQualityError || error instanceof StudentNumberMismatchError) {
        nextFocus.current = 'choose'
        setFile(null)
        setError(error.message)
      } else {
        nextFocus.current = 'scan'
        setError('Scanning could not finish. Check your connection and try again.')
      }
    } finally {
      setBusy(false)
    }
  }

  function chooseFile(input: HTMLInputElement) {
    const photo = input.files?.[0]
    input.value = ''
    if (!photo) return
    if (!photo.type.startsWith('image/') || !photo.size || photo.size > rules.image.maxFileBytes) {
      nextFocus.current = 'choose'
      setFile(null)
      setError('Choose a photo up to 25 MB.')
      return
    }
    nextFocus.current = 'scan'
    setFile(photo)
    setError('')
  }

  function resetScan() {
    nextFocus.current = 'choose'
    setFile(null)
    setResult(null)
    setError('')
  }

  if (busy) return <div className="scanner-progress">
    <p id="scanner-progress-label" ref={scanStatus} tabIndex={-1}>Scanning registration form…</p>
    <div className="scanner-progress-track" role="progressbar" aria-labelledby="scanner-progress-label" />
  </div>

  if (result && file) return <RegistrationScanResults result={result} file={file} expectedNumber={expectedNumber} onReset={resetScan} submission={submission} />

  return <section className="scanner-workspace" aria-label="Scan registration form">
    <input ref={galleryInput} type="file" accept="image/*" hidden onChange={event => chooseFile(event.currentTarget)} />
    <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={event => chooseFile(event.currentTarget)} />
    {file ? <div className="scanner-stage"><PhotoPreview file={file} /></div> : <div className="scanner-empty">
      <h2>Add your Registration/Assessment Form</h2>
      <p>Use the full RTU Registration/Assessment Form. Include the university heading, the Student Number label, the program code, and every subject row.</p>
    </div>}
    {error && <p role="alert" className="scanner-feedback">{error}</p>}
    <div className="scanner-toolbar">
      {file && <button ref={scanButton} type="button" className="primary-button" onClick={() => void scan()}>{error ? 'Retry scan' : 'Scan form'}</button>}
      <div className="scanner-photo-actions">
        <button ref={chooseButton} type="button" className={file ? 'secondary-button' : 'primary-button'} onClick={() => galleryInput.current?.click()}>{file ? 'Change photo' : 'Choose photo'}</button>
        <button type="button" className="secondary-button" onClick={() => cameraInput.current?.click()}>Take photo</button>
      </div>
    </div>
    <p className="scanner-privacy">{submission ? 'Scanning runs on your device. Your photo is sent privately when you submit it for review.' : 'Your photo and scan results stay on this device.'}</p>
  </section>
}
