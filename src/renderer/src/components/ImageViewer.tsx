import { t } from '../lib/language'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { JSX, PointerEvent as ReactPointerEvent } from 'react'
import { useReadingPosition } from '../lib/reading'
import type { Rect } from '@shared/types'
import type { AssetViewerProps } from './DocumentView'
import { ExcerptPin, useExcerptMarks } from './ExcerptMarks'
import { IconArrowUpRight, IconFit } from './icons'

export function ImageViewer({ asset, facetId, name, onExcerpt }: AssetViewerProps): JSX.Element {
  const { marks } = useExcerptMarks()
  const remote = asset.storage === 'url'
  const stageRef = useRef<HTMLDivElement | null>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const [natural, setNatural] = useState({ w: asset.width, h: asset.height })
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const changed = useRef(false)
  const [mode, setMode] = useState<'pan' | 'region'>('pan')
  const [region, setRegion] = useState<Rect | null>(null)
  const dragRef = useRef<{
    kind: 'pan' | 'region'
    startX: number
    startY: number
    originX: number
    originY: number
  } | null>(null)

  const recordReading = useReadingPosition(facetId, Boolean(natural.w && natural.h), (position) => {
    const stage = stageRef.current
    if (!stage || position?.kind !== 'image' || position.assetId !== asset.id) return
    setZoom(position.zoom)
    setOffset({ x: stage.clientWidth / 2 - position.x * position.zoom, y: stage.clientHeight / 2 - position.y * position.zoom })
  }, asset.id)

  useEffect(() => {
    const stage = stageRef.current
    if (!stage || !changed.current) return
    changed.current = false
    recordReading({ kind: 'image', assetId: asset.id, zoom,
      x: (stage.clientWidth / 2 - offset.x) / zoom, y: (stage.clientHeight / 2 - offset.y) / zoom })
  }, [asset.id, offset, recordReading, zoom])

  const fit = useCallback(() => {
    const stage = stageRef.current
    if (!stage || !natural.w || !natural.h) return
    const next = Math.min((stage.clientWidth - 48) / natural.w, (stage.clientHeight - 48) / natural.h, 1)
    setZoom(next)
    setOffset({ x: (stage.clientWidth - natural.w * next) / 2, y: (stage.clientHeight - natural.h * next) / 2 })
  }, [natural.h, natural.w])

  useEffect(() => {
    if (natural.w && natural.h) fit()
  }, [fit, natural.h, natural.w])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault()
      if (!natural.w) return
      const bounds = stage.getBoundingClientRect()
      const px = event.clientX - bounds.left
      const py = event.clientY - bounds.top
      const factor = event.deltaY < 0 ? 1.12 : 0.89
      const next = Math.min(6, Math.max(0.08, zoom * factor))
      changed.current = true
      setOffset((current) => ({
        x: px - ((px - current.x) * next) / zoom,
        y: py - ((py - current.y) * next) / zoom
      }))
      setZoom(next)
    }
    stage.addEventListener('wheel', onWheel, { passive: false })
    return () => stage.removeEventListener('wheel', onWheel)
  }, [natural.w, zoom])

  const toImage = (event: ReactPointerEvent<HTMLDivElement>): { x: number; y: number } => {
    const stage = stageRef.current
    if (!stage) return { x: 0, y: 0 }
    const bounds = stage.getBoundingClientRect()
    return {
      x: (event.clientX - bounds.left - offset.x) / zoom,
      y: (event.clientY - bounds.top - offset.y) / zoom
    }
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    if (event.target instanceof Element && event.target.closest('.image-capture')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const point = toImage(event)
    if (mode === 'region') {
      setRegion(null)
      dragRef.current = { kind: 'region', startX: point.x, startY: point.y, originX: point.x, originY: point.y }
    } else {
      dragRef.current = {
        kind: 'pan',
        startX: event.clientX,
        startY: event.clientY,
        originX: offset.x,
        originY: offset.y
      }
    }
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current
    if (!drag) return
    if (drag.kind === 'pan') {
      changed.current = true
      setOffset({ x: drag.originX + event.clientX - drag.startX, y: drag.originY + event.clientY - drag.startY })
      return
    }
    const point = toImage(event)
    const x = Math.max(0, Math.min(drag.startX, point.x))
    const y = Math.max(0, Math.min(drag.startY, point.y))
    const w = Math.min(natural.w, Math.max(drag.startX, point.x)) - x
    const h = Math.min(natural.h, Math.max(drag.startY, point.y)) - y
    setRegion(w > 2 && h > 2 ? { x, y, w, h } : null)
  }

  const onPointerUp = (): void => {
    dragRef.current = null
  }

  const capture = (ai = false): void => {
    const image = imgRef.current
    if (!image || !region) return
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(region.w))
    canvas.height = Math.max(1, Math.round(region.h))
    const context = canvas.getContext('2d')
    if (!context) return
    context.drawImage(image, region.x, region.y, region.w, region.h, 0, 0, canvas.width, canvas.height)
    let snapshotDataUrl = ''
    try {
      snapshotDataUrl = canvas.toDataURL('image/png')
    } catch {
      return
    }
    onExcerpt({
      kind: 'image',
      selector: { type: 'image', rect: region },
      snapshotDataUrl
    }, ai)
    setRegion(null)
    setMode('pan')
  }

  const regionScreen = region
    ? {
        left: offset.x + region.x * zoom,
        top: offset.y + region.y * zoom,
        width: region.w * zoom,
        height: region.h * zoom
      }
    : null

  return (
    <div className="doc-view image-view">
      <div className="doc-bar">
        <button className="doc-btn" title={t("适应窗口")} onClick={() => { changed.current = true; fit() }}>
          <IconFit />
        </button>
        <button className="doc-btn mono" onClick={() => { changed.current = true; setZoom(1) }} title={t("实际大小")}>
          1:1
        </button>
        <button
          className={`doc-btn${mode === 'region' ? ' is-active' : ''}`}
          disabled={remote}
          onClick={() => {
            setMode((value) => (value === 'region' ? 'pan' : 'region'))
            setRegion(null)
          }}
          title={remote ? t("网络图片不能框选") : t("框选区域")}
        >
          {t("区域")}
        </button>
        <span className="doc-meta mono">{Math.round(zoom * 100)}%</span>
        <span className="doc-spacer" />
        <button className="doc-btn" title={t("用系统应用打开")} onClick={() => void window.pagemesh.files.open(asset.id)}>
          <IconArrowUpRight />
        </button>
      </div>

      <div
        className={`image-stage${mode === 'region' ? ' is-region' : ''}`}
        ref={stageRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div
          className="image-transform"
          style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})` }}
        >
          <img
            ref={imgRef}
            src={asset.url}
            alt={name}
            crossOrigin={remote ? undefined : 'anonymous'}
            draggable={false}
            onLoad={(event) => {
              const image = event.currentTarget
              setNatural({ w: image.naturalWidth, h: image.naturalHeight })
            }}
          />
          {region ? (
            <div
              className="image-region"
              style={{ left: region.x, top: region.y, width: region.w, height: region.h }}
            />
          ) : null}
        </div>
        {marks.map((mark) => {
          if (mark.selector.type !== 'image') return null
          const { x, y, w, h } = mark.selector.rect
          return <div key={mark.id} className="excerpt-region"
            style={{ left: offset.x + x * zoom, top: offset.y + y * zoom, width: w * zoom, height: h * zoom }}>
            <ExcerptPin mark={mark} />
          </div>
        })}
        {regionScreen ? (
          <div
            className="image-capture"
            style={{
              left: regionScreen.left + regionScreen.width / 2,
              top: regionScreen.top > 56 ? regionScreen.top - 12 : regionScreen.top + regionScreen.height + 36
            }}
          >
            <button className="quote-btn" onPointerDown={(event) => event.stopPropagation()} onClick={() => capture()}>
              {t("摘录所选")}
            </button>
            <button className="quote-btn" onPointerDown={(event) => event.stopPropagation()} onClick={() => capture(true)}>
              {t("生成 AI 注释")}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  )
}
