import { t } from '../lib/language'
import { SurfaceNotice } from './SurfaceNotice'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { JSX } from 'react'
import type { CredentialSummary, VaultStatus } from '@shared/types'
import { originHost, originSite } from '@shared/vault'
import { errorMessage, formatTime, unwrap } from '../lib/api'
import { IconClose, IconKey, IconPlus, IconSearch, IconTrash } from './icons'

export interface VaultTarget {
  facetId: string
  origin: string
  title: string
}

interface Draft {
  id?: string
  origin: string
  site: string
  username: string
  password: string
  note: string
}

export interface VaultDialogProps {
  target?: VaultTarget
  onClose: () => void
  onToast: (message: string) => void
}

function draftFor(credential: CredentialSummary): Draft {
  return {
    id: credential.id,
    origin: credential.origin,
    site: credential.site,
    username: credential.username,
    password: '',
    note: credential.note
  }
}

export function VaultDialog({ target, onClose, onToast }: VaultDialogProps): JSX.Element {
  const [status, setStatus] = useState<VaultStatus | null>(null)
  const [credentials, setCredentials] = useState<CredentialSummary[]>([])
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [nextStatus, nextCredentials] = await Promise.all([
        unwrap(window.pagemesh.vault.status()),
        unwrap(window.pagemesh.vault.list())
      ])
      setStatus(nextStatus)
      setCredentials(nextCredentials)
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const matching = useMemo(
    () => (target ? credentials.filter((item) => item.origin === target.origin) : []),
    [credentials, target]
  )

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return credentials
    return credentials.filter((item) =>
      [item.site, item.origin, item.username, item.note].some((value) => value.toLowerCase().includes(needle))
    )
  }, [credentials, query])

  const startAdd = (): void => {
    const origin = target?.origin ?? ''
    setDraft({
      origin: origin || 'https://',
      site: origin ? originSite(origin) : '',
      username: '',
      password: '',
      note: ''
    })
    setError(null)
  }

  const save = async (): Promise<void> => {
    if (!draft || busy) return
    setBusy(true)
    setError(null)
    try {
      const saved = await unwrap(
        window.pagemesh.vault.save({
          ...(draft.id ? { id: draft.id } : {}),
          origin: draft.origin,
          site: draft.site,
          username: draft.username,
          ...(draft.password ? { password: draft.password } : {}),
          note: draft.note
        })
      )
      setCredentials((previous) => {
        const index = previous.findIndex((item) => item.id === saved.id)
        if (index < 0) return [saved, ...previous]
        return previous.map((item) => (item.id === saved.id ? saved : item))
      })
      setDraft(null)
      onToast(draft.id ? t("已更新密码") : t("已保存密码"))
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: string): Promise<void> => {
    if (deleting !== id) {
      setDeleting(id)
      return
    }
    setBusy(true)
    try {
      await unwrap(window.pagemesh.vault.remove(id))
      setCredentials((previous) => previous.filter((item) => item.id !== id))
      setDeleting(null)
      onToast(t("已删除密码"))
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  const copy = async (credential: CredentialSummary, field: 'username' | 'password'): Promise<void> => {
    setError(null)
    try {
      await unwrap(window.pagemesh.vault.copy({ id: credential.id, field }))
      onToast(field === 'password' ? t("已复制密码，30 秒后清除") : t("已复制用户名"))
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }

  const fill = async (credential: CredentialSummary): Promise<void> => {
    if (!target) return
    setBusy(true)
    setError(null)
    try {
      const result = await unwrap(
        window.pagemesh.vault.fill({ facetId: target.facetId, credentialId: credential.id })
      )
      onToast(result.password ? t("已填充登录信息") : t("已填用户名，请继续下一步"))
      onClose()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  const canSave = Boolean(
    draft &&
      draft.origin.trim() &&
      draft.username.trim() &&
      (draft.id || draft.password) &&
      status?.available !== false
  )

  return (
    <div className="scrim vault-scrim" role="dialog" aria-modal="true" aria-label={t("密码管理器")} onMouseDown={onClose}>
      <div className="vault-card" onMouseDown={(event) => event.stopPropagation()}>
        <header className="vault-head">
          <div className="vault-title">
            <IconKey />
            <h2>{t("密码管理器")}</h2>
            <span className="vault-count mono">{credentials.length}</span>
          </div>
          <button className="icon-btn" onClick={onClose} title={t("关闭")}>
            <IconClose />
          </button>
        </header>

        {status && !status.available ? (
          <div className="vault-banner">
            {t("系统凭据加密不可用，密码不会写入磁盘。请确认 Windows 用户配置正常后重启。")}
          </div>
        ) : null}

        {target ? (
          <section className="vault-target" aria-label={t("填充到当前网页")}>
            <div className="vault-target-label">
              <span className="mono">{originHost(target.origin)}</span>
              <span className="vault-target-title">{target.title}</span>
            </div>
            {matching.length === 0 ? (
              <p className="vault-hint">{t("此站点还没有保存的密码。")}</p>
            ) : (
              <ul className="vault-match-list">
                {matching.map((credential) => (
                  <li key={credential.id} className="vault-match-row">
                    <span className="vault-user">{credential.username}</span>
                    <span className="vault-time mono">{formatTime(credential.lastUsedAt)}</span>
                    <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void fill(credential)}>
                      {t("填充")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        <div className="vault-toolbar">
          <label className="vault-search">
            <IconSearch />
            <input
              value={query}
              placeholder={t("搜索站点、用户名或备注")}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <button className="btn btn-ghost btn-sm" disabled={status?.available === false} onClick={startAdd}>
            <IconPlus />
            {t("新增")}
          </button>
        </div>

        {error ? <div className="vault-error">{error}</div> : null}

        {draft ? (
          <form
            className="vault-form"
            onSubmit={(event) => {
              event.preventDefault()
              void save()
            }}
          >
            <div className="vault-form-grid">
              <label>
                {t("网站")}
                <input
                  value={draft.origin}
                  maxLength={2048}
                  autoFocus
                  placeholder="https://example.com"
                  onChange={(event) => setDraft({ ...draft, origin: event.target.value })}
                />
              </label>
              <label>
                {t("名称")}
                <input
                  value={draft.site}
                  maxLength={120}
                  placeholder={t("可选")}
                  onChange={(event) => setDraft({ ...draft, site: event.target.value })}
                />
              </label>
              <label>
                {t("用户名")}
                <input
                  value={draft.username}
                  maxLength={320}
                  autoComplete="off"
                  onChange={(event) => setDraft({ ...draft, username: event.target.value })}
                />
              </label>
              <label>
                {t("密码")}
                <input
                  value={draft.password}
                  type="password"
                  maxLength={4096}
                  autoComplete="new-password"
                  placeholder={draft.id ? t("留空保持不变") : ''}
                  onChange={(event) => setDraft({ ...draft, password: event.target.value })}
                />
              </label>
            </div>
            <label className="vault-note">
              {t("备注")}
              <textarea
                value={draft.note}
                maxLength={2000}
                rows={2}
                onChange={(event) => setDraft({ ...draft, note: event.target.value })}
              />
            </label>
            <div className="vault-form-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraft(null)}>
                {t("取消")}
              </button>
              <button type="submit" className="btn btn-primary btn-sm" disabled={!canSave || busy}>
                {t("保存")}
              </button>
            </div>
          </form>
        ) : null}

        <ul className="vault-list">
          {filtered.length === 0 ? (
            <li className="vault-empty">
              <SurfaceNotice kind={query ? 'search' : 'vault'} title={query ? t("没有匹配的密码") : t("还没有保存的密码")} />
            </li>
          ) : (
            filtered.map((credential) => (
              <li key={credential.id} className="vault-row">
                <div className="vault-row-main">
                  <span className="vault-site">{credential.site}</span>
                  <span className="vault-origin mono">{credential.origin}</span>
                  <span className="vault-user">{credential.username}</span>
                  {credential.note ? <span className="vault-note-text">{credential.note}</span> : null}
                </div>
                <div className="vault-row-actions">
                  <button className="vault-action" onClick={() => void copy(credential, 'username')}>
                    {t("用户名")}
                  </button>
                  <button className="vault-action" onClick={() => void copy(credential, 'password')}>
                    {t("密码")}
                  </button>
                  <button className="vault-action" onClick={() => setDraft(draftFor(credential))}>
                    {t("编辑")}
                  </button>
                  <button
                    className={`vault-action${deleting === credential.id ? ' is-danger' : ''}`}
                    onClick={() => void remove(credential.id)}
                  >
                    <IconTrash />
                    {deleting === credential.id ? t("确认删除") : t("删除")}
                  </button>
                </div>
              </li>
            ))
          )}
        </ul>

        <footer className="vault-foot">
          <span>{t("密码由系统凭据加密，只在本机解密。")}</span>
        </footer>
      </div>
    </div>
  )
}
