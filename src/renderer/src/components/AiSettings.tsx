import { t } from '../lib/language'
import { useEffect, useRef, useState, type JSX } from 'react'
import { AI_PROVIDERS, type AiProvider, type AiProviderInput } from '@shared/ai'
import { errorMessage, unwrap } from '../lib/api'
import { IconClose, IconPlus } from './icons'

export function AiProviderSelect({
  providers,
  value,
  onChange,
  disabled
}: {
  providers: AiProvider[]
  value: string
  onChange: (id: string) => void
  disabled?: boolean
}): JSX.Element {
  return (
    <select
      className="ai-select"
      aria-label={t("AI 服务商")}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      {!providers.some((provider) => provider.id === value) ? <option value="">{t("选择服务商")}</option> : null}
      {providers.map((provider) => (
        <option key={provider.id} value={provider.id}>
          {provider.name} · {provider.model}
        </option>
      ))}
    </select>
  )
}

function newProvider(): AiProviderInput {
  const { label, baseUrl, defaultModel } = AI_PROVIDERS.openai
  return { kind: 'openai', name: t(label), baseUrl, model: defaultModel, key: '' }
}

export function AiSettings({
  providers,
  onChange,
  onClose
}: {
  providers: AiProvider[]
  onChange: (selected?: string) => Promise<void>
  onClose: () => void
}): JSX.Element {
  const [draft, setDraft] = useState<AiProviderInput | null>(providers.length ? null : newProvider())
  const [busy, setBusy] = useState(false)
  const [testId, setTestId] = useState<string>()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [removeId, setRemoveId] = useState<string>()
  const request = useRef<string | undefined>(undefined)
  const existing = providers.find((provider) => provider.id === draft?.id)

  useEffect(
    () => () => {
      if (request.current) void window.pagemesh.ai.cancel(request.current)
    },
    []
  )

  const save = async (): Promise<void> => {
    if (!draft || busy || testId) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const saved = await unwrap(window.pagemesh.ai.saveProvider(draft))
      await onChange(saved.id)
      setDraft(null)
      setMessage(t("已保存服务商"))
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  const test = async (provider: AiProvider): Promise<void> => {
    const id = crypto.randomUUID()
    request.current = id
    setTestId(id)
    setError('')
    setMessage('')
    try {
      await unwrap(window.pagemesh.ai.run({ id, providerId: provider.id, job: { kind: 'test' } }))
      setMessage(t("{0} 连接成功", provider.name))
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      request.current = undefined
      setTestId(undefined)
    }
  }

  const remove = async (provider: AiProvider): Promise<void> => {
    if (removeId !== provider.id) {
      setRemoveId(provider.id)
      return
    }
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await unwrap(window.pagemesh.ai.removeProvider(provider.id))
      await onChange()
      if (draft?.id === provider.id) setDraft(null)
      setMessage(t("已移除服务商"))
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
      setRemoveId(undefined)
    }
  }

  return (
    <div
      className="link-scrim"
      onMouseDown={() => {
        if (!busy) onClose()
      }}
    >
      <section
        className="link-dialog ai-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("AI 设置")}
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) onClose()
        }}
      >
        <header className="link-head">
          <h3>{t("AI 设置")}</h3>
          <button className="icon-btn" title={t("关闭")} onClick={onClose} disabled={busy}>
            <IconClose />
          </button>
        </header>
        <div className="ai-provider-list">
          {providers.map((provider) => (
            <div className="ai-provider-row" key={provider.id}>
              <div>
                <strong>{provider.name}</strong>
                <small>{t(AI_PROVIDERS[provider.kind].label)} · {provider.model}</small>
              </div>
              <button className="text-btn" disabled={busy || Boolean(testId)} onClick={() => void test(provider)}>
                {t("测试连接")}
              </button>
              <button
                className="text-btn"
                disabled={busy || Boolean(testId)}
                onClick={() => {
                  setDraft({
                    id: provider.id,
                    name: provider.name,
                    kind: provider.kind,
                    baseUrl: provider.baseUrl,
                    model: provider.model,
                    key: ''
                  })
                  setError('')
                  setMessage('')
                  setRemoveId(undefined)
                }}
              >
                {t("编辑")}
              </button>
              <button className="text-btn" disabled={busy || Boolean(testId)} onClick={() => void remove(provider)}>
                {removeId === provider.id ? t("确认移除") : t("移除")}
              </button>
            </div>
          ))}
        </div>
        {testId ? (
          <div className="ai-actions">
            <span role="status">{t("正在测试连接…")}</span>
            <button className="text-btn" onClick={() => void window.pagemesh.ai.cancel(testId)}>
              {t("停止测试")}
            </button>
          </div>
        ) : null}
        {draft ? (
          <form
            className="ai-provider-form"
            onSubmit={(event) => {
              event.preventDefault()
              void save()
            }}
          >
            <label className="link-field">
              <span>{t("接口类型")}</span>
              <select
                className="ai-select"
                value={draft.kind}
                onChange={(event) => {
                  const kind = event.target.value as AiProvider['kind']
                  const preset = AI_PROVIDERS[kind]
                  const usePresetName = !draft.name.trim() || (draft.name === AI_PROVIDERS[draft.kind].label || draft.name === t(AI_PROVIDERS[draft.kind].label))
                  setDraft({
                    ...draft,
                    kind,
                    name: usePresetName ? t(preset.label) : draft.name,
                    baseUrl: preset.baseUrl,
                    model: preset.defaultModel,
                    key: ''
                  })
                }}
              >
                {Object.entries(AI_PROVIDERS).map(([kind, provider]) => (
                  <option key={kind} value={kind}>
                    {t(provider.label)}
                  </option>
                ))}
              </select>
            </label>
            <label className="link-field">
              <span>{t("名称")}</span>
              <input
                autoFocus
                required
                maxLength={80}
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            </label>
            <label className="link-field">
              <span>Base URL</span>
              <input
                required
                maxLength={2048}
                spellCheck={false}
                value={draft.baseUrl}
                onChange={(event) => setDraft({ ...draft, baseUrl: event.target.value })}
              />
            </label>
            <label className="link-field">
              <span>{t("模型 ID")}</span>
              <input
                required
                maxLength={200}
                spellCheck={false}
                value={draft.model}
                onChange={(event) => setDraft({ ...draft, model: event.target.value })}
              />
            </label>
            <label className="link-field">
              <span>{t("API 密钥")}</span>
              <input
                type="password"
                autoComplete="new-password"
                maxLength={4096}
                value={draft.key ?? ''}
                placeholder={existing?.hasKey ? t("留空沿用已保存密钥") : t("本机无鉴权服务可留空")}
                onChange={(event) => setDraft({ ...draft, key: event.target.value })}
              />
            </label>
            <div className="link-foot">
              {providers.length ? (
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setDraft(null)}>
                  {t("取消编辑")}
                </button>
              ) : null}
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy || Boolean(testId)}>
                {t("保存")}
              </button>
            </div>
          </form>
        ) : (
          <button
            className="btn btn-ghost btn-sm"
            disabled={busy || Boolean(testId)}
            onClick={() => {
              setDraft(newProvider())
              setError('')
              setMessage('')
              setRemoveId(undefined)
            }}
          >
            <IconPlus /> {t("添加服务商")}
          </button>
        )}
        {error ? (
          <p className="link-error" role="alert">
            {error}
          </p>
        ) : null}
        {message ? (
          <p className="ai-status" role="status">
            {message}
          </p>
        ) : null}
      </section>
    </div>
  )
}
