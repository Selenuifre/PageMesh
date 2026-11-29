import { useEffect, useState, type JSX, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { ExcerptMark, Rect } from '@shared/types'
import { ExcerptPin, useExcerptMarks } from './ExcerptMarks'

export function selectionRects(range: Range, page: Element): Rect[] {
  const bounds = page.getBoundingClientRect()
  if (!bounds.width || !bounds.height) return []
  const rects: Rect[] = []
  for (const box of range.getClientRects()) {
    const left = Math.max(box.left, bounds.left)
    const top = Math.max(box.top, bounds.top)
    const right = Math.min(box.right, bounds.right)
    const bottom = Math.min(box.bottom, bounds.bottom)
    if (left >= right || top >= bottom) continue
    rects.push({
      x: (left - bounds.left) / bounds.width,
      y: (top - bounds.top) / bounds.height,
      w: (right - left) / bounds.width,
      h: (bottom - top) / bounds.height
    })
    if (rects.length === 96) break
  }
  return rects
}

interface AnchorPosition {
  mark: ExcerptMark
  page: HTMLElement
  rects: Rect[]
}

export function DocumentExcerptMarks({ root, unit }: {
  root: RefObject<HTMLElement | null>
  unit: 'page' | 'slide'
}): JSX.Element {
  const { marks } = useExcerptMarks()
  const [positions, setPositions] = useState<AnchorPosition[]>([])
  useEffect(() => {
    const container = root.current
    if (!container || !marks.length) return
    const update = (): void => {
      const positions = marks.flatMap((mark) => {
        const selector = mark.selector
        if (selector.type !== 'text' || !selector.rects?.length) return []
        const index = selector[unit]
        if (typeof index !== 'number') return []
        const page = container.querySelector<HTMLElement>(`[data-${unit}="${index}"]`)
        return page ? [{ mark, page, rects: selector.rects }] : []
      })
      setPositions((previous) => previous.length === positions.length &&
        previous.every((entry, index) => entry.mark === positions[index]?.mark && entry.page === positions[index]?.page)
        ? previous : positions)
    }
    update()
    const observer = new MutationObserver((changes) => {
      if (changes.some(({ target }) => !(target instanceof Element && target.closest('.document-excerpt-layer')))) update()
    })
    observer.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: [`data-${unit}`] })
    return () => observer.disconnect()
  }, [marks, root, unit])
  return <>{marks.length ? positions.map(({ page, mark, rects }) => {
    const first = rects[0]
    if (!first) return null
    return createPortal(<div className="document-excerpt-layer">
      {rects.map(({ x, y, w, h }, index) => <i key={index} className="excerpt-highlight"
        style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }} />)}
      <span style={{ left: `${Math.min(first.x + first.w, 0.97) * 100}%`, top: `${first.y * 100}%` }}>
        <ExcerptPin mark={mark} />
      </span>
    </div>, page, mark.id)
  }) : null}</>
}
