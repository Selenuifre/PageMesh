import { SurfaceNotice } from './SurfaceNotice'
import { t } from '../lib/language'
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { AssetViewerProps } from './DocumentView'
import { usePagedReading } from '../lib/reading'
import { DocumentExcerptMarks, DocumentQuote } from './DocumentExcerptMarks'
import { IconArrowUpRight, IconFit } from './icons'

GlobalWorkerOptions.workerSrc = workerUrl
const textLayerBuilder = () => import('pdfjs-dist/web/pdf_viewer.mjs')

type PageSize = { width: number; height: number }

export function PdfViewer({ asset, facetId, onExcerpt }: AssetViewerProps): JSX.Element {
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const pagesRef = useRef<HTMLDivElement | null>(null)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [zoom, setZoom] = useState(1)
  const [baseSize, setBaseSize] = useState<PageSize>()
  const [reading, setReading] = useState({ current: 1, first: 1, last: 2 })
  const [error, setError] = useState('')
  const fittedRef = useRef(false)
  const [rangeHeld, setRangeHeld] = useState<{ first: number; last: number }>()
  const drag = useRef(false)
  const readingRef = useRef(reading)
  readingRef.current = reading

  useEffect(() => {
    const pages = pagesRef.current
    if (!pages) return
    const begin = (event: PointerEvent): void => {
      if (event.button !== 0) return
      drag.current = true
      setRangeHeld({ first: readingRef.current.first, last: readingRef.current.last })
    }
    const hasSelection = (): boolean => {
      const selection = window.getSelection()
      return Boolean(selection && !selection.isCollapsed && pages.contains(selection.anchorNode) && pages.contains(selection.focusNode))
    }
    const finish = (): void => {
      drag.current = false
      if (!hasSelection()) setRangeHeld(undefined)
    }
    const change = (): void => {
      if (drag.current) return
      if (!hasSelection()) { setRangeHeld(undefined); return }
      const selection = window.getSelection()!
      const index = (node: Node | null): number => {
        const element = node instanceof Element ? node : node?.parentElement
        return Number(element?.closest<HTMLElement>('[data-page]')?.dataset.page)
      }
      const start = index(selection.anchorNode)
      const end = index(selection.focusNode)
      if (start && end) {
        const first = Math.min(start, end)
        const last = Math.max(start, end)
        setRangeHeld((current) => current?.first === first && current.last === last ? current : { first, last })
      }
    }
    pages.addEventListener('pointerdown', begin)
    document.addEventListener('selectionchange', change)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    window.addEventListener('blur', finish)
    return () => {
      pages.removeEventListener('pointerdown', begin)
      document.removeEventListener('selectionchange', change)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      window.removeEventListener('blur', finish)
    }
  }, [doc])

  useEffect(() => {
    if (drag.current) setRangeHeld((current) => current && ({
      first: Math.min(current.first, reading.first), last: Math.max(current.last, reading.last)
    }))
  }, [reading.first, reading.last])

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

  usePagedReading(facetId, asset.id, scrollerRef, Boolean(doc && baseSize && !error), 'page')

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
                    active={index + 1 >= reading.first && index + 1 <= reading.last}
                    held={Boolean(rangeHeld && index + 1 >= rangeHeld.first && index + 1 <= rangeHeld.last)} />
                ))
              : Array.from({ length: 2 }, (_, index) => <div className="pdf-page is-loading" key={index} />)}
          </div>
          <DocumentExcerptMarks root={scrollerRef} unit="page" />
        </div>
      )}

      <DocumentQuote root={scrollerRef} unit="page" onExcerpt={onExcerpt} />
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

const PdfPage = memo(function PdfPage({ doc, pageNumber, baseSize, zoom, active, held }: {
  doc: PDFDocumentProxy; pageNumber: number; baseSize: PageSize; zoom: number; active: boolean; held: boolean
}): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const textRef = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState(baseSize)
  const [failed, setFailed] = useState(false)
  const textVisible = active || held

  useEffect(() => {
    const container = textRef.current
    if (!textVisible || !container) return
    let cancelled = false
    let builder: InstanceType<Awaited<ReturnType<typeof textLayerBuilder>>['TextLayerBuilder']> | undefined
    void (async () => {
      const [{ TextLayerBuilder }, pdfPage] = await Promise.all([textLayerBuilder(), doc.getPage(pageNumber)])
      if (cancelled) return
      const viewport = pdfPage.getViewport({ scale: zoom })
      builder = new TextLayerBuilder({
        pdfPage,
        onAppend: (layer: HTMLDivElement) => {
          if (cancelled) return
          layer.classList.add('pdf-text-layer')
          layer.style.setProperty('--total-scale-factor', String(zoom * pdfPage.userUnit))
          layer.style.setProperty('--scale-round-x', '1px')
          layer.style.setProperty('--scale-round-y', '1px')
          container.replaceChildren(layer)
        }
      })
      // The viewer's generated declaration requires the image layer, which is optional at runtime.
      await builder.render({ viewport } as Parameters<typeof builder.render>[0])
    })().catch(() => { if (!cancelled) setFailed(true) })
    return () => {
      cancelled = true
      builder?.cancel()
      container.replaceChildren()
    }
  }, [doc, pageNumber, textVisible, zoom])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!active || !canvas) return
    let cancelled = false
    let task: RenderTask | undefined
    setFailed(false)
    const run = async (): Promise<void> => {
      const pdfPage = await doc.getPage(pageNumber)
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
    }
    void run().catch(() => {
      if (!cancelled) setFailed(true)
    })
    return () => {
      cancelled = true
      task?.cancel()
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
      </> : null}
      {textVisible ? <div className="pdf-text-host" ref={textRef} /> : null}
    </div>
  )
})
