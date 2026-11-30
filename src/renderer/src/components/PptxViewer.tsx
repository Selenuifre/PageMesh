import { SurfaceNotice } from './SurfaceNotice'
import { t } from '../lib/language'
import { useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import { init } from 'pptx-preview'
import type { AssetViewerProps } from './DocumentView'
import { usePagedReading } from '../lib/reading'
import { DocumentExcerptMarks, DocumentQuote } from './DocumentExcerptMarks'
import { IconArrowUpRight } from './icons'

export function PptxViewer({ asset, facetId, onExcerpt, originalAsset }: AssetViewerProps): JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [slides, setSlides] = useState(0)

  useEffect(() => {
    const host = hostRef.current
    const scroller = scrollRef.current
    if (!host || !scroller) return
    let cancelled = false
    const request = new AbortController()
    const documentHost = document.createElement('div')
    host.replaceChildren(documentHost)
    setState('loading')

    const previewer = init(documentHost, { width: 900, height: 600, mode: 'list' })
    const wrapper = documentHost.querySelector<HTMLElement>('.pptx-preview-wrapper')
    const applyZoom = (): void => {
      if (!wrapper) return
      const zoom = Math.min(1.6, Math.max(0.3, (scroller.clientWidth - 48) / 900))
      wrapper.style.zoom = String(zoom)
    }
    const observer = new ResizeObserver(applyZoom)
    observer.observe(scroller)

    fetch(asset.url, { signal: request.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.arrayBuffer()
      })
      .then(async (buffer) => {
        if (cancelled) return
        await previewer.preview(buffer)
        if (cancelled) return
        let index = 0
        for (const slide of host.querySelectorAll<HTMLElement>('.pptx-preview-slide-wrapper')) {
          index += 1
          slide.dataset.slide = String(index)
        }
        setSlides(index)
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
      previewer.destroy()
      host.replaceChildren()
    }
  }, [asset.url])

  usePagedReading(facetId, asset.id, scrollRef, state === 'ready', 'slide')

  return (
    <div className="doc-view pptx-view">
      <div className="doc-bar">
        <span className="doc-meta mono">{slides ? t("{0} 张", slides) : '—'}</span>
        <span className="doc-spacer" />
        <button className="doc-btn" title={t("用系统应用打开")} onClick={() => void window.pagemesh.files.open(originalAsset?.id ?? asset.id)}>
          <IconArrowUpRight />
        </button>
      </div>

      <div className="pptx-scroll" ref={scrollRef}>
        {state === 'loading' ? (
          <div className="doc-skeleton">
            <span className="skeleton-line w-70" />
            <span className="skeleton-line w-90" />
            <span className="skeleton-line w-60" />
          </div>
        ) : null}
        {state === 'error' ? (
          <SurfaceNotice kind="file" className="doc-fallback" role="alert" title={t("无法显示这份演示文稿。")}>
            <button className="doc-btn" onClick={() => void window.pagemesh.files.open(originalAsset?.id ?? asset.id)}>
              {t("用系统应用打开")}
            </button>
        </SurfaceNotice>
        ) : null}
        <div className="pptx-doc" ref={hostRef} />
        <DocumentExcerptMarks root={scrollRef} unit="slide" />
      </div>

      <DocumentQuote root={scrollRef} unit="slide" onExcerpt={onExcerpt} />
    </div>
  )
}
