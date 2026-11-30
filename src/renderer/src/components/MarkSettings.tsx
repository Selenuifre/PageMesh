import { useEffect, useState, type CSSProperties, type JSX } from 'react'
import { DEFAULT_MARK_STYLE, type MarkStyle } from '@shared/types'
import { t } from '../lib/language'
import { errorMessage, unwrap } from '../lib/api'
import { HelpDialog } from './HelpDialog'
import { PaperLight } from './PaperLight'

export function MarkSettings({ onClose }: { onClose: () => void }): JSX.Element {
  const [style, setStyle] = useState(DEFAULT_MARK_STYLE)
  const [ready, setReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    void unwrap(window.pagemesh.marks.style()).then((value) => {
      if (active) { setStyle(value); setReady(true) }
    }).catch((cause) => { if (active) setError(errorMessage(cause)) })
    return () => { active = false }
  }, [])
  const save = async (): Promise<void> => {
    if (!ready || saving) return
    setSaving(true)
    try { await unwrap(window.pagemesh.marks.setStyle(style)); onClose() }
    catch (cause) { setError(errorMessage(cause)); setSaving(false) }
  }

  return <HelpDialog className="format-change mark-settings" label={t("标记设置")} onClose={onClose}>
    <header><strong>{t("标记设置")}</strong></header>
    <form onSubmit={(event) => { event.preventDefault(); void save() }}>
      <div className="mark-settings-preview" style={{
        '--text-mark-background': style.highlightColor,
        '--text-mark-line': style.underlineColor,
        '--text-mark-underline': style.underline
      } as CSSProperties}>
        <span className="markdown-text-mark">{t("标记预览")}</span>
        <PaperLight />
      </div>
      <fieldset disabled={!ready || saving}>
        <label className="link-field"><span>{t("下划线样式")}</span>
          <select value={style.underline} onChange={(event) => setStyle({ ...style, underline: event.target.value as MarkStyle['underline'] })}>
            <option value="solid">{t("直线")}</option>
            <option value="wavy">{t("波浪线")}</option>
          </select>
        </label>
        <label className="mark-color"><span>{t("下划线颜色")}</span>
          <input type="color" value={style.underlineColor} onChange={(event) => setStyle({ ...style, underlineColor: event.target.value })} />
        </label>
        <label className="mark-color"><span>{t("高亮颜色")}</span>
          <input type="color" value={style.highlightColor} onChange={(event) => setStyle({ ...style, highlightColor: event.target.value })} />
        </label>
      </fieldset>
      {error ? <p role="alert">{error}</p> : null}
      <div className="dialog-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>{t("取消")}</button>
        <button type="submit" className="btn btn-primary" disabled={!ready || saving}>{t("保存")}</button>
      </div>
    </form>
  </HelpDialog>
}
