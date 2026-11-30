import { t } from '../lib/language'
import { createPortal } from 'react-dom'
import type { JSX } from 'react'

export interface QuoteMenuState {
  text: string
  x: number
  y: number
}

export function QuoteMenu({
  state,
  onPick,
  onAiPick,
  onDismiss, onMark, marked
}: {
  state: QuoteMenuState
  onPick: () => void
  onAiPick: () => void
  onDismiss: () => void
  onMark?: () => void
  marked?: boolean
}): JSX.Element {
  return createPortal(
    <div
      className="quote-menu"
      style={{ left: Math.max(158, Math.min(state.x, window.innerWidth - 158)), top: Math.max(52, Math.min(state.y - 12, window.innerHeight - 12)) }}
      role="menu"
    >
      <button
        className="quote-btn"
        onPointerDown={(event) => {
          event.preventDefault()
          event.stopPropagation()
        }}
        onClick={onPick}
      >
        {t("摘录")}
      </button>
      <button
        className="quote-btn"
        onPointerDown={(event) => {
          event.preventDefault()
          event.stopPropagation()
        }}
        onClick={onAiPick}
      >
        {t("生成 AI 注释")}
      </button>
      {onMark ? <button type="button" className="quote-btn"
        onPointerDown={(event) => { event.preventDefault(); event.stopPropagation() }} onClick={onMark}>
        {marked ? t("移除标记") : t("标记")}
      </button> : null}
      <button
        className="quote-dismiss"
        title={t("取消")}
        onPointerDown={(event) => {
          event.preventDefault()
          event.stopPropagation()
        }}
        onClick={onDismiss}
      >
        ×
      </button>
    </div>, document.body
  )
}
