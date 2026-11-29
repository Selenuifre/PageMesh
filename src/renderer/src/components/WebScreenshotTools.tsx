import type { JSX } from 'react'
import { t } from '../lib/language'
import { ExcerptPin, useExcerptMarks } from './ExcerptMarks'
import { IconCapture } from './icons'

export function WebCaptureButton({ ready, onCapture }: { ready: boolean; onCapture: () => void }): JSX.Element {
  const label = t('截图并添加 AI 注释')
  return (
    <button type="button" className="doc-btn web-capture-button" title={label} aria-label={label}
      disabled={!ready} onClick={onCapture}><IconCapture /><span>{label}</span></button>
  )
}

export function WebScreenshotMarks(): JSX.Element | null {
  const { marks } = useExcerptMarks()
  const screenshots = marks.filter(({ selector }) => selector.type === 'image')
  if (!screenshots.length) return null
  const label = t('截图注释')
  return (
    <div className="web-screenshot-marks" role="group" aria-label={label}>
      <span className="doc-meta">{label}</span>
      {screenshots.map((mark) => <ExcerptPin key={mark.id} mark={mark} />)}
    </div>
  )
}
