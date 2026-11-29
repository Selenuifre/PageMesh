import { useCallback, useEffect, useRef, useState } from 'react'

type Status = 'idle' | 'saving' | 'saved' | 'error'
type Flush = () => Promise<void>
const editors = new Set<{ facetId?: string; flush: Flush }>()

export async function flushEditors(facetIds?: string[]): Promise<void> {
  await Promise.all([...editors].filter(({ facetId }) => !facetIds || (facetId && facetIds.includes(facetId))).map(({ flush }) => flush()))
}

export function registerWindowSave(flush: Flush, facetId?: string): () => void {
  const entry = { flush, facetId }
  editors.add(entry)
  return () => { editors.delete(entry) }
}

export function useContentSave(facetId: string, onSave: (content: string) => Promise<void>, delay = 0) {
  const [status, setStatus] = useState<Status>('idle')
  const save = useRef(onSave)
  const pending = useRef<{ content: string } | null>(null)
  const writing = useRef<Promise<void> | null>(null)
  const timer = useRef<number | undefined>(undefined)
  save.current = onSave

  const flush: Flush = useCallback(async () => {
    window.clearTimeout(timer.current)
    if (writing.current) return writing.current
    if (!pending.current) return
    setStatus('saving')
    const drain = (async () => {
      while (pending.current) {
        const next = pending.current
        await save.current(next.content)
        if (pending.current === next) pending.current = null
      }
    })()
    writing.current = drain
    try {
      await drain
      setStatus('saved')
    } catch (error) {
      setStatus('error')
      throw error
    } finally {
      writing.current = null
    }
  }, [])

  const schedule = useCallback((content: string) => {
    pending.current = { content }
    window.clearTimeout(timer.current)
    setStatus('saving')
    if (delay) timer.current = window.setTimeout(() => void flush().catch(() => undefined), delay)
    else void flush().catch(() => undefined)
  }, [delay, flush])

  useEffect(() => {
    const entry = { facetId, flush }
    editors.add(entry)
    return () => {
      void flush().catch(console.error).finally(() => editors.delete(entry))
    }
  }, [facetId, flush])

  useEffect(() => {
    if (status !== 'saved') return
    const hide = window.setTimeout(() => setStatus((current) => current === 'saved' ? 'idle' : current), 1550)
    return () => window.clearTimeout(hide)
  }, [status])

  return { status, schedule, flush }
}
