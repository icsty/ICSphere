import { useEffect, useState } from 'react'
import { portalApi } from '../lib/portalApi'

export function usePortalData<T>(path: string, token?: string) {
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ token: string; path: string; revision: number; data?: T; error?: string }>()
  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    const identity = { token, path, revision }
    void portalApi<T>(path, token, undefined, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ ...identity, data })
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setResult({ ...identity, error: error instanceof Error ? error.message : 'Try again.' })
    })
    return () => controller.abort()
  }, [path, token, revision])
  const current = result?.token === token && result?.path === path && result?.revision === revision ? result : undefined
  return { data: current?.data, error: current?.error, loading: Boolean(token && !current), reload: () => setRevision(value => value + 1) }
}
