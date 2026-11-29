import { t } from '../lib/language'
import { useState } from 'react'
import type { JSX, ReactNode } from 'react'

export function ExternalOpenButton({
  url,
  onOpen,
  className,
  children
}: {
  url: string
  onOpen: (url: string) => Promise<void>
  className: string
  children: ReactNode
}): JSX.Element {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  return (
    <button
      className={className}
      disabled={busy}
      aria-busy={busy}
      title={busy ? t("正在打开浏览器") : failed ? t("重试打开浏览器") : t("在外部浏览器打开")}
      onClick={() => {
        if (busy) return
        setBusy(true)
        setFailed(false)
        void onOpen(url)
          .catch(() => setFailed(true))
          .finally(() => setBusy(false))
      }}
    >
      {busy ? t("打开中…") : failed ? t("重试打开") : children}
    </button>
  )
}
