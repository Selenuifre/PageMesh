import { useCallback, useEffect, useState, type JSX, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { ExcerptMark, Rect, TextExcerptSelector } from '@shared/types'
import { ExcerptPin, useExcerptMarks } from './ExcerptMarks'
import { sameTextMark, useMarkNavigation, useTextMarks } from './TextMarks'
import { QuoteMenu, type QuoteMenuState } from './QuoteMenu'
import { useTextSelection } from './selection'
import type { PickExcerpt } from './DocumentView'

type Unit = 'page' | 'slide'
type Segment = NonNullable<TextExcerptSelector['segments']>[number]

function selectedRects(range: Range, page: HTMLElement): Rect[] {
  const bounds = page.getBoundingClientRect()
  if (!bounds.width || !bounds.height) return []
  const pdfText = page.querySelector('.pdf-text-layer')
  if (page.classList.contains('pdf-page') && !pdfText) return []
  const contents = pdfText ?? page
  const common = contents.contains(range.commonAncestorContainer) ? range.commonAncestorContainer : contents
  const walker = document.createTreeWalker(common, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return range.intersectsNode(node) && Boolean(node.textContent?.trim()) &&
        !node.parentElement?.closest('.document-excerpt-layer,.endOfContent,style,script')
        ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
    }
  })
  const boxes: Rect[] = []
  const slice = document.createRange()
  let node = common.nodeType === Node.TEXT_NODE ? common : walker.nextNode()
  while (node) {
    const from = node === range.startContainer ? range.startOffset : 0
    const to = node === range.endContainer ? range.endOffset : node.textContent!.length
    if (from < to) {
      slice.setStart(node, from)
      slice.setEnd(node, to)
      for (const box of slice.getClientRects()) {
        const x = Math.max(box.left, bounds.left)
        const y = Math.max(box.top, bounds.top)
        const w = Math.min(box.right, bounds.right) - x
        const h = Math.min(box.bottom, bounds.bottom) - y
        if (w > 0 && h > 0) boxes.push({ x, y, w, h })
      }
    }
    node = walker.nextNode()
  }
  // Merge only adjacent glyph runs on the same line. Text-flow order is preserved.
  const lines: Rect[] = []
  for (const box of boxes) {
    const last = lines.at(-1)
    if (last && Math.abs(last.y - box.y) <= Math.min(last.h, box.h) * 0.23 &&
        Math.abs(last.h - box.h) <= Math.max(last.h, box.h) * 0.25 &&
        box.x <= last.x + last.w + Math.min(last.h, box.h) * 0.32 &&
        last.x <= box.x + box.w + Math.min(last.h, box.h) * 0.32) {
      const right = Math.max(last.x + last.w, box.x + box.w)
      const bottom = Math.max(last.y + last.h, box.y + box.h)
      last.x = Math.min(last.x, box.x)
      last.y = Math.min(last.y, box.y)
      last.w = right - last.x
      last.h = bottom - last.y
    } else {
      lines.push(box)
    }
  }
  return lines.map(({ x, y, w, h }) => ({
    x: (x - bounds.left) / bounds.width, y: (y - bounds.top) / bounds.height,
    w: w / bounds.width, h: h / bounds.height
  }))
}

export function DocumentQuote({ root, unit, onExcerpt }: {
  root: RefObject<HTMLElement | null>
  unit: Unit
  onExcerpt: PickExcerpt
}): JSX.Element | null {
  const [quote, setQuote] = useState<QuoteMenuState & { selector: TextExcerptSelector }>()
  const { marks, toggle } = useTextMarks()
  useTextSelection(root, (selection) => {
    const container = root.current
    if (!selection || !container) { setQuote(undefined); return }
    const segments: Segment[] = []
    let anchor: { x: number; y: number } | undefined
    for (const page of container.querySelectorAll<HTMLElement>('[data-' + unit + ']')) {
      if (!selection.range.intersectsNode(page)) continue
      const rects = selectedRects(selection.range, page)
      if (!rects.length) continue
      const bounds = page.getBoundingClientRect()
      const first = rects[0]!
      anchor ??= { x: bounds.left + (first.x + first.w / 2) * bounds.width, y: bounds.top + first.y * bounds.height }
      segments.push({ index: Number(page.dataset[unit]), rects })
    }
    if (!segments.length || !anchor || selection.text.length > 20000 || segments.length > 128 ||
        segments.some(({ rects }) => rects.length > 256)) { setQuote(undefined); return }
    const text = selection.text.replace(/[ \t]+/g, ' ')
    setQuote({ text, ...(selection.menuAt ?? anchor), selector: { type: 'text', quote: text, [unit]: segments[0]!.index, segments } })
  })

  const dismiss = (): void => {
    setQuote(undefined)
    window.getSelection()?.removeAllRanges()
  }
  const pick = (ai = false): void => {
    if (!quote) return
    onExcerpt({ kind: 'text', text: quote.text, selector: quote.selector }, ai)
    dismiss()
  }
  if (!quote) return null
  return <QuoteMenu state={quote} onPick={() => pick()} onAiPick={() => pick(true)} onDismiss={dismiss}
    marked={marks.some((mark) => sameTextMark(mark.selector, quote.selector))}
    onMark={() => { void toggle(quote.selector); dismiss() }} />
}

