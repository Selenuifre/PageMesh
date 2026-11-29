import { SurfaceNotice } from './SurfaceNotice'
import { t } from '../lib/language'
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import { GlobalWorkerOptions, TextLayer, getDocument } from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { Rect } from '@shared/types'
import type { AssetViewerProps } from './DocumentView'
import { QuoteMenu, type QuoteMenuState } from './QuoteMenu'
import { useTextSelection } from './selection'
import { DocumentExcerptMarks, selectionRects } from './DocumentExcerptMarks'
import { IconArrowUpRight, IconFit } from './icons'

GlobalWorkerOptions.workerSrc = workerUrl

type PageSize = { width: number; height: number }

export function PdfViewer({ asset, onExcerpt }: AssetViewerProps): JSX.Element {
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const pagesRef = useRef<HTMLDivElement | null>(null)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [zoom, setZoom] = useState(1)
  const [baseSize, setBaseSize] = useState<PageSize>()
  const [reading, setReading] = useState({ current: 1, first: 1, last: 2 })
  const [error, setError] = useState('')
  const [quote, setQuote] = useState<QuoteMenuState & { page: number; rects: Rect[] }>()
  const fittedRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    setDoc(null)
    setError('')
    fittedRef.current = false
    const task = getDocument({ url: asset.url })
    task.promise
      .then(async (document) => {
        if (cancelled) return
        const first = await document.getPage(1)
        if (cancelled) return
        const { width, height } = first.getViewport({ scale: 1 })
        setBaseSize({ width, height })
        setReading({ current: 1, first: 1, last: 2 })
        setDoc(document)
      })
      .catch(() => {
        if (!cancelled) setError(t("无法打开这份 PDF。"))
      })
    return () => {
      cancelled = true
      void task.destroy().catch(() => {})
    }
  }, [asset.url])

  const fitWidth = useCallback(() => {
    const scroller = scrollerRef.current
    if (!scroller || !baseSize) return
    const next = (scroller.clientWidth - 64) / baseSize.width
    setZoom(Math.min(3, Math.max(0.3, next)))
  }, [baseSize])

  useLayoutEffect(() => {
    if (!doc || !baseSize || fittedRef.current) return
    const scroller = scrollerRef.current
    if (!scroller) return
    fittedRef.current = true
    setZoom(Math.min(2, Math.max(0.3, (scroller.clientWidth - 64) / baseSize.width)))
  }, [baseSize, doc])

  useEffect(() => {
    const scroller = scrollerRef.current
    const pages = pagesRef.current
    if (!doc || !scroller || !pages) return
    let frame: number | undefined
    const update = (): void => {
      frame = undefined
      const top = scroller.scrollTop - pages.offsetTop
      const current = pageAt(pages.children, top + Math.min(90, scroller.clientHeight / 2))
      // Keep one page above and below the viewport. The unmounted pages retain their geometry.
      const first = Math.max(1, pageAt(pages.children, top) - 1)
      const last = Math.min(doc.numPages, pageAt(pages.children, top + scroller.clientHeight) + 1)
      setReading((previous) => previous.current === current && previous.first === first && previous.last === last
        ? previous : { current, first, last })
    }
    const schedule = (): void => { frame ??= requestAnimationFrame(update) }
    const observer = new ResizeObserver(schedule)
    observer.observe(scroller)
    observer.observe(pages)
    scroller.addEventListener('scroll', schedule, { passive: true })
    schedule()
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      observer.disconnect()
      scroller.removeEventListener('scroll', schedule)
    }
  }, [doc])

  useTextSelection(scrollerRef, (selection) => {
    if (!selection) {
      setQuote(undefined)
      return
    }
    const node = selection.range.startContainer
    const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element)
    const pageElement = element?.closest('[data-page]')
    if (!pageElement) return
    setQuote({
      text: selection.text,
      x: selection.rect.left + selection.rect.width / 2,
      y: selection.rect.top,
      rects: selectionRects(selection.range, pageElement),
      page: Number(pageElement.getAttribute('data-page') ?? 1)
    })
  })

  const pick = (ai = false): void => {
    if (!quote) return
    onExcerpt({
      kind: 'text',
      text: quote.text,
      selector: { type: 'text', quote: quote.text, page: quote.page, rects: quote.rects }
    }, ai)
    setQuote(undefined)
    window.getSelection()?.removeAllRanges()
  }

  return (
    <div className="doc-view pdf-view">
      <div className="doc-bar">
        <span className="doc-meta mono">
          {reading.current} / {doc?.numPages || '—'}
        </span>
        <button className="doc-btn mono" title={t("缩小")} onClick={() => setZoom((value) => Math.max(0.3, value - 0.15))}>
          −
        </button>
        <span className="doc-meta mono">{Math.round(zoom * 100)}%</span>
        <button className="doc-btn mono" title={t("放大")} onClick={() => setZoom((value) => Math.min(3, value + 0.15))}>
          +
        </button>
        <button className="doc-btn" title={t("适应宽度")} onClick={fitWidth}>
          <IconFit />
        </button>
        <span className="doc-spacer" />
        <button className="doc-btn" title={t("用系统应用打开")} onClick={() => void window.pagemesh.files.open(asset.id)}>
          <IconArrowUpRight />
        </button>
      </div>

      {error ? (
        <SurfaceNotice kind="file" className="doc-fallback" role="alert" title={error}>
          <button className="doc-btn" onClick={() => void window.pagemesh.files.open(asset.id)}>
            {t("用系统应用打开")}
          </button>
        </SurfaceNotice>
      ) : (
        <div className="pdf-scroll" ref={scrollerRef}>
          <div className="pdf-pages" ref={pagesRef}>
            {doc && baseSize
              ? Array.from({ length: doc.numPages }, (_, index) => (
                  <PdfPage key={index} doc={doc} pageNumber={index + 1} baseSize={baseSize} zoom={zoom}
                    active={index + 1 >= reading.first && index + 1 <= reading.last} />
                ))
              : Array.from({ length: 2 }, (_, index) => <div className="pdf-page is-loading" key={index} />)}
          </div>
          <DocumentExcerptMarks root={scrollerRef} unit="page" />
        </div>
      )}

      {quote ? (
        <QuoteMenu
          state={quote}
          onPick={() => pick()}
          onAiPick={() => pick(true)}
          onDismiss={() => {
            setQuote(undefined)
            window.getSelection()?.removeAllRanges()
          }}
        />
      ) : null}
    </div>
  )
}

