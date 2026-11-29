import { getLanguage, setLanguage, t, useLanguage } from './lib/language'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import type { NotebookOpen } from '@shared/types'
import type { UiPreferences, WindowCommand } from '@shared/api'
import { emptyLayout } from '@shared/layout'
import { setPanePage } from '@shared/openRules'
import { Launcher } from './components/Launcher'
import { Notebook } from './components/Notebook'
import { WindowControls } from './components/WindowControls'
import { QuickTour } from './components/QuickTour'
import { HelpDialog } from './components/HelpDialog'
import { errorMessage, unwrap } from './lib/api'
import { flushEditors } from './lib/contentSave'

type Route = { kind: 'loading' | 'launcher' } | { kind: 'notebook'; data: NotebookOpen; detached?: boolean }

export default function App(): JSX.Element {
  const [route, setRoute] = useState<Route>({ kind: 'loading' })
  const [theme, setTheme] = useState<UiPreferences['theme']>('light')
  const [windowError, setWindowError] = useState('')
  const [notice, setNotice] = useState('')
  const [copyOpen, setCopyOpen] = useState(false)
  const [copyBusy, setCopyBusy] = useState(false)
  const [copyProgress, setCopyProgress] = useState<number>()
  const [copyCancelling, setCopyCancelling] = useState(false)
  const [rename, setRename] = useState<string>()
  const [renameBusy, setRenameBusy] = useState(false)
  const [tourOpen, setTourOpen] = useState(false)
  const savingCopy = useRef(false)
  const prefsReady = useRef(false)
  const language = useLanguage()
  const showTour = useCallback(() => setTourOpen(true), [])
  const closeTour = useCallback(() => {
    setTourOpen(false)
    void window.pagemesh.window.setUiPreferences({ tourSeen: true })
  }, [])

  useEffect(() => {
    document.documentElement.lang = language
    void window.pagemesh.window.setLanguage(language)
    if (prefsReady.current) void window.pagemesh.window.setUiPreferences({ language })
  }, [language])

  useEffect(() => {
    let disposed = false
    const apply = (prefs: UiPreferences): void => {
      if (getLanguage() !== prefs.language) setLanguage(prefs.language)
      setTheme(prefs.theme)
    }
    const off = window.pagemesh.window.onUiPreferences(apply)
    void (async () => {
      const stored = await unwrap(window.pagemesh.window.getUiPreferences())
      const prefs = stored ?? {
        theme: localStorage.getItem('pm:theme') === 'dark' ? 'dark' : 'light',
        tourSeen: localStorage.getItem('pm:tour-seen') === '1', language: getLanguage()
      } satisfies UiPreferences
      if (!stored) await unwrap(window.pagemesh.window.setUiPreferences(prefs))
      if (disposed) return
      apply(prefs)
      prefsReady.current = true
      await unwrap(window.pagemesh.window.setLanguage(prefs.language))
      const target = await unwrap(window.pagemesh.window.pageContext())
      const data = await unwrap(window.pagemesh.notebooks.current())
      if (disposed) return
      if (!data) {
        setRoute({ kind: 'launcher' })
      } else {
        if (target) {
          const layout = emptyLayout()
          data.layout = setPanePage(layout, layout.panes[0]!.id, target.pageId, target.facetId, 'fill')
        }
        setRoute({ kind: 'notebook', data, detached: Boolean(target) })
        if (!target) void window.pagemesh.window.setMode('notebook')
      }
      setTourOpen(!prefs.tourSeen && !target)
    })().catch((cause) => {
      if (!disposed) setWindowError(errorMessage(cause))
    })
    return () => { disposed = true; off() }
  }, [])

  useEffect(() => window.pagemesh.window.onCloseRequest(() => {
    if (savingCopy.current) {
      void window.pagemesh.window.finishClose(false)
      return
    }
    const root = document.getElementById('root')
    if (root) root.inert = true
    setWindowError('')
    void flushEditors().then(async () => {
      const closing = await unwrap(window.pagemesh.window.finishClose(true))
      if (!closing && root) root.inert = false
    }).catch((cause) => {
      if (root) root.inert = false
      setWindowError(t('无法关闭窗口。{0}', errorMessage(cause)))
      void window.pagemesh.window.finishClose(false)
    })
  }), [])

  useEffect(() => {
    document.title = route.kind === 'notebook' ? route.data.notebook.name + ' · PageMesh' : 'PageMesh'
  }, [route])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  const goLauncher = useCallback(() => {
    const close = async (): Promise<void> => {
      if (route.kind === 'notebook' && !route.detached) await unwrap(window.pagemesh.notebooks.showLibrary())
      await unwrap(window.pagemesh.window.command('close'))
    }
    void close().catch((cause) => setWindowError(errorMessage(cause)))
  }, [route])

  useEffect(() => {
    const handleKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing) return
      if (event.target instanceof Element && event.target.closest('dialog[open]')) return
      let command: WindowCommand | undefined
      if (event.key === 'F11') command = 'fullscreen'
      else if (event.ctrlKey || event.metaKey) {
        if (event.shiftKey && event.key.toLowerCase() === 'l' && route.kind === 'notebook') {
          event.preventDefault()
          goLauncher()
          return
        }
        if (event.key === '0') command = 'zoomReset'
        else if (event.key === '=' || event.key === '+') command = 'zoomIn'
        else if (event.key === '-') command = 'zoomOut'
      }
      if (command) {
        event.preventDefault()
        void window.pagemesh.window.command(command)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [goLauncher, route.kind])

  useEffect(() => window.pagemesh.notebooks.onPackageFlush(({ token, facetIds }) => {
    void flushEditors(facetIds).then(
      () => window.pagemesh.notebooks.finishPackageFlush(token, true),
      () => window.pagemesh.notebooks.finishPackageFlush(token, false)
    ).catch((error) => setWindowError(errorMessage(error)))
  }), [])

  useEffect(() => window.pagemesh.notebooks.onCopyProgress(setCopyProgress), [])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 2500)
    return () => window.clearTimeout(timer)
  }, [notice])

  const copy = async (): Promise<void> => {
    if (savingCopy.current) return
    savingCopy.current = true
    setCopyBusy(true)
    setCopyProgress(undefined)
    setCopyCancelling(false)
    setWindowError('')
    try {
      if (await unwrap(window.pagemesh.notebooks.saveCopy())) setNotice(t('已保存笔记副本'))
    } catch (cause) {
      setWindowError(errorMessage(cause))
    } finally {
      savingCopy.current = false
      setCopyBusy(false)
      setCopyOpen(false)
    }
  }

  const renameNotebook = async (): Promise<void> => {
    if (!rename?.trim() || renameBusy) return
    setRenameBusy(true)
    try {
      const name = await unwrap(window.pagemesh.notebooks.rename(rename))
      setRoute((existing) => existing.kind === 'notebook' ? {
        ...existing, data: { ...existing.data, notebook: { ...existing.data.notebook, name } }
      } : existing)
      setRename(undefined)
    } catch (cause) {
      setWindowError(errorMessage(cause))
    } finally {
      setRenameBusy(false)
    }
  }

  const toggleTheme = useCallback(() => {
    const next = theme === 'light' ? 'dark' : 'light'
    setTheme(next)
    void window.pagemesh.window.setUiPreferences({ theme: next })
  }, [theme])

  const modal = copyOpen || rename !== undefined
  return (
    <>
      {route.kind === 'notebook' ? (
        <Notebook key={route.data.notebook.id} open={route.data} detached={route.detached}
          theme={theme} onToggleTheme={toggleTheme} onExit={goLauncher}
          onRenameNotebook={route.detached ? undefined : () => setRename(route.data.notebook.name)}
          onSaveCopy={route.detached ? undefined : () => {
            setCopyProgress(undefined)
            setCopyOpen(true)
          }}
          tourOpen={tourOpen || modal} onTour={showTour} />
      ) : route.kind === 'launcher' ? (
        <Launcher theme={theme} onToggleTheme={toggleTheme} onTour={showTour} />
      ) : <header className="notebook-bar window-drag"><span className="nb-title">PageMesh</span><div className="nb-right"><WindowControls /></div></header>}
      {windowError && <div className="toast" role="alert">
        <span>{windowError}</span><button className="toast-action" onClick={() => setWindowError('')}>{t('关闭提示')}</button>
      </div>}
      {notice && <div className="toast" role="status">{notice}</div>}
      {copyOpen && <HelpDialog className="format-change" label={t('保存副本')} onClose={() => {
        if (!savingCopy.current) setCopyOpen(false)
      }}>
        <div>
          <h2>{t('保存副本')}</h2>
          <p>{copyCancelling ? t('正在取消…') : t('副本包含附件和 AI 对话记录。')}</p>
          {copyProgress !== undefined && <progress value={copyProgress} max={1} aria-label={t('保存进度')} />}
          <div className="dialog-actions">
            <button className="btn btn-ghost" disabled={copyCancelling} onClick={() => {
              if (!savingCopy.current) setCopyOpen(false)
              else {
                setCopyCancelling(true)
                void window.pagemesh.notebooks.cancelCopy()
              }
            }}>{t('取消')}</button>
            <button className="btn btn-primary" disabled={copyBusy} onClick={() => void copy()}>{t('选择保存位置…')}</button>
          </div>
        </div>
      </HelpDialog>}
      {rename !== undefined && <HelpDialog className="format-change" label={t('重命名笔记本')} onClose={() => {
        if (!renameBusy) setRename(undefined)
      }}>
          <form onSubmit={(event) => { event.preventDefault(); void renameNotebook() }}>
            <h2>{t('重命名笔记本')}</h2>
            <input aria-label={t('重命名笔记本')} value={rename} maxLength={64} autoFocus onChange={(event) => setRename(event.target.value)} />
            <div className="dialog-actions">
              <button type="button" className="btn btn-ghost" disabled={renameBusy} onClick={() => setRename(undefined)}>{t('取消')}</button>
              <button className="btn btn-primary" disabled={renameBusy || !rename.trim()}>{t('保存')}</button>
            </div>
          </form>
      </HelpDialog>}
      {tourOpen && !modal && route.kind !== 'loading' && !(route.kind === 'notebook' && route.detached)
        ? <QuickTour onClose={closeTour} /> : null}
    </>
  )
}
