import { t } from '../lib/language'
import { useEffect, useState, type JSX } from 'react'
import type { AiAnnotationOptions } from '@shared/ai'
import { errorMessage, unwrap } from '../lib/api'
import { IconClose } from './icons'

export function AiAnnotationSettings({ onClose }: { onClose: () => void }): JSX.Element {
  const [options, setOptions] = useState<AiAnnotationOptions>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let current = true
    void unwrap(window.pagemesh.ai.annotationOptions()).then((value) => {
      if (current) setOptions(value)
    }).catch((cause) => {
      if (current) setError(errorMessage(cause))
    })
    return () => { current = false }
  }, [])

  return <div className="link-scrim" onMouseDown={(event) => {
    if (event.target === event.currentTarget && !busy) onClose()
  }}>
    <form className="format-change" role="dialog" aria-modal="true" aria-label={t("AI 自动注释")}
      onKeyDown={(event) => { if (event.key === 'Escape' && !busy) onClose() }}
      onSubmit={async (event) => {
        event.preventDefault()
        if (!options || busy) return
        setBusy(true)
        setError('')
        try {
          await unwrap(window.pagemesh.ai.setAnnotationOptions(options))
          onClose()
        } catch (cause) {
          setError(errorMessage(cause))
          setBusy(false)
        }
      }}>
      <header>
        <strong>{t("AI 自动注释")}</strong>
        <button className="icon-btn" type="button" aria-label={t("关闭")} disabled={busy} onClick={onClose}><IconClose /></button>
      </header>
      {options ? <fieldset className="ai-annotation-options" disabled={busy} aria-label={t("注释生成选项")}>
        <label className="ai-annotation-search">
          <input autoFocus type="checkbox" checked={options.webSearch}
            onChange={(event) => setOptions({ ...options, webSearch: event.target.checked })} />
          {t("联网搜索")}
        </label>
        <label className="link-field">
          <span>{t("推理强度")}</span>
          <select className="ai-select" value={options.deepThinking ? 'high' : 'default'}
            onChange={(event) => setOptions({ ...options, deepThinking: event.target.value === 'high' })}>
            <option value="default">{t("默认")}</option>
            <option value="high">{t("高")}</option>
          </select>
        </label>
      </fieldset> : !error ? <p role="status">{t("正在读取设置…")}</p> : null}
      {error ? <p className="link-error" role="alert">{error}</p> : null}
      <div className="dialog-actions"><button className="btn btn-primary btn-sm" disabled={!options || busy}>{t("保存")}</button></div>
    </form>
  </div>
}