function pageAt(pages: HTMLCollection, offset: number): number {
  let first = 0
  let last = pages.length - 1
  while (first < last) {
    const middle = Math.ceil((first + last) / 2)
    if ((pages[middle] as HTMLElement).offsetTop <= offset) first = middle
    else last = middle - 1
  }
  return first + 1
}

const PdfPage = memo(function PdfPage({ doc, pageNumber, baseSize, zoom, active }: {
  doc: PDFDocumentProxy; pageNumber: number; baseSize: PageSize; zoom: number; active: boolean
}): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const textRef = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState(baseSize)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    const textContainer = textRef.current
    if (!active || !canvas || !textContainer) return
    let cancelled = false
    let task: RenderTask | undefined
    let layer: TextLayer | undefined
    let pdfPage: PDFPageProxy | undefined
    setFailed(false)
    textContainer.replaceChildren()
    const run = async (): Promise<void> => {
      pdfPage = await doc.getPage(pageNumber)
      if (cancelled) return
      const viewport = pdfPage.getViewport({ scale: zoom })
      const base = pdfPage.getViewport({ scale: 1 })
      setSize((previous) => previous.width === base.width && previous.height === base.height
        ? previous : { width: base.width, height: base.height })
      // Preserve CSS dimensions while limiting the backing bitmap of oversized or highly zoomed pages.
      const ratio = Math.min(window.devicePixelRatio || 1, 2,
        Math.sqrt(4_000_000 / (viewport.width * viewport.height)),
        4096 / Math.max(viewport.width, viewport.height))
      canvas.width = Math.max(1, Math.floor(viewport.width * ratio))
      canvas.height = Math.max(1, Math.floor(viewport.height * ratio))
      canvas.style.width = `${viewport.width}px`
      canvas.style.height = `${viewport.height}px`
      const context = canvas.getContext('2d')
      if (!context) return
      task = pdfPage.render({
        canvas,
        canvasContext: context,
        viewport,
        transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0]
      })
      await task.promise
      if (cancelled) return
      textContainer.style.setProperty('--total-scale-factor', String(zoom))
      textContainer.style.setProperty('--scale-round-x', '1px')
      textContainer.style.setProperty('--scale-round-y', '1px')
      layer = new TextLayer({
        textContentSource: pdfPage.streamTextContent(),
        container: textContainer,
        viewport
      })
      await layer.render()
    }
    void run().catch(() => {
      if (!cancelled) setFailed(true)
    }).finally(() => {
      if (cancelled) pdfPage?.cleanup()
    })
    return () => {
      cancelled = true
      task?.cancel()
      layer?.cancel()
      pdfPage?.cleanup()
      canvas.width = 0
      canvas.height = 0
    }
  }, [doc, pageNumber, active, zoom])

  return (
    <div
      className={`pdf-page${failed ? ' is-failed' : ''}`}
      data-page={pageNumber}
      style={{ width: size.width * zoom, height: size.height * zoom }}
    >
      {active ? <>
        {failed ? <SurfaceNotice kind="file" className="doc-fallback" title={t('第 {0} 页无法显示。', pageNumber)} /> : null}
        <canvas ref={canvasRef} />
        <div className="pdf-text-layer textLayer" ref={textRef} />
      </> : null}
    </div>
  )
})