interface AnchorPosition {
  id: string
  mark?: ExcerptMark
  page: HTMLElement
  rects: Rect[]
  index: number
  first: boolean
}

export function DocumentExcerptMarks({ root, unit }: {
  root: RefObject<HTMLElement | null>
  unit: Unit
}): JSX.Element {
  const { marks: excerpts } = useExcerptMarks()
  const { marks } = useTextMarks()
  const [positions, setPositions] = useState<AnchorPosition[]>([])
  useEffect(() => {
    const container = root.current
    if (!container || !(excerpts.length || marks.length)) { setPositions([]); return }
    const update = (): void => {
      const anchors: AnchorPosition[] = []
      function collect(id: string, selector: TextExcerptSelector, mark?: ExcerptMark): void {
        const index = selector[unit]
        const segments = selector.segments ?? (index && selector.rects?.length ? [{ index, rects: selector.rects }] : [])
        for (const [i, segment] of segments.entries()) {
          const page = container!.querySelector<HTMLElement>('[data-' + unit + '="' + segment.index + '"]')
          if (page) anchors.push({ id, mark, page, rects: segment.rects, index: segment.index, first: i === 0 })
        }
      }
      for (const mark of excerpts) if (mark.selector.type === 'text') collect(mark.id, mark.selector, mark)
      for (const { id, selector } of marks) collect(id, selector)
      setPositions((previous) => previous.length === anchors.length && previous.every((entry, index) => {
        const item = anchors[index]
        return item?.id === entry.id && item.page === entry.page && item.rects === entry.rects
      }) ? previous : anchors)
    }
    update()
    const observer = new MutationObserver((changes) => {
      if (changes.some(({ target }) => target instanceof Element &&
        !target.closest('.document-excerpt-layer,.pdf-text-layer'))) update()
    })
    observer.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-' + unit] })
    return () => observer.disconnect()
  }, [excerpts, marks, root, unit])

  const getRoot = useCallback(() => root.current, [root])
  const getTargets = useCallback(() => positions.filter((position) => !position.mark && position.first)
    .sort((a, b) => a.index - b.index || a.rects[0]!.y - b.rects[0]!.y || a.rects[0]!.x - b.rects[0]!.x)
    .map(({ id, page, rects }) => {
      const top = (): number => {
        const box = page.getBoundingClientRect()
        return box.top + rects[0]!.y * box.height
      }
      return { id, top, reveal: () => {
        const container = getRoot()
        if (container) container.scrollTop += top() - container.getBoundingClientRect().top - 24
      } }
    }), [positions, getRoot])
  useMarkNavigation(getRoot, getTargets)

  return <>{positions.map(({ id, page, mark, index, rects, first }) => {
    const start = rects[0]
    if (!start) return null
    return createPortal(<div className="document-excerpt-layer">
      {rects.map(({ x, y, w, h }, i) => <i key={i} className={mark ? 'excerpt-highlight' : 'document-text-mark'}
        style={{ left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: h * 100 + '%' }} />)}
      {mark && first ? <span style={{ left: Math.min(start.x + start.w, 0.97) * 100 + '%', top: start.y * 100 + '%' }}>
        <ExcerptPin mark={mark} />
      </span> : null}
    </div>, page, id + ':' + index)
  })}</>
}
