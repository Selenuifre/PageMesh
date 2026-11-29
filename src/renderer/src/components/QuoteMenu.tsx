import { t } from '../lib/language'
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
  onDismiss
}: {
  state: QuoteMenuState
  onPick: () => void
  onAiPick: () => void
  onDismiss: () => void
}): JSX.Element {
  return (
    <div
      className="quote-menu"
      style={{ left: Math.max(96, Math.min(state.x, window.innerWidth - 96)), top: Math.max(52, state.y - 12) }}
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
    </div>
  )
}
