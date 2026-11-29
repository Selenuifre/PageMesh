import { t } from '../lib/language'
import { useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import type { BrowserOption, HostedBrowser, PageDetail } from '@shared/types'
import { unwrap, errorMessage } from '../lib/api'
import { WebCaptureButton, WebScreenshotMarks } from './WebScreenshotTools'

export function BrowserPageView({ page, uncovered, placement, onCapture, onOpenExternal }: {
  page: PageDetail; uncovered: boolean; placement: string; onCapture: () => void; onOpenExternal: (url: string) => void
}): JSX.Element {
  const reportBounds = useRef<() => void>(undefined)
  const slot = useRef<HTMLDivElement>(null)
  const [enabled, setEnabled] = useState(false)
  const launch = useRef(false)
  const [status, setStatus] = useState('')
  const [attached, setAttached] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [browsers, setBrowsers] = useState<BrowserOption[]>()
  const [selected, setSelected] = useState<HostedBrowser>()
  const browser = browsers?.find(({ id }) => id === selected)

  useEffect(() => window.pagemesh.browser.onStatus(({ facetId, message }) => {
    if (facetId !== page.facetId) return
    launch.current = false
    setEnabled(false)
    setAttached(false)
    setStatus(message ? errorMessage(new Error(message)) : t('这个浏览器窗口已解除托管。'))
  }), [page.facetId])

  useEffect(() => {
    let disposed = false
    void unwrap(window.pagemesh.browser.list())
      .then((options) => {
        if (disposed) return
        const preferred = localStorage.getItem('pagemesh.hostedBrowser')
        setBrowsers(options)
        setSelected((options.find(({ id }) => id === preferred) ?? options[0])?.id)
      })
      .catch((error) => {
        if (!disposed) {
          setBrowsers([])
          setStatus(errorMessage(error))
        }
      })
    return () => {
      disposed = true
    }
  }, [])

  useEffect(() => {
    if (!enabled || !selected || !slot.current) return
    if (!uncovered) {
      if (!launch.current) {
        setEnabled(false)
        setStatus(t('已取消打开浏览器。'))
      }
      return
    }
    let disposed = false
    let frame = 0
    let opening = false
    let pending = false
    const update = (): void => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        if (opening) {
          pending = true
          return
        }
        const bounds = slot.current?.getBoundingClientRect()
        if (!bounds || bounds.width < 2 || bounds.height < 2) return
        opening = true
        const api = window.pagemesh.browser
        void unwrap(
          (launch.current ? api.resize : api.activate)({
            pageId: page.id,
            facetId: page.facetId,
            browser: selected,
            bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
          })
        )
          .then(({ attached }) => {
            if (disposed) return
            launch.current = attached
            setAttached(attached)
            if (!attached) setEnabled(false)
            setStatus(attached ? '' : t("这个浏览器窗口已解除托管。"))
          })
          .catch((error) => {
            if (!disposed) {
              launch.current = false
              setStatus(errorMessage(error))
              setEnabled(false)
              setAttached(false)
            }
          })
          .finally(() => {
            opening = false
            if (pending && !disposed) {
              pending = false
              update()
            }
          })
      })
    }
    reportBounds.current = update
    const observer = new ResizeObserver(update)
    observer.observe(slot.current)
    window.addEventListener('resize', update)
    update()
    return () => {
      disposed = true
      reportBounds.current = undefined
      window.cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('resize', update)
      void window.pagemesh.browser.hide(page.facetId)
    }
  }, [enabled, uncovered, selected, page.id, page.facetId])

  useEffect(() => { reportBounds.current?.() }, [placement])
  return (
    <div className="doc-view browser-page">
      <div className="doc-bar">
        <span className="doc-meta">{browser ? t(browser.name) : t("浏览器模式")}</span>
        <span className="doc-spacer" />
        <button
          className="doc-btn browser-restore"
          disabled={!attached || restoring}
          onClick={() => {
            // Stop sending layout updates while restoring the independent window.
            launch.current = false
            setEnabled(false)
            setRestoring(true)
            void unwrap(window.pagemesh.browser.detach(page.facetId))
              .then(() => {
                setAttached(false)
                setStatus(t("已恢复为独立浏览器窗口"))
              })
              .catch((error) => setStatus(errorMessage(error)))
              .finally(() => setRestoring(false))
          }}
        >
          {t("恢复浏览器窗口")}
        </button>
        <WebCaptureButton ready={enabled && attached && uncovered && !restoring} onCapture={onCapture} />
      </div>
      <div className="web-slot" ref={slot} style={{ flex: 1, minHeight: 0 }}>
        <div className="web-placeholder">
          <h2>{page.name}</h2>
          <p className="web-url mono">{page.web?.url}</p>
          <p role="status">
            {status ||
              (browsers === undefined
                ? t("正在查找已安装的浏览器…")
                : browsers.length
                  ? t("沿用所选浏览器当前配置。切换页面时视频可能继续播放。")
                  : t("未检测到可内嵌的浏览器。支持 Edge、Chrome、Brave、Vivaldi 和夸克。"))}
          </p>
          {enabled && !attached && (
            <button className="doc-btn" onClick={() => {
              setEnabled(false)
              setStatus(t('已取消打开浏览器。'))
            }}>{t('取消')}</button>
          )}
          {!enabled && (
            <div className="browser-page-actions">
              {Boolean(browsers?.length) && (
                <select
                  className="doc-btn"
                  aria-label={t("浏览器")}
                  value={selected ?? ''}
                  disabled={restoring || attached}
                  onChange={(event) => {
                    const value = browsers?.find(({ id }) => id === event.target.value)?.id
                    if (!value) return
                    setSelected(value)
                    localStorage.setItem('pagemesh.hostedBrowser', value)
                    setStatus('')
                  }}
                >
                  {browsers?.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {t(name)}
                    </option>
                  ))}
                </select>
              )}
              <button
                className="btn btn-primary btn-sm"
                disabled={!browser || restoring || attached}
                onClick={() => {
                  if (!browser) return
                  setStatus(t("正在连接 {0}…", t(browser.name)))
                  setEnabled(true)
                }}
              >
                {t("在此浏览")}
              </button>
              {page.web?.url && status && (
                <button className="doc-btn" onClick={() => onOpenExternal(page.web!.url)}>
                  {t('在外部浏览器打开')}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      <WebScreenshotMarks />
    </div>
  )
}
