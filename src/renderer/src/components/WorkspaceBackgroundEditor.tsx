import { t } from '../lib/language'
import { useState, type JSX } from 'react'
import type { WorkspaceBackground } from '@shared/types'
import { errorMessage, unwrap } from '../lib/api'
import { IconClose } from './icons'

export function WorkspaceBackgroundEditor({ background, onChange, onClose }: {
  background: WorkspaceBackground
  onChange: (background: WorkspaceBackground) => void
  onClose: () => void
}): JSX.Element {
  const [color, setColor] = useState(background.color)
  const [opacity, setOpacity] = useState(background.opacity)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async (action: 'pick' | 'save' | 'remove'): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const input = { color, opacity, removeImage: action === 'remove' }
      const next = await unwrap(action === 'pick' ? window.pagemesh.backgrounds.pick(input) : window.pagemesh.backgrounds.save(input))
      if (!next) return
      onChange(next)
      if (action === 'save') onClose()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="link-scrim">
    <form className="workspace-background-editor" role="dialog" aria-modal="true" aria-label={t("工作区背景")}
      onSubmit={(event) => { event.preventDefault(); void save('save') }}
      onKeyDown={(event) => { if (event.key === 'Escape' && !busy) onClose() }}>
      <header>
        <strong>{t("工作区背景")}</strong>
        <button type="button" className="pane-icon-btn" title={t("关闭背景设置")} onClick={onClose} disabled={busy}>
          <IconClose />
        </button>
      </header>
      <label>
        <span>{t("背景颜色")}</span>
        <input type="color" autoFocus value={color || (document.documentElement.dataset.theme === 'dark' ? '#1b1c20' : '#fafafa')} onChange={(event) => setColor(event.target.value)} disabled={busy} />
      </label>
      <button type="button" className="text-btn" disabled={busy || !color} onClick={() => setColor('')}>{t("恢复默认色")}</button>
      <label>
        <span>{t("图片不透明度")} <output>{Math.round(opacity * 100)}%</output></span>
        <input type="range" min={0} max={1} step={0.01} value={opacity}
          onChange={(event) => setOpacity(event.target.valueAsNumber)} disabled={busy} />
      </label>
      <div className="workspace-background-actions">
        <button type="button" className="doc-btn" disabled={busy} onClick={() => void save('pick')}>{t("选择图片")}</button>
        {background.image ? <button type="button" className="doc-btn" disabled={busy}
          onClick={() => void save('remove')}>{t("移除图片")}</button> : null}
        <button className="btn btn-primary btn-sm" disabled={busy}>{t("应用")}</button>
      </div>
      {error ? <div className="link-error" role="alert">{error}</div> : null}
    </form>
    </div>
  )
}
