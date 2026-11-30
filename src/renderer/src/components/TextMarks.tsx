import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
  type CSSProperties
} from 'react'
import { DEFAULT_MARK_STYLE, type TextExcerptSelector, type TextMark } from '@shared/types'
import { errorMessage, unwrap } from '../lib/api'
import { flushEditors } from '../lib/contentSave'

export interface MarkTarget {
  id: string
  top: () => number
  reveal: () => void
}

interface Navigation {
  previous: boolean
  next: boolean
  move: (direction: -1 | 1) => void
}

const emptyMarks: TextMark[] = []
const idleNavigation: Navigation = { previous: false, next: false, move: () => {} }
interface MarkContext {
  marks: TextMark[]
  toggle: (selector: TextExcerptSelector, removeId?: string) => Promise<void>
  register: (navigation: Navigation) => void
}

export const TextMarkContext = createContext<MarkContext>({
  marks: emptyMarks,
  toggle: async () => {},
  register: () => {}
})

export const useTextMarks = () => useContext(TextMarkContext)

export function sameTextMark(a: TextExcerptSelector, b: TextExcerptSelector): boolean {
  if (a.quote !== b.quote) return false
  if (a.offset !== undefined || b.offset !== undefined) return a.offset === b.offset
  const aStart = a.segments?.[0]
  const bStart = b.segments?.[0]
  const aRect = aStart?.rects[0]
  const bRect = bStart?.rects[0]
  return Boolean(aStart && bStart && aStart.index === bStart.index && aRect && bRect &&
    Math.abs(aRect.x - bRect.x) < 0.002 && Math.abs(aRect.y - bRect.y) < 0.002)
}

export function usePaneTextMarks(facetId: string | undefined, onError: (message: string) => void) {
  const [navigation, setNavigation] = useState(idleNavigation)
  const [loaded, setLoaded] = useState<{ facetId: string; marks: TextMark[] }>()
  const [style, setStyle] = useState(DEFAULT_MARK_STYLE)
  const marks = loaded && loaded.facetId === facetId ? loaded.marks : emptyMarks
  const currentMarks = useRef(marks)
  const busy = useRef(false)
  currentMarks.current = marks

  useEffect(() => {
    if (!facetId) return
    let active = true
    const load = (changed: string | null): void => {
      if (changed === null) {
        void window.pagemesh.marks.style().then((reply) => { if (active && reply.ok) setStyle(reply.data) })
        return
      }
      if (changed !== facetId) return
      void window.pagemesh.marks.list(facetId).then((reply) => {
        if (active && reply.ok) setLoaded({ facetId, marks: reply.data })
      })
    }
    const unsubscribe = window.pagemesh.marks.onChange(load)
    load(facetId)
    load(null)
    return () => { active = false; unsubscribe() }
  }, [facetId])

  const toggle = useCallback(async (selector: TextExcerptSelector, match?: string): Promise<void> => {
    if (!facetId || busy.current) return
    busy.current = true
    try {
      await flushEditors([facetId])
      const removeId = match ?? currentMarks.current.find((item) => sameTextMark(item.selector, selector))?.id
      const next = await unwrap(window.pagemesh.marks.change({ facetId, selector, removeId }))
      setLoaded({ facetId, marks: next })
    } catch (error) {
      onError(errorMessage(error))
    } finally {
      busy.current = false
    }
  }, [facetId, onError])

  return {
    wave: style.underline === 'wavy',
    navigation: marks.length ? navigation : idleNavigation,
    context: useMemo(() => ({ marks, toggle, register: setNavigation }), [marks, toggle]),
    style: {
      '--text-mark-underline': style.underline,
      '--text-mark-line': style.underlineColor,
      '--text-mark-background': style.highlightColor
    } as CSSProperties
  }
}

export function useMarkNavigation(getRoot: () => HTMLElement | null, getTargets: () => MarkTarget[]): void {
  const { register } = useTextMarks()
  const readTargets = useRef(getTargets)
  readTargets.current = getTargets
  useEffect(() => {
    const root = getRoot()
    if (!root || !readTargets.current().length) return
    let current: string | undefined
    let frame = 0
    const neighbors = (): { previous?: MarkTarget; next?: MarkTarget } => {
      const targets = readTargets.current()
      const index = targets.findIndex(({ id }) => id === current)
      if (index !== -1) return { previous: targets[index - 1], next: targets[index + 1] }
      const viewport = root.getBoundingClientRect()
      let lo = 0
      let hi = targets.length
      while (lo < hi) {
        const middle = Math.floor((lo + hi) / 2)
        if (targets[middle]!.top() < viewport.top - 2) lo = middle + 1
        else hi = middle
      }
      return { previous: targets[lo - 1], next: targets[lo] }
    }
    const move = (direction: -1 | 1): void => {
      const choices = neighbors()
      const target = direction === 1 ? choices.next : choices.previous
      if (!target) return
      current = target.id
      target.reveal()
      update()
    }
    let last: Navigation | undefined
    const update = (): void => {
      const { previous, next } = neighbors()
      if (last?.previous === Boolean(previous) && last.next === Boolean(next)) return
      last = { previous: Boolean(previous), next: Boolean(next), move }
      register(last)
    }
    const scroll = (): void => {
      if (frame) return
      frame = requestAnimationFrame(() => { frame = 0; update() })
    }
    const release = (): void => { current = undefined; scroll() }
    root.addEventListener('scroll', scroll, { passive: true })
    root.addEventListener('pointerdown', release)
    root.addEventListener('wheel', release, { passive: true })
    root.addEventListener('keydown', release)
    const observer = new ResizeObserver(scroll)
    observer.observe(root)
    update()
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      root.removeEventListener('scroll', scroll)
      root.removeEventListener('pointerdown', release)
      root.removeEventListener('wheel', release)
      root.removeEventListener('keydown', release)
      register(idleNavigation)
    }
  }, [getRoot, getTargets, register])
}
