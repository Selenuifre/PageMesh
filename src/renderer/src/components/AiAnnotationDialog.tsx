import { t } from '../lib/language'
import { useState, type JSX } from 'react'
import type { ExcerptMark, PageDetail } from '@shared/types'
import type { ExcerptDraft } from './DocumentView'
import { AiProviderSelect } from './AiSettings'
import { useAiWorkspace } from './AiWorkspace'
import { IconClose } from './icons'

export type AiAnnotationDraft = {
  source: PageDetail
  prompt?: string
  error?: string
} & ({ excerpt: ExcerptDraft } | { mark: ExcerptMark })

export function AiAnnotationDialog({
  draft,
  onGenerate,
  onClose
}: {
  draft: AiAnnotationDraft
  onGenerate: (prompt: string) => void
  onClose: () => void
}): JSX.Element {
  const [prompt, setPrompt] = useState(draft.prompt ?? '')
  const { providers, providerId, onProvider, onSettings } = useAiWorkspace()
  const title = 'mark' in draft ? t("重新生成注释") : t("生成 AI 注释")
  const selector = 'mark' in draft ? draft.mark.selector : draft.excerpt.selector
  const selection = ('excerpt' in draft ? draft.excerpt.text : undefined) ?? (selector.type === 'text' ? selector.quote : '')
  return (
    <div className="link-scrim" onMouseDown={onClose}>
      <form
        className="link-dialog ai-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose()
        }}
        onSubmit={(event) => {
          event.preventDefault()
          if (providerId) onGenerate(prompt.trim())
        }}
      >
        <header className="link-head">
          <h3>{title}</h3>
          <button type="button" className="icon-btn" onClick={onClose} title={t("关闭")}>
            <IconClose />
          </button>
        </header>
        <strong>{draft.source.name}</strong>
        {selection ? (
          <blockquote className="ai-selection">{selection}</blockquote>
        ) : 'excerpt' in draft && draft.excerpt.snapshotDataUrl ? (
          <img className="ai-selection-image" src={draft.excerpt.snapshotDataUrl} alt={t("将发送的截图")} />
        ) : null}
        <label className="link-field">
          <span>{t("提示词（可选）")}</span>
          <textarea
            autoFocus
            rows={3}
            maxLength={2000}
            placeholder={t("例如，解释难点并列出复习问题")}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
          />
        </label>
        {providers.length ? (
          <AiProviderSelect providers={providers} value={providerId} onChange={onProvider} />
        ) : (
          <button type="button" className="doc-btn" onClick={onSettings}>
            {t("配置 AI 服务商")}
          </button>
        )}
        {draft.error ? (
          <p className="link-error" role="alert">
            {draft.error}
          </p>
        ) : null}
        <footer className="link-foot">
          <button className="btn btn-ghost btn-sm" type="button" onClick={onClose}>
            {t("取消")}
          </button>
          <button className="btn btn-primary btn-sm" type="submit" disabled={!providerId}>
            {draft.error ? t("重试生成") : title}
          </button>
        </footer>
      </form>
    </div>
  )
}
