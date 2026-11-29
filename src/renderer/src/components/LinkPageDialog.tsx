import { t } from '../lib/language'
import { useState } from 'react'
import type { FormEvent, JSX } from 'react'
import { IconClose } from './icons'

export interface LinkPageDraft {
  url: string
  name: string
}

export function LinkPageDialog({
  onCreate,
  onClose
}: {
  onCreate: (draft: LinkPageDraft) => Promise<boolean>
  onClose: () => void
}): JSX.Element {
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    const raw = url.trim()
    try {
      const parsed = new URL(raw)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('protocol')
    } catch {
      setError(t("请输入完整的 http(s) 地址"))
      return
    }
    setError('')
    setBusy(true)
    try {
      const created = await onCreate({ url: raw, name: name.trim() })
      if (created) onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="link-scrim" onMouseDown={onClose}>
      <form
        className="link-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("链接页")}
        onSubmit={(event) => void submit(event)}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="link-head">
          <h3>{t("链接页")}</h3>
          <button type="button" className="icon-btn" onClick={onClose} title={t("关闭")}>
            <IconClose />
          </button>
        </header>

        <label className="link-field">
          <span>{t("地址")}</span>
          <input
            value={url}
            autoFocus
            spellCheck={false}
            placeholder="https://"
            onChange={(event) => {
              setUrl(event.target.value)
              if (error) setError('')
            }}
          />
        </label>

        <label className="link-field">
          <span>{t("名称")}</span>
          <input value={name} maxLength={64} placeholder={t("可选")} onChange={(event) => setName(event.target.value)} />
        </label>

        {error ? <p className="link-error">{error}</p> : null}

        <footer className="link-foot">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            {t("取消")}
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !url.trim()}>
            {t("创建")}
          </button>
        </footer>
      </form>
    </div>
  )
}
