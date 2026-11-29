import { useRef, useState, type JSX, type PointerEvent } from 'react'
import type { Rect } from '@shared/types'
import { t } from '../lib/language'
import type { ExcerptDraft } from './DocumentView'
import { HelpDialog } from './HelpDialog'
import { IconClose, IconSparkle } from './icons'

export function WebCaptureDialog({ name, dataUrl, onClose, onContinue }: {
  name: string
  dataUrl: string
  onClose: () => void
  onContinue: (excerpt: ExcerptDraft) => void
}): JSX.Element {
  const image = useRef<HTMLImageElement>(null)
  const start = useRef<{ id: number; x: number; y: number }>(undefined)
  const [region, setRegion] = useState<Rect>()
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const title = t('网页截图')
  const point = (event: PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
      y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height))
    }
  }
  const select = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || status !== 'ready') return
    event.currentTarget.setPointerCapture(event.pointerId)
    start.current = { ...point(event), id: event.pointerId }
    setRegion(undefined)
  }
  const move = (event: PointerEvent<HTMLDivElement>): void => {
    const origin = start.current
    if (origin?.id !== event.pointerId) return
    const { x, y } = point(event)
    const w = Math.abs(x - origin.x)
    const h = Math.abs(y - origin.y)
    setRegion(w * event.currentTarget.clientWidth >= 4 && h * event.currentTarget.clientHeight >= 4
      ? { x: Math.min(x, origin.x), y: Math.min(y, origin.y), w, h } : undefined)
  }
  const continueWithScreenshot = (): void => {
    const pixels = image.current
    if (!pixels?.naturalWidth) return
    const whole = { x: 0, y: 0, w: pixels.naturalWidth, h: pixels.naturalHeight }
    const rect = region ? {
      x: Math.floor(region.x * whole.w),
      y: Math.floor(region.y * whole.h),
      w: Math.round((region.x + region.w) * whole.w) - Math.floor(region.x * whole.w),
      h: Math.round((region.y + region.h) * whole.h) - Math.floor(region.y * whole.h)
    } : whole
    let screenshot = dataUrl
    if (region) {
      const canvas = document.createElement('canvas')
      canvas.width = rect.w
      canvas.height = rect.h
      const context = canvas.getContext('2d')
      if (!context || !rect.w || !rect.h) return
      context.drawImage(pixels, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h)
      screenshot = canvas.toDataURL('image/jpeg', 0.92)
    }
    onContinue({ kind: 'image', selector: { type: 'image', rect }, snapshotDataUrl: screenshot })
  }

  return (
    <HelpDialog label={title} className="web-capture-dialog" onClose={onClose}>
      <header className="link-head">
        <div><h3>{title}</h3><p>{name}</p></div>
        <button type="button" className="icon-btn" aria-label={t('关闭')} onClick={onClose}><IconClose /></button>
      </header>
      <p className="web-capture-hint" role={status === 'error' ? 'alert' : undefined}>{status === 'error'
        ? t('无法截取网页画面，请等待网页加载后重试。')
        : t('拖动框选要注释的区域，或使用整个截图。')}</p>
      <div className="web-capture-stage">
        <div className="web-capture-image" onPointerDown={select} onPointerMove={move}
          onPointerUp={(event) => { move(event); start.current = undefined }}
          onPointerCancel={() => { start.current = undefined; setRegion(undefined) }}
          onLostPointerCapture={() => { start.current = undefined }}>
          <img ref={image} src={dataUrl} alt={t('网页截图预览')} draggable={false}
            onLoad={() => setStatus('ready')} onError={() => setStatus('error')} />
          {region ? <span className="web-capture-region" aria-hidden="true" style={{
            left: `${region.x * 100}%`, top: `${region.y * 100}%`,
            width: `${region.w * 100}%`, height: `${region.h * 100}%`
          }} /> : null}
        </div>
      </div>
      <footer className="link-foot">
        {region ? <button type="button" className="btn btn-ghost btn-sm web-capture-reset"
          onClick={() => setRegion(undefined)}>{t('使用整个截图')}</button> : null}
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>{t('取消')}</button>
        <button type="button" className="btn btn-primary btn-sm" data-initial-focus disabled={status !== 'ready'}
          onClick={continueWithScreenshot}><IconSparkle />{t('继续生成 AI 注释')}</button>
      </footer>
    </HelpDialog>
  )
}
