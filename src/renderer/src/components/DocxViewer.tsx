import { SurfaceNotice } from './SurfaceNotice'
import { t } from '../lib/language'
import { useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import { renderAsync } from 'docx-preview'
import type { AssetViewerProps } from './DocumentView'
import { usePagedReading } from '../lib/reading'
import { DocumentExcerptMarks, DocumentQuote } from './DocumentExcerptMarks'
import { IconArrowUpRight } from './icons'

export function DocxViewer({ asset, facetId, onExcerpt }: AssetViewerProps): JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const baseWidthRef = useRef(794)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [pages, setPages] = useState(0)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let cancelled = false
    const request = new AbortController()
    host.replaceChildren()
    host.style.zoom = '1'
    setState('loading')

    const applyZoom = (): void => {
      const scroller = scrollRef.current
      if (!scroller) return
      const zoom = Math.min(1, Math.max(0.35, (scroller.clientWidth - 36) / baseWidthRef.current))
      host.style.zoom = String(zoom)
    }
    const observer = new ResizeObserver(applyZoom)
    if (scrollRef.current) observer.observe(scrollRef.current)

    fetch(asset.url, { signal: request.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.arrayBuffer()
      })
      .then(async (buffer) => {
        if (cancelled) return
        const documentHost = document.createElement('div')
        await renderAsync(buffer, documentHost, undefined, {
          inWrapper: true,
          breakPages: true,
          ignoreLastRenderedPageBreak: true,
          experimental: true,
          useBase64URL: true,
          renderHeaders: true,
          renderFooters: true
        })
        if (cancelled) return
        host.replaceChildren(...documentHost.childNodes)
        const first = host.querySelector<HTMLElement>('section.docx')
        if (first) baseWidthRef.current = first.offsetWidth || baseWidthRef.current
        let index = 0
        for (const section of host.querySelectorAll<HTMLElement>('section.docx')) {
          index += 1
          section.dataset.page = String(index)
        }
        setPages(index)
        setState('ready')
        applyZoom()
      })
      .catch(() => {
        if (!cancelled) setState('error')
      })
    return () => {
      cancelled = true
      request.abort()
      observer.disconnect()
      host.replaceChildren()
    }
  }, [asset.url])

  usePagedReading(facetId, asset.id, scrollRef, state === 'ready', 'page')

  return (
    <div className="doc-view docx-view">
      <div className="doc-bar">
        <span className="doc-meta mono">{pages ? t("{0} 页", pages) : '—'}</span>
        <span className="doc-spacer" />
        <button className="doc-btn" title={t("用系统应用打开")} onClick={() => void window.pagemesh.files.open(asset.id)}>
          <IconArrowUpRight />
        </button>
      </div>

      <div className="docx-scroll" ref={scrollRef}>
        {state === 'loading' ? (
          <div className="doc-skeleton">
            <span className="skeleton-line w-70" />
            <span className="skeleton-line w-90" />
            <span className="skeleton-line w-60" />
          </div>
        ) : null}
        {state === 'error' ? (
          <SurfaceNotice kind="file" className="doc-fallback" role="alert" title={t("无法显示这份 Word 文档。")}>
            <button className="doc-btn" onClick={() => void window.pagemesh.files.open(asset.id)}>
              {t("用系统应用打开")}
            </button>
        </SurfaceNotice>
        ) : null}
        <div className={`docx-doc${state === 'ready' ? ' is-ready' : ''}`} ref={hostRef} />
        <DocumentExcerptMarks root={scrollRef} unit="page" />
      </div>

      <DocumentQuote root={scrollRef} unit="page" onExcerpt={onExcerpt} />
    </div>
  )
}
