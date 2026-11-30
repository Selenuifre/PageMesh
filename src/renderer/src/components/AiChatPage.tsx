import { getLanguage, systemMessage, t } from '../lib/language'
import { SurfaceNotice } from './SurfaceNotice'
import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { AI_LIMITS, type AiChat, type AiJob, type AiProviderOptions } from '@shared/ai'
import { AI_OPERATION_PERMISSIONS, AI_OPERATION_PERMISSION_OPTIONS, type AiOperationPermission, type AiOperationReceipt } from '@shared/ai-operation'
import type { PageDetail } from '@shared/types'
import { errorMessage, unwrap } from '../lib/api'
import { useReadingPosition } from '../lib/reading'
import { flushEditors } from '../lib/contentSave'
import { PaperLight } from './PaperLight'
import { IconArrowUpRight, IconBranch, IconKey, IconLayers, IconSearch, IconSparkle, IconUndo, IconClose } from './icons'
import { AiMarkdown } from './AiMarkdown'
import { AiProviderSelect } from './AiSettings'
import { ExcerptPin, useExcerptMarks } from './ExcerptMarks'
import { useAiWorkspace } from './AiWorkspace'

export function AiChatPage({ page }: { page: PageDetail }): JSX.Element {
  const { marks } = useExcerptMarks()
  const { providers, providerId, pages, operationPermission, onOperationPermission, onReferenceOverlay, onProviderOptions, onToast, onSaveChat, onOperationUpdate, onOpenOperationPage } = useAiWorkspace()
  const [chat, setChat] = useState<AiChat | null>(null)
  const [selected, setSelected] = useState<string>()
  const [question, setQuestion] = useState('')
  const [contextIds, setContextIds] = useState<string[]>([])
  const [contextOpen, setContextOpen] = useState(false)
  const [error, setError] = useState('')
  const [stopping, setStopping] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savingOptions, setSavingOptions] = useState(false)
  const [mode, setMode] = useState<'chat' | 'operation'>('chat')
  const [operationBusy, setOperationBusy] = useState(false)
  const [reference, setReference] = useState<{ id: string; pages: string[] } | null>(null)
  const [referenceBusy, setReferenceBusy] = useState(false)
  const referenceRequest = useRef<string | null>(null)
  const referenceDialog = useRef<HTMLDialogElement>(null)
  const pending = useRef<string | null>(null)
  const ownRequest = useRef<string | null>(null)
  const ownOperation = useRef<string | null>(null)
  const stoppingRef = useRef(false)
  const draftLength = useRef(0)
  const syncVersion = useRef(0)
  const alive = useRef(false)
  const scroller = useRef<HTMLDivElement>(null)
  const composeRef = useRef<HTMLTextAreaElement>(null)
  const stickToBottom = useRef(true)
  const facetId = page.facetId
  const recordReading = useReadingPosition(facetId, Boolean(chat), (position) => {
    const list = scroller.current
    if (!list || position?.kind !== 'chat') return
    stickToBottom.current = position.bottom
    const anchor = [...list.querySelectorAll<HTMLElement>('[data-message-id]')]
      .find((message) => message.dataset.messageId === position.messageId)
    if (position.bottom || !anchor) list.scrollTop = list.scrollHeight
    else list.scrollTop += anchor.getBoundingClientRect().top - list.getBoundingClientRect().top + position.offset
  })

  const refresh = useCallback(async (): Promise<AiChat | undefined> => {
    const version = ++syncVersion.current
    try {
      const snapshot = await unwrap(window.pagemesh.ai.chat(facetId))
      if (!alive.current || ownRequest.current || version !== syncVersion.current) return
      pending.current = snapshot.requestId
      draftLength.current = snapshot.draft.length
      setChat(snapshot)
      if (!snapshot.requestId) setStopping(false)
      setSelected((id) => id ?? snapshot.providerId ?? undefined)
      return snapshot
    } catch (cause) {
      if (alive.current) setError(errorMessage(cause))
      return undefined
    }
  }, [facetId])

  useEffect(() => {
    alive.current = true
    const unsubscribe = window.pagemesh.ai.onStream((event) => {
      if (event.type === 'reference' && event.id === ownRequest.current) {
        referenceRequest.current = event.id
        setReference(event)
      }
      if (event.type === 'settled' && event.facetId === facetId && !ownRequest.current) {
        void refresh()
      }
      if (event.type !== 'delta' || event.id !== pending.current) return
      if (event.offset > draftLength.current) {
        if (!ownRequest.current) void refresh()
        return
      }
      const append = event.text.slice(draftLength.current - event.offset)
      draftLength.current += append.length
      if (append) setChat((current) => (current ? { ...current, draft: current.draft + append } : current))
    })
    return () => {
      alive.current = false
      unsubscribe()
      const cancelled = ownOperation.current ?? referenceRequest.current
      if (cancelled) void window.pagemesh.ai.cancel(cancelled)
    }
  }, [facetId, refresh])

  useEffect(() => { void refresh() }, [refresh, pages, operationPermission])

  useEffect(() => {
    if (!reference) return
    referenceDialog.current?.showModal()
    onReferenceOverlay(true)
    return () => onReferenceOverlay(false)
  }, [reference, onReferenceOverlay])

  useEffect(() => {
    const list = scroller.current
    if (list && stickToBottom.current) list.scrollTop = list.scrollHeight
  }, [chat])

  const provider = providers.find(({ id }) => id === selected) ?? providers.find(({ id }) => id === providerId)
  const chosen = provider?.id ?? ''
  const contextPages = pages.filter((item) => !item.isOverview && item.id !== page.id)
  const validContextIds = contextIds.filter((id) => contextPages.some((item) => item.id === id))
  const running = Boolean(chat?.requestId)
  const optionsDisabled = !provider || running || savingOptions
  const lastMessage = chat?.messages.at(-1)
  const operating = mode === 'operation'

  const send = async (regenerate: boolean): Promise<void> => {
    if (!chat || pending.current || operationBusy || savingOptions || !chosen || (!regenerate && !question.trim())) return
    const id = crypto.randomUUID()
    const message = question.trim()
    const job: AiJob = regenerate
      ? { kind: 'regenerate', facetId }
      : { kind: mode, facetId, message, contextPageIds: validContextIds }
    pending.current = id
    ownRequest.current = id
    ownOperation.current = job.kind === 'operation' ? id : null
    draftLength.current = 0
    stickToBottom.current = true
    setError('')
    setChat({
      ...chat,
      requestId: id,
      draft: '',
      messages: regenerate
        ? chat.messages
        : [
            ...chat.messages,
            {
              id,
              role: 'user',
              content: message,
              operationRequest: operating,
              contextNames: [page.name, ...contextPages.filter((item) => validContextIds.includes(item.id)).map((item) => item.name)]
            }
          ]
    })
    if (!regenerate) {
      setQuestion('')
      setContextOpen(false)
    }
    try {
      await flushEditors()
      if (!alive.current) return
      if (stoppingRef.current) throw new Error(t("已停止生成"))
      const result = await unwrap(window.pagemesh.ai.run({ id, providerId: chosen, job }))
      if (alive.current && result.kind === 'chat') setChat(result.chat)
      if (alive.current && result.kind === 'operation') {
        setChat(result.chat)
        await onOperationUpdate(result.result).catch((cause) => onToast(errorMessage(cause)))
      }
    } catch (cause) {
      if (alive.current) {
        setError(errorMessage(cause))
        ownRequest.current = null
        const snapshot = await refresh()
        if (!regenerate && (job.kind === 'operation' || !snapshot || snapshot.messages.length <= chat.messages.length)) {
          setQuestion((current) => current || message)
        }
      }
    } finally {
      ownRequest.current = null
      ownOperation.current = null
      referenceRequest.current = null
      pending.current = null
      stoppingRef.current = false
      if (alive.current) {
        setChat((current) => (current ? { ...current, requestId: null, draft: '' } : current))
        setStopping(false)
        setReference(null)
      }
    }
  }

  const respondToReference = async (allow: boolean): Promise<void> => {
    if (!reference || referenceBusy) return
    setReferenceBusy(true)
    try {
      await unwrap(window.pagemesh.ai.respondToReference(reference.id, allow))
      if (alive.current) setReference(null)
    } catch (cause) {
      if (alive.current) setError(errorMessage(cause))
    } finally {
      if (alive.current) setReferenceBusy(false)
    }
  }

  const changePermission = async (permission: AiOperationPermission): Promise<void> => {
    setSavingOptions(true)
    setError('')
    try {
      onOperationPermission(await unwrap(window.pagemesh.ai.setOperationPermission(permission)))
    } catch (cause) {
      if (alive.current) setError(errorMessage(cause))
    } finally {
      if (alive.current) setSavingOptions(false)
    }
  }

  const changeProviderOptions = async (options: AiProviderOptions): Promise<void> => {
    if (optionsDisabled || !provider || pending.current) return
    setSavingOptions(true)
    setError('')
    try {
      await onProviderOptions({ id: provider.id, ...options })
    } catch (cause) {
      if (alive.current) setError(errorMessage(cause))
    } finally {
      if (alive.current) setSavingOptions(false)
    }
  }

  const stop = (): void => {
    if (!pending.current) return
    stoppingRef.current = true
    setStopping(true)
    void unwrap(window.pagemesh.ai.cancel(pending.current)).catch((cause) => {
      setError(errorMessage(cause))
      setStopping(false)
    })
  }

  const act = async (operation: AiOperationReceipt, action: 'apply' | 'discard' | 'undo'): Promise<void> => {
    if (operationBusy || pending.current) return
    setOperationBusy(true)
    setError('')
    try {
      if (action !== 'discard') await flushEditors()
      if (!alive.current) return
      if (action === 'apply') {
        const result = await unwrap(window.pagemesh.ai.applyOperation(operation.id))
        await refresh()
        await onOperationUpdate(result)
      } else if (action === 'undo') {
        await unwrap(window.pagemesh.ai.undoOperation(operation.id))
        await onOperationUpdate()
      } else await unwrap(window.pagemesh.ai.discardOperation(operation.id))
    } catch (cause) {
      if (alive.current) setError(errorMessage(cause))
    } finally {
      await refresh()
      if (alive.current) setOperationBusy(false)
    }
  }

  const save = async (messageId: string): Promise<void> => {
    setSaving(true)
    try {
      await onSaveChat({ facetId, messageId })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="ai-chat">
      <div className="ai-chat-bar">
        {providers.length ? (
          <AiProviderSelect providers={providers} value={chosen} onChange={setSelected} disabled={running || savingOptions} />
        ) : (
          <span>{t("请在「设置 → 配置 API」添加服务商。")}</span>
        )}
      </div>
      <div
        className="ai-messages"
        ref={scroller}
        aria-label={t("对话记录")}
        onScroll={() => {
          const list = scroller.current
          if (!list) return
          stickToBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < 48
          const top = list.getBoundingClientRect().top
          const anchor = [...list.querySelectorAll<HTMLElement>('[data-message-id]')]
            .find((message) => message.getBoundingClientRect().bottom > top)
          recordReading({ kind: 'chat', bottom: stickToBottom.current, messageId: anchor?.dataset.messageId ?? '',
            offset: anchor ? top - anchor.getBoundingClientRect().top : 0 })
        }}
      >
        {chat?.messages.map((message, messageIndex) => (
          <article key={message.id} data-message-id={message.id} className={`ai-message is-${message.role}`}>
            <header>
              <span>{message.role === 'user' ? (message.operationRequest ? t("你 · 操作 PageMesh") : t("你")) : message.model || 'AI'}</span>
              {marks.filter(({ selector }) => selector.type === 'text' && selector.messageId === message.id)
                .map((mark) => <ExcerptPin key={mark.id} mark={mark} />)}
              <button className="text-btn" disabled={running || saving} onClick={() => void save(message.id)}>
                {t("保存为注释页")}
              </button>
            </header>
            {message.role === 'assistant' ? (
              <AiMarkdown content={message.operation ? systemMessage(message.content) : message.content} onError={onToast} />
            ) : (
              <div className="ai-question">{message.content}</div>
            )}
            {message.operation ? <section className="ai-operation-result"
              aria-label={message.operation.status === 'pending' ? t("AI 操作方案") : t("AI 操作结果")}>
              {message.operation.status === 'discarded' ? <small>{t("方案已取消或失效")}</small> : null}
              {message.operation.status !== 'undone' && message.operation.status !== 'discarded' ?
                message.operation.items.map((item, index) => <div key={index} className="ai-operation-item">
                  <span>{systemMessage(item.label)}</span>
                  {item.detail ? <div className="ai-operation-detail">{item.detail === '暂无摘要' ? t('暂无摘要') : item.detail}</div> : null}
                  {item.links?.length ? <div className="ai-operation-links">
                    {item.links.map((link) => <button type="button" className="text-btn" key={`${link.pageId}:${link.facetId ?? ''}`}
                      disabled={Boolean(item.ambiguousName) && (running || operationBusy)} onClick={() => {
                        if (item.ambiguousName) {
                          const original = chat.messages[messageIndex - 1]?.content ?? ''
                          const name = pages.find(({ id }) => id === link.pageId)?.name ?? link.name
                          const clarification = t("\n「{0}」指的是「{1}」。", item.ambiguousName, name)
                          setMode('operation')
                          setQuestion(original.slice(0, AI_LIMITS.message - clarification.length) + clarification)
                          setError('')
                          composeRef.current?.focus()
                        } else void onOpenOperationPage(link).catch((cause) => onToast(errorMessage(cause)))
                      }}>{item.ambiguousName ? t("选择「{0}」", link.name) : link.name}</button>)}
                  </div> : null}
                  {item.preview ? <details className="ai-operation-preview" open>
                    <summary>{t("内容草稿")}</summary>
                    {item.preview.format === 'markdown' ? <AiMarkdown content={item.preview.text} onError={onToast} /> : <pre>{item.preview.text}</pre>}
                  </details> : null}
                </div>) : null}
              {message.operation.status === 'pending' ? <div className="ai-actions">
                <button type="button" className="btn btn-ghost btn-sm" disabled={running || operationBusy}
                  onClick={() => void act(message.operation!, 'discard')}>{t("取消方案")}</button>
                <button type="button" className="btn btn-primary btn-sm" disabled={running || operationBusy}
                  onClick={() => void act(message.operation!, 'apply')}>{t("确认执行")}</button>
              </div> : null}
              {message.operation.canUndo ? <button type="button" className="text-btn" disabled={running || operationBusy}
                onClick={() => void act(message.operation!, 'undo')}>{t("撤回操作")}</button> : null}
            </section> : null}
            {message.contextNames?.length ? <small>{t("参考页面 ·")} {message.contextNames.join(getLanguage() === 'en' ? ', ' : '、')}</small> : null}
          </article>
        ))}
        {running ? (
          <article className="ai-message is-assistant" aria-busy="true">
            <header>
              <span>{t("正在生成")}</span>
            </header>
            {chat?.draft ? <AiMarkdown content={chat.draft} onError={onToast} /> : null}
          </article>
        ) : null}
        {!chat?.messages.length && !running && chat ? (
          <div className="ai-empty">
            <span className="ai-empty-figure" aria-hidden="true"><i /><i /><i /></span>
            <p>{operating ? t("描述你想完成的操作。") : t("输入问题，或选择参考页面。")}</p>
          </div>
        ) : null}
      </div>
      <form
        className="ai-compose"
        onSubmit={(event) => {
          event.preventDefault()
          void send(false)
        }}
      >
        {error ? (
          <p role="status" className="link-error">
            {error}
          </p>
        ) : null}
        {contextOpen ? (
          <fieldset className="ai-context">
            <legend>{t("选择参考页面")}</legend>
            <small>{t("默认参考当前页面及其中的全部内容页。")}</small>
            {contextPages.length ? (
              contextPages.map((item) => (
                <label key={item.id}>
                  <input
                    type="checkbox"
                    checked={validContextIds.includes(item.id)}
                    disabled={
                      running ||
                      (!validContextIds.includes(item.id) && validContextIds.length >= AI_LIMITS.contextPages)
                    }
                    onChange={(event) =>
                      setContextIds(
                        event.target.checked
                          ? [...validContextIds, item.id]
                          : validContextIds.filter((id) => id !== item.id)
                      )
                    }
                  />
                  <span>{item.name}</span>
                </label>
              ))
            ) : (
              <SurfaceNotice kind="links" title={t("当前笔记本没有其他页面")} />
            )}
          </fieldset>
        ) : null}
        <textarea
          ref={composeRef}
          aria-label={operating ? t("操作指令") : t("问题")}
          placeholder={operating ? t("描述你想在当前笔记本中完成的操作") : t("输入问题")}
          rows={3}
          maxLength={AI_LIMITS.message}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              void send(false)
            }
          }}
        />
        <div className="ai-actions ai-control-deck">
          <PaperLight />
          <label className="ai-deck-selector">
          <IconBranch />
          <select className="ai-select ai-compose-select" aria-label={t("对话模式")} value={mode} disabled={running || operationBusy || savingOptions}
            onChange={(event) => setMode(event.target.value === 'operation' ? 'operation' : 'chat')}>
            <option value="chat">{t("对话")}</option>
            <option value="operation">{t("操作 PageMesh")}</option>
          </select>
          </label>
          {operating ? <label className="ai-deck-selector"><IconKey /><select className="ai-select ai-compose-select" aria-label={t("AI 操作权限")} value={operationPermission}
            title={t(AI_OPERATION_PERMISSION_OPTIONS[operationPermission].description)} disabled={running || operationBusy || savingOptions}
            onChange={(event) => void changePermission(event.target.value as AiOperationPermission)}>
            {AI_OPERATION_PERMISSIONS.map((permission) => <option key={permission} value={permission}>
              {t(AI_OPERATION_PERMISSION_OPTIONS[permission].label)}
            </option>)}
          </select></label> : (
            <>
              <button type="button" className="ai-deck-control ai-search-toggle" aria-pressed={provider?.webSearch === true}
                disabled={optionsDisabled} onClick={() => void changeProviderOptions({ webSearch: !provider?.webSearch })}>
                <IconSearch />{t("联网搜索")}
              </button>
              <label className="ai-deck-selector"><IconSparkle /><select className="ai-select ai-compose-select" aria-label={t("推理强度")} disabled={optionsDisabled}
                value={provider?.deepThinking ? 'high' : 'default'}
                onChange={(event) => void changeProviderOptions({ deepThinking: event.target.value === 'high' })}>
                <option value="default">{t("推理强度 · 默认")}</option>
                <option value="high">{t("推理强度 · 高")}</option>
              </select></label>
            </>
          )}
          <button
            type="button"
            className="ai-deck-control"
            onClick={() => setContextOpen(!contextOpen)}
            aria-expanded={contextOpen}
            disabled={running}
          >
            <IconLayers />{t("参考页面")}{validContextIds.length ? ` (${validContextIds.length})` : ''}
          </button>
          {lastMessage && !operating && !lastMessage.operation && !lastMessage.operationRequest && !running ? (
            <button type="button" className="ai-deck-control ai-deck-utility" disabled={!chosen || savingOptions} onClick={() => void send(true)}>
              <IconUndo />{lastMessage.role === 'assistant' ? t("重新生成") : t("重试回复")}
            </button>
          ) : null}
          {running ? (
            <button type="button" className="ai-deck-control ai-deck-primary is-stop" disabled={stopping} onClick={stop}>
              <IconClose />{t("停止生成")}
            </button>
          ) : (
            <button type="submit" className="ai-deck-control ai-deck-primary" disabled={!chat || !chosen || !question.trim() || operationBusy || savingOptions}>
              <IconArrowUpRight />{t("发送")}
            </button>
          )}
        </div>
      </form>
      {reference ? <dialog ref={referenceDialog} className="format-change ai-reference-dialog" aria-labelledby={`reference-${reference.id}`}
        onCancel={(event) => { event.preventDefault(); void respondToReference(false) }}>
        <header><strong id={`reference-${reference.id}`}>{t("允许 AI 参考页面？")}</strong></header>
        <p>{t("AI 需要读取以下页面的内容。本次授权只用于当前请求。")}</p>
        <ul>{reference.pages.map((name) => <li key={name}>{name}</li>)}</ul>
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost btn-sm" autoFocus disabled={referenceBusy}
            onClick={() => void respondToReference(false)}>{t("取消本轮")}</button>
          <button type="button" className="btn btn-primary btn-sm" disabled={referenceBusy}
            onClick={() => void respondToReference(true)}>{t("仅本轮允许")}</button>
        </div>
      </dialog> : null}
    </div>
  )
}
