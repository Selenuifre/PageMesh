import { SurfaceNotice } from './SurfaceNotice'
import { t } from '../lib/language'
import { BrowserPageView } from './BrowserPageView'
import { ExternalOpenButton } from './ExternalOpenButton'
import { lazy, useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import type { PageDetail, WebMeta, WebStateEvent } from '@shared/types'
import type { PickExcerpt } from './DocumentView'
import { IconArrowUpRight } from './icons'
import { WebCaptureButton, WebScreenshotMarks } from './WebScreenshotTools'

const PdfViewer = lazy(async () => ({ default: (await import('./PdfViewer')).PdfViewer }))

function BookmarkView({ name, web, onOpenExternal }: {
  name: string
  web: WebMeta
  onOpenExternal: (url: string) => Promise<void>
}): JSX.Element {
  return (
    <div className="bookmark-view">
      <span className="bookmark-site mono">{web.site}</span>
      <h2>{web.title || name}</h2>
      <p className="bookmark-url mono">{web.url}</p>
      <ExternalOpenButton className="btn btn-ghost btn-sm" url={web.url} onOpen={onOpenExternal}>
        {t("在外部浏览器打开")}
      </ExternalOpenButton>
    </div>
  )
}

export function EmbedView({
  page,
  onOpenExternal
}: {
  page: PageDetail
  onOpenExternal: (url: string) => Promise<void>
}): JSX.Element {
  const embed = page.embed
  if (!embed) return <SurfaceNotice kind="links" className="doc-fallback" title={t("链接缺失。")} />
  return (
    <div className="embed-view">
      <div className="embed-bar">
        <span className="doc-meta mono">{embed.provider.toUpperCase()}</span>
        <span className="embed-title">{embed.title}</span>
        <span className="doc-spacer" />
        <ExternalOpenButton className="doc-btn" url={embed.url} onOpen={onOpenExternal}>
          <IconArrowUpRight />
        </ExternalOpenButton>
      </div>
      <iframe
        className="embed-frame"
        src={embed.embedUrl}
        title={embed.title || page.name}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  )
}

export function WebPageView({
  page,
  live,
  uncovered,
  placement,
  onExcerpt,
  onCapture,
  onOpenExternal
}: {
  page: PageDetail
  live: boolean
  uncovered: boolean
  placement: string
  onExcerpt: PickExcerpt
  onCapture: () => void
  onOpenExternal: (url: string) => Promise<void>
}): JSX.Element {
  const web = page.web
  const reportBounds = useRef<() => void>(undefined)
  const slotRef = useRef<HTMLDivElement | null>(null)
  const [runtime, setRuntime] = useState<WebStateEvent | null>(null)
  const state = runtime?.state ?? web?.state ?? 'cold'
  const snapshot = runtime?.snapshot ?? web?.snapshot
  const archive = runtime?.archive ?? web?.archive
  const archived = state === 'archived'

  useEffect(() => {
    if (!web) return
    return window.pagemesh.web.onState((event) => {
      if (event.facetId !== page.facetId) return
      setRuntime(event)
    })
  }, [page.facetId, web])

  useEffect(() => {
    if (!live || !web || web.mode !== 'live' || archived) return
    const slot = slotRef.current
    if (!slot) return
    let frame = 0
    const report = (): void => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        const rect = slot.getBoundingClientRect()
        if (rect.width < 2 || rect.height < 2) return
        void window.pagemesh.web.activate({
          pageId: page.id,
          facetId: page.facetId,
          bounds: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
        })
      })
    }
    reportBounds.current = report
    report()
    const observer = new ResizeObserver(report)
    observer.observe(slot)
    window.addEventListener('resize', report)
    return () => {
      reportBounds.current = undefined
      observer.disconnect()
      window.removeEventListener('resize', report)
      window.cancelAnimationFrame(frame)
      void window.pagemesh.web.deactivate(page.facetId)
    }
  }, [archived, live, page.facetId, page.id, web])

  useEffect(() => { reportBounds.current?.() }, [placement])

  if (!web) return <SurfaceNotice kind="links" className="doc-fallback" title={t("链接缺失。")} />
  if (web.mode === 'browser') return <BrowserPageView page={page} uncovered={uncovered} placement={placement} onCapture={onCapture} onOpenExternal={onOpenExternal} />
  if (web.mode === 'bookmark') return <BookmarkView name={page.name} web={web} onOpenExternal={onOpenExternal} />

  if (archived && archive) {
    return <PdfViewer name={page.name} facetId={page.facetId} asset={archive} onExcerpt={onExcerpt} />
  }

  return (
    <div className="web-view">
      <div className="doc-bar">
        <span className="doc-meta">{t('长文阅读')}</span>
        <span className="doc-spacer" />
        <WebCaptureButton ready={live && runtime?.canCapture === true} onCapture={onCapture} />
      </div>
      <div className="web-slot" ref={slotRef}>
        {snapshot ? <img className="web-snapshot" src={snapshot.url} alt="" /> : null}
        {!snapshot ? (
          <div className="web-placeholder">
            <span className="web-site mono">{web.site}</span>
            <h2>{web.title || page.name}</h2>
            <p className="web-url mono">{web.url}</p>
            <ExternalOpenButton className="btn btn-ghost btn-sm" url={web.url} onOpen={onOpenExternal}>
              {t("在外部浏览器打开")}
            </ExternalOpenButton>
          </div>
        ) : null}
      </div>
      <WebScreenshotMarks />
    </div>
  )
}
