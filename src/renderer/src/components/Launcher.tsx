import { getLanguage, t } from '../lib/language'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import type { NotebookSummary } from '@shared/types'
import { errorMessage, unwrap } from '../lib/api'
import { IconArrowUpRight, IconKey, IconMoon, IconOpenBook, IconPlus, IconSun, IconTrash } from './icons'
import { VaultDialog } from './VaultDialog'
import { WindowControls } from './WindowControls'
import { LanguageDialog } from './LanguageDialog'
import { PaperLight } from './PaperLight'
import brandMark from '../../../../build/icon.png'
import '../styles/launcher.css'

export interface LauncherProps {
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  onTour: () => void
}

function coverMotif(id: string): number {
  let motif = 0
  for (const letter of id) motif = (motif * 3 + letter.charCodeAt(0)) % 4
  return motif
}

export function Launcher({ theme, onToggleTheme, onTour }: LauncherProps): JSX.Element {
  const [notebooks, setNotebooks] = useState<NotebookSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const creatingSample = useRef(false)
  const [samplePending, setSamplePending] = useState(false)
  const [draft, setDraft] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [vaultOpen, setVaultOpen] = useState(false)
  const [languageOpen, setLanguageOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setNotebooks(await unwrap(window.pagemesh.notebooks.list()))
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    return window.pagemesh.notebooks.onRecentChanged(() => void load())
  }, [load])

  useEffect(() => {
    if (!dialogOpen) return
    inputRef.current?.focus()
  }, [dialogOpen])

  useEffect(() => {
    const handleKey = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setVaultOpen(true)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 3200)
    return () => window.clearTimeout(timer)
  }, [notice])

  const openNotebook = useCallback(
    async (id: string) => {
      try {
        await unwrap(window.pagemesh.notebooks.openRecent(id))
      } catch (cause) {
        setError(errorMessage(cause))
      }
    },
    []
  )

  const createNotebook = useCallback(
    async (name: string) => {
      const trimmed = name.trim()
      if (!trimmed || creating) return
      setCreating(true)
      setError(null)
      try {
        if (await unwrap(window.pagemesh.notebooks.create({ name: trimmed }))) setDialogOpen(false)
      } catch (cause) {
        setError(errorMessage(cause))
      } finally {
        setCreating(false)
      }
    },
    [creating]
  )

  const removeNotebook = useCallback(async (notebook: NotebookSummary) => {
    try {
      await unwrap(window.pagemesh.notebooks.forget(notebook.id))
      setNotebooks((prev) => prev.filter((item) => item.id !== notebook.id))
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }, [])

  const openFile = async (): Promise<void> => {
    setError(null)
    try {
      await unwrap(window.pagemesh.notebooks.openFile())
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }

  const showCreate = (): void => {
    setError(null)
    setDraft('')
    setDialogOpen(true)
  }

  const openSample = async (): Promise<void> => {
    if (creatingSample.current) return
    creatingSample.current = true
    setSamplePending(true)
    setError(null)
    try {
      await unwrap(window.pagemesh.notebooks.createSample(getLanguage()))
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      creatingSample.current = false
      setSamplePending(false)
    }
  }

  return (
    <div className="launcher">
      <header className={`launcher-head${dialogOpen || vaultOpen ? '' : ' window-drag'}`}>
        <div className="library-location">
          <img width="28" height="28" src={brandMark} alt="PageMesh" />
          <span>PageMesh</span>
        </div>
        <div className="launcher-head-actions">
          <button className="launcher-menu-btn" onClick={onTour}>{t('引导')}</button>
          <button className="launcher-menu-btn" onClick={() => setLanguageOpen(true)}>{t('语言')}</button>
          <button className="icon-btn" onClick={() => setVaultOpen(true)} title={t("密码管理器")}>
            <IconKey />
          </button>
          <button className="icon-btn" onClick={onToggleTheme} title={theme === 'dark' ? t("切换到浅色主题") : t("切换到深色主题")} aria-label={theme === 'dark' ? t("切换到浅色主题") : t("切换到深色主题")}>
            {theme === 'dark' ? <IconSun /> : <IconMoon />}
          </button>
          <WindowControls />
        </div>
      </header>

      <main className="launcher-grid">
        <section className="masthead" aria-labelledby="library-wordmark">
          <div className="library-plate" aria-hidden="true">
            <div className="library-plate-print" />
            <i className="library-registration" />
          </div>
          <div className="library-imprint">
            <h1 id="library-wordmark" aria-label="PageMesh">Page<span>Mesh</span></h1>
            <div className="library-actions">
              {[
                { id: 'create', label: t('新建笔记本'), Icon: IconPlus, action: showCreate },
                { id: 'open', label: t('打开笔记本'), Icon: IconOpenBook, action: () => void openFile() }
              ].map(({ id, label, Icon, action }) => (
                <button key={id} type="button" className="library-action" data-intent={id} onClick={action}>
                  <span className="library-action-print" aria-hidden="true"><PaperLight /><Icon /></span>
                  <span className="library-action-label">{label}</span>
                  <IconArrowUpRight aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="index" aria-label={t("笔记本列表")}>
          <header className="index-head">
            <h2>{t('最近打开')}</h2>
            {!loading && <span className="index-head-count" aria-label={t("共 {0} 本", notebooks.length)}>{String(notebooks.length).padStart(2, '0')}</span>}
          </header>

          {loading ? (
            <div className="index-list" role="status" aria-label={t("正在读取笔记本")}>
              {[0, 1, 2, 3].map((index) => (
                <div className="index-skeleton" key={index} />
              ))}
            </div>
          ) : notebooks.length === 0 ? (
            <div className="index-empty">
              <span className="library-empty-sheets" aria-hidden="true" />
              <p>{t("暂无笔记本")}</p>
              <button onClick={showCreate}>{t("创建第一本笔记本")} <IconArrowUpRight /></button>
            </div>
          ) : (
            <ul className="index-list">
              {notebooks.map((notebook) => (
                <li className="index-item" key={notebook.id}>
                  <button className="index-row" aria-label={t("打开「{0}」", notebook.name)} title={notebook.name} onClick={() => void openNotebook(notebook.id)}>
                    <span className="library-book-cover" data-motif={coverMotif(notebook.id)} aria-hidden="true" />
                    <span className="index-name">{notebook.name}</span>
                    <span className="index-arrow" aria-hidden="true">
                      <IconArrowUpRight />
                    </span>
                  </button>
                  <button
                    className="index-remove"
                    title={t('从最近打开中移除')}
                    aria-label={t('从最近打开中移除「{0}」', notebook.name)}
                    onClick={() => void removeNotebook(notebook)}
                  >
                    <IconTrash />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <button className="launcher-menu-btn index-sample" disabled={samplePending} onClick={() => void openSample()}>
            {t('创建示例笔记本')} <IconArrowUpRight />
          </button>
        </section>
      </main>

      {error && !dialogOpen ? <div className="launcher-error" role="alert">{error}</div> : null}
      {notice ? <div className="launcher-notice" role="status">{notice}</div> : null}
      {languageOpen ? <LanguageDialog onClose={() => setLanguageOpen(false)} /> : null}

      {vaultOpen ? (
        <VaultDialog onClose={() => setVaultOpen(false)} onToast={(message) => setNotice(message)} />
      ) : null}

      {dialogOpen ? (
        <div
          className="scrim"
          role="dialog"
          aria-modal="true"
          aria-label={t("新建笔记本")}
          onMouseDown={() => setDialogOpen(false)}
          onKeyDown={(event) => { if (event.key === 'Escape') setDialogOpen(false) }}
        >
          <form
            className="dialog-card"
            onMouseDown={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault()
              void createNotebook(draft)
            }}
          >
            <h2>{t("新建笔记本")}</h2>
            <input
              ref={inputRef}
              value={draft}
              maxLength={64}
              placeholder={t("笔记本名称")}
              aria-label={t("笔记本名称")}
              onChange={(event) => setDraft(event.target.value)}
            />
            {error && <p className="library-form-error" role="alert">{error}</p>}
            <div className="dialog-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setDialogOpen(false)}>
                {t("取消")}
              </button>
              <button type="submit" className="btn btn-primary" disabled={!draft.trim() || creating}>
                {t("创建")}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  )
}
