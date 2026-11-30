import { SurfaceNotice } from './SurfaceNotice'
import { t } from '../lib/language'
import { useRef, useState } from 'react'
import type { JSX } from 'react'
import { useReadingPosition } from '../lib/reading'
import { formatTimecode } from '@shared/excerpt'
import type { AssetViewerProps } from './DocumentView'
import { ExcerptPin, useExcerptMarks } from './ExcerptMarks'
import { IconArrowUpRight } from './icons'

export function VideoViewer({ asset, facetId, onExcerpt }: AssetViewerProps): JSX.Element {
  const { marks } = useExcerptMarks()
  const remote = asset.storage === 'url'
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState(false)

  const recordReading = useReadingPosition(facetId, ready && !error, (position) => {
    const video = videoRef.current
    if (!video || position?.kind !== 'video' || position.assetId !== asset.id || !Number.isFinite(video.duration)) return
    video.currentTime = Math.min(position.seconds, video.duration)
  }, asset.id)

  const capture = (ai = false): void => {
    const video = videoRef.current
    if (!video || video.readyState < 2 || !video.videoWidth) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const context = canvas.getContext('2d')
    if (!context) return
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    onExcerpt({
      kind: 'video',
      selector: { type: 'video', time: video.currentTime },
      snapshotDataUrl: canvas.toDataURL('image/jpeg', 0.9)
    }, ai)
  }

  const source = asset.url
  const anchors = marks.filter((mark) => mark.selector.type === 'video')
  const seek = (target: number): void => {
    if (videoRef.current) videoRef.current.currentTime = target
  }

  return (
    <div className="doc-view video-view">
      <div className="doc-bar">
        <span className="doc-meta mono">{formatTimecode(time)}</span>
        <button
          className="doc-btn"
          onClick={() => capture()}
          disabled={!source || !ready || error || remote}
          title={remote ? t("网络视频不能截帧") : t("摘录当前帧")}
        >
          {t("摘录这一帧")}
        </button>
        <button className="doc-btn" onClick={() => capture(true)} disabled={!source || !ready || error || remote} title={t("为当前帧生成 AI 注释")}>
          {t("生成 AI 注释")}
        </button>
        <span className="doc-spacer" />
        <button className="doc-btn" title={t("用系统应用打开")} onClick={() => void window.pagemesh.files.open(asset.id)}>
          <IconArrowUpRight />
        </button>
      </div>

      <div className="video-stage">
        {source && !error ? (
          <video
            ref={videoRef}
            src={source}
            controls
            playsInline
            preload="metadata"
            crossOrigin={!remote ? 'anonymous' : undefined}
            onDurationChange={(event) => setDuration(event.currentTarget.duration)}
            onTimeUpdate={(event) => {
              const seconds = event.currentTarget.currentTime
              setTime(seconds)
              if (Number.isFinite(event.currentTarget.duration)) recordReading({ kind: 'video', assetId: asset.id, seconds })
            }}
            onSeeked={(event) => recordReading({ kind: 'video', assetId: asset.id, seconds: event.currentTarget.currentTime })}
            onLoadedMetadata={() => setReady(true)}
            onError={() => setError(true)}
          />
        ) : (
          <SurfaceNotice kind="file" className="doc-fallback" title={error ? t("无法播放这个视频。") : t("视频文件缺失。")} />
        )}
      </div>
      {anchors.length && !error && Number.isFinite(duration) && duration > 0 ? (
        <div className="video-excerpt-track" aria-label={t("带注释的视频时间轴")}>
          <input type="range" min={0} max={duration} step={0.01} value={time}
            aria-label={t("视频进度")} aria-valuetext={formatTimecode(time)}
            onChange={(event) => seek(event.target.valueAsNumber)} />
          <div className="video-excerpt-pins">
            {anchors.map((mark) => {
              if (mark.selector.type !== 'video') return null
              const at = Math.min(duration, mark.selector.time)
              return <span key={mark.id} style={{ left: `${at / duration * 100}%` }}>
                <ExcerptPin mark={{ ...mark, name: `${formatTimecode(at)} · ${mark.name}` }} beforeOpen={() => seek(at)} />
              </span>
            })}
          </div>
        </div>
      ) : null}
    </div>
  )
}
