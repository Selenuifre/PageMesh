import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import type { ReadingCheckpoint, ReadingPosition } from '@shared/reading'
import { registerWindowSave } from './contentSave'

export function useReadingPosition(
  facetId: string, ready: boolean, restore: (position: ReadingPosition | null) => void, source = ''
): (position: ReadingPosition) => void {
  const pending = useRef<ReadingCheckpoint | undefined>(undefined)
  const writing = useRef<Promise<void> | undefined>(undefined)
  const timer = useRef(0)
  const restored = useRef(false)
  const restoreRef = useRef(restore)
  restoreRef.current = restore

  const flush = useCallback(async (): Promise<void> => {
    window.clearTimeout(timer.current)
    timer.current = 0
    if (writing.current) return writing.current
    const save = async (): Promise<void> => {
      while (pending.current) {
        const value = pending.current
        const reply = await window.pagemesh.reading.save({ facetId, ...value })
        if (!reply.ok && reply.error.code !== 'FACET_NOT_FOUND' && reply.error.code !== 'PAGE_WINDOW') {
          throw new Error(reply.error.message)
        }
        if (pending.current === value) pending.current = undefined
      }
    }
    const operation = save()
    writing.current = operation
    try { await operation } finally { writing.current = undefined }
  }, [facetId])

  useLayoutEffect(() => {
    const unregister = registerWindowSave(flush, facetId)
    return () => {
      void flush().catch(console.error).finally(unregister)
    }
  }, [facetId, flush])

  useEffect(() => {
    if (!ready) return
    let active = true
    let frame = 0
    restored.current = false
    void (async () => {
      // A player may change its source without changing the content page.
      const reply = await window.pagemesh.reading.get(facetId)
      if (!active) return
      restoreRef.current(reply.ok ? reply.data : null)
      frame = requestAnimationFrame(() => { restored.current = true })
    })().catch(() => { if (active) restored.current = true })
    return () => {
      active = false
      restored.current = false
      cancelAnimationFrame(frame)
    }
  }, [facetId, ready, source])

  return useCallback((position) => {
    if (!restored.current) return
    pending.current = { position, observedAt: performance.timeOrigin + performance.now() }
    // A bounded write interval also works during a long, uninterrupted scroll.
    if (!timer.current) timer.current = window.setTimeout(() => {
      timer.current = 0
      void flush().catch(console.error)
    }, 600)
  }, [flush])
}

const clamp = (value: number): number => Math.min(1, Math.max(0, value))

export function usePagedReading(
  facetId: string, assetId: string, root: RefObject<HTMLElement | null>, ready: boolean, unit: 'page' | 'slide'
): void {
  const restoredPosition = useRef<Extract<ReadingPosition, { kind: 'paged' }> | undefined>(undefined)
  const appliedScroll = useRef<number | undefined>(undefined)
  const seek = useCallback((position: Extract<ReadingPosition, { kind: 'paged' }>) => {
    const scroller = root.current
    if (!scroller) return
    const target = scroller.querySelector<HTMLElement>('[data-' + unit + '="' + position.index + '"]')
      ?? Array.from(scroller.querySelectorAll<HTMLElement>('[data-' + unit + ']')).at(-1)
    if (!target) return
    const box = target.getBoundingClientRect()
    scroller.scrollTop += box.top - scroller.getBoundingClientRect().top + box.height * position.fraction
    appliedScroll.current = scroller.scrollTop
  }, [root, unit])
  const record = useReadingPosition(facetId, ready, (position) => {
    if (position?.kind !== 'paged' || position.assetId !== assetId) return
    restoredPosition.current = position
    seek(position)
  }, assetId)

  useEffect(() => {
    const scroller = root.current
    if (!ready || !scroller) return
    const pages = [...scroller.querySelectorAll<HTMLElement>('[data-' + unit + ']')]
    let frame = 0
    const scroll = (): void => {
      if (appliedScroll.current !== undefined && Math.abs(appliedScroll.current - scroller.scrollTop) < 1) return
      // The viewer was moved after restoration, e.g. the scrollbar or a mark jump.
      appliedScroll.current = undefined
      restoredPosition.current = undefined
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (!pages.length) return
        const top = scroller.getBoundingClientRect().top
        let lo = 0
        let hi = pages.length - 1
        while (lo < hi) {
          const mid = Math.floor((lo + hi) / 2)
          if (pages[mid]!.getBoundingClientRect().bottom <= top + 1) lo = mid + 1
          else hi = mid
        }
        const page = pages[lo]!
        const bounds = page.getBoundingClientRect()
        if (!bounds.height) return
        record({ kind: 'paged', assetId, index: Number(page.dataset[unit]), fraction: clamp((top - bounds.top) / bounds.height) })
      })
    }
    const releaseRestore = (): void => { restoredPosition.current = undefined }
    const observer = new ResizeObserver(() => {
      if (restoredPosition.current) seek(restoredPosition.current)
    })
    observer.observe(scroller)
    if (pages[0]?.parentElement) observer.observe(pages[0].parentElement)
    scroller.addEventListener('scroll', scroll, { passive: true })
    scroller.addEventListener('pointerdown', releaseRestore)
    scroller.addEventListener('wheel', releaseRestore, { passive: true })
    scroller.addEventListener('keydown', releaseRestore)
    return () => {
      restoredPosition.current = undefined
      cancelAnimationFrame(frame)
      observer.disconnect()
      scroller.removeEventListener('scroll', scroll)
      scroller.removeEventListener('pointerdown', releaseRestore)
      scroller.removeEventListener('wheel', releaseRestore)
      scroller.removeEventListener('keydown', releaseRestore)
    }
  }, [assetId, record, ready, root, seek, unit])
}
