import { t } from '../lib/language'
import { useEffect, useState, type JSX } from 'react'
import type { WindowState } from '@shared/api'
import { IconClose, IconMaximize, IconMinimize, IconRestore } from './icons'

export function WindowControls(): JSX.Element | null {
  const [state, setState] = useState<WindowState | null>(null)
  useEffect(() => {
    let reading = true
    const unsubscribe = window.pagemesh.window.onState((next) => {
      reading = false
      setState(next)
    })
    void window.pagemesh.window.state().then((result) => {
      if (reading && result.ok) setState(result.data)
    })
    return () => {
      reading = false
      unsubscribe()
    }
  }, [])

  if (!state) return null
  const restore = state.maximized || state.fullscreen
  const sizeLabel = state.fullscreen ? t("退出全屏") : restore ? t("还原窗口") : t("最大化")
  return (
    <div className="window-controls" role="group" aria-label={t("窗口控制")}>
      <button
        className="icon-btn"
        title={t("最小化")}
        aria-label={t("最小化")}
        onClick={() => void window.pagemesh.window.command('minimize')}
      >
        <IconMinimize />
      </button>
      <button
        className="icon-btn"
        title={sizeLabel}
        aria-label={sizeLabel}
        onClick={() => void window.pagemesh.window.command('maximize')}
      >
        {restore ? <IconRestore /> : <IconMaximize />}
      </button>
      <button
        className="icon-btn window-close"
        title={t("关闭窗口")}
        aria-label={t("关闭窗口")}
        onClick={() => void window.pagemesh.window.command('close')}
      >
        <IconClose />
      </button>
    </div>
  )
}
