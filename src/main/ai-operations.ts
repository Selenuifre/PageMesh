import { AI_LIMITS } from '../shared/ai'
import {
  AI_OPERATION_PERMISSIONS, type AiOperationItem, type AiOperationPermission, type AiOperationReceipt, type AiOperationResult
} from '../shared/ai-operation'
import type { Db } from './db'
import { AppError, type Store } from './store'
import {
  contentWrites, draftPrompt, fillOperationDrafts, hasDraft, openLabel, OperationQuestion, operationPrompt,
  operationTargets, resolveOperation, writeLabel, writeTargets, type OperationPlan
} from './ai-operation-plan'
import { parseWebUrl } from '../shared/web'
import { normalizeName } from '../shared/naming'
import type { PageSummary } from '../shared/types'
import { referenceContext } from './ai-context'

type RequireOwner = (pageId: string) => void

interface OperationRequest {
  id: string
  owner: number
  facetId: string
  notebookId: string
  threadId: string
  model: string
  message: string
  contextPageIds: string[]
  signal: AbortSignal
  generate: (prompt: string) => Promise<string>
  requireOwner: RequireOwner
  approveReferences?: (pages: PageSummary[]) => Promise<void>
  recordReferences?: (names: string[]) => string
}

interface StagedOperation {
  owner: number
  facetId: string
  notebookId: string
  model: string
  revision: number
  plan: OperationPlan
  receipt: AiOperationReceipt
}

export class AiOperations {
  private revision = 0
  private readonly pending = new Map<string, StagedOperation>()

  constructor(private readonly db: Db, private readonly store: Store, private readonly localDb = db) {}

  permission(): AiOperationPermission {
    const row = this.localDb.prepare("SELECT value FROM settings WHERE key = 'ai.operationPermission'").get()
    const value = row?.value as AiOperationPermission
    return AI_OPERATION_PERMISSIONS.includes(value) ? value : 'confirm'
  }

  setPermission(permission: AiOperationPermission): AiOperationPermission {
    if (permission === this.permission()) return permission
    this.localDb.prepare(`INSERT INTO settings (key, value) VALUES ('ai.operationPermission', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(permission)
    this.revision += 1
    this.pending.clear()
    return permission
  }

  cancelOwner(owner: number): void {
    for (const [id, entry] of this.pending) if (entry.owner === owner) this.pending.delete(id)
  }

  receiptFor(receipt: AiOperationReceipt, owner: number): AiOperationReceipt {
    if (receipt.status === 'pending') {
      const entry = this.pending.get(receipt.id)
      if (entry?.owner === owner) {
        try {
          this.store.checkAiOperationTargets(entry.notebookId, entry.plan)
          return entry.receipt
        } catch (error) {
          if (!(error instanceof AppError) || (error.code !== 'AI_OPERATION_STALE' && error.code !== 'NOTEBOOK_NOT_FOUND')) throw error
          this.pending.delete(receipt.id)
        }
      }
      return { ...receipt, status: 'discarded' }
    }
    return receipt.canUndo ? { ...receipt, canUndo: this.store.canUndoAiOperation(receipt.id) } : receipt
  }

  async run(input: OperationRequest): Promise<AiOperationResult> {
    const { id, facetId, notebookId, message, signal, requireOwner } = input
    const permission = this.permission()
    const revision = this.revision
    const pages = this.store.listPages(notebookId).filter((page) => !page.isOverview)
    const sourcePageId = this.store.getFacet(facetId).pageId
    const source = pages.find((page) => page.id === sourcePageId)
    if (!source) throw new AppError('AI_OPERATION_STALE', '当前对话页已变动')
    const references = [...new Set([sourcePageId, ...input.contextPageIds])].map((pageId) => {
      const page = pages.find(({ id }) => id === pageId)
      if (!page) throw new AppError('AI_CONTEXT', '参考页面必须属于当前笔记本')
      return page
    })
    for (const [key, entry] of this.pending) {
      if (entry.facetId === facetId) this.pending.delete(key)
    }
    const storeResult = (result: AiOperationResult, content: string): void => {
      const receipt = { ...result.receipt, items: result.receipt.items.map(({ preview: _preview, ...item }) => item) }
      this.db.prepare(`INSERT INTO ai_messages (id, thread_id, role, content, created_at, meta)
        VALUES (?, ?, 'assistant', ?, ?, ?)`).run(id, input.threadId, content, Date.now(), this.metadata(input.model, receipt))
    }
    let messageId: string | undefined
    const recordReferences = (): void => {
      messageId = input.recordReferences?.(references.map(({ name }) => name))
    }
    const check = (): void => {
      signal.throwIfAborted()
      this.requireRevision(revision)
      if (this.store.getFacet(facetId).pageId !== sourcePageId) throw new AppError('AI_OPERATION_STALE', '当前对话页已变动')
      requireOwner(sourcePageId)
    }
    let plan: OperationPlan
    try {
      const output = await input.generate(operationPrompt(message, source.name, references.map(({ name }) => name), permission === 'read'))
      check()
      plan = resolveOperation(output, pages, permission === 'read')
      this.requireWriteOwners(plan, requireOwner)
      for (const write of plan.writes) {
        if (write.kind === 'summarize' && write.content && !message.includes(write.content)) {
          write.needsDraft = true
          write.content = ''
          write.preview = ''
        }
      }
      if (input.approveReferences && contentWrites(plan).length) {
        const required = new Set(plan.referencePages?.map(normalizeName))
        for (const write of plan.writes) {
          if ((write.kind === 'revise' || (write.kind === 'summarize' && write.needsDraft)) &&
            'pageId' in write.target) required.add(normalizeName(write.target.name))
        }
        const extra = [...required].map((name) => {
          const match = pages.find((page) => normalizeName(page.name) === name)
          if (!match) throw new OperationQuestion(`找不到参考页面「${name}」，请提供完整页名。`)
          return match
        }).filter((page) => !references.some(({ id }) => id === page.id))
        if (extra.length) {
          await input.approveReferences(extra)
          check()
          references.push(...extra)
        }
      }
      this.prepareTargets(plan, sourcePageId, new Set(references.map(({ id }) => id)), message)
      this.store.checkAiOperationTargets(notebookId, plan)
    } catch (error) {
      if (!(error instanceof OperationQuestion)) throw error
      recordReferences()
      const result: AiOperationResult = { receipt: { id, status: 'completed', items: error.items } }
      storeResult(result, error.message)
      return result
    }
    recordReferences()
    if (contentWrites(plan).length) {
      const budget = AI_LIMITS.contextChars - contentWrites(plan).reduce((size, write) =>
        size + ('sourceContent' in write ? write.sourceContent?.length ?? 0 : 0), 0)
      const excerpts = referenceContext(this.store, this.db, notebookId, references.map(({ id }) => id), { budget, excludeMessageId: messageId })
      const prompt = draftPrompt(plan, message, excerpts)
      const output = await input.generate(prompt)
      check()
      try {
        fillOperationDrafts(plan, output)
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== 'AI_OPERATION_INVALID') throw error
        this.requireWriteOwners(plan, requireOwner)
        this.store.checkAiOperationTargets(notebookId, plan)
        const retry = await input.generate(`上次返回的草稿无效。${error.message} 请重新按以下格式生成，适当缩短正文。\n\n${prompt}`)
        check()
        fillOperationDrafts(plan, retry)
      }
    }
    check()
    this.requireWriteOwners(plan, requireOwner)
    const requiresConfirmation = plan.writes.some(({ kind }) => kind === 'delete' || kind === 'revise')
    if (!plan.writes.length || (permission === 'auto' && !requiresConfirmation)) {
      return this.store.applyAiOperation(id, notebookId, plan,
        (result) => storeResult(result, result.receipt.status === 'applied' ? '操作已执行。' : '已处理页面查询。'),
        () => this.markUndone(id, input.model))
    }
    this.store.checkAiOperationTargets(notebookId, plan)
    const items = [...plan.found, ...plan.writes.map<AiOperationItem>((write) => ({
      label: writeLabel(write),
      ...(hasDraft(write) && write.preview ? {
        preview: { format: write.kind === 'summarize' ? 'text' : write.format, text: write.preview }
      } : {})
    })), ...(plan.open ? [{ label: openLabel(plan.open) }] : [])]
    const receipt: AiOperationReceipt = { id, status: 'pending', items }
    storeResult({ receipt }, 'AI 操作方案已生成。')
    this.pending.set(id, { owner: input.owner, facetId, notebookId, model: input.model, revision, plan, receipt })
    return { receipt }
  }

  apply(id: string, owner: number, requireOwner: RequireOwner): AiOperationResult {
    const entry = this.requirePending(id, owner, requireOwner)
    this.pending.delete(id)
    this.requireRevision(entry.revision)
    this.requireWriteOwners(entry.plan, requireOwner)
    return this.store.applyAiOperation(id, entry.notebookId, entry.plan,
      ({ receipt }) => this.updateMessage(id, entry.model, receipt, '操作已执行。'),
      () => this.markUndone(id, entry.model))
  }

  discard(id: string, owner: number, requireOwner: RequireOwner): void {
    const entry = this.requirePending(id, owner, requireOwner)
    this.updateMessage(id, entry.model, { ...entry.receipt, status: 'discarded' }, '操作已取消。')
    this.pending.delete(id)
  }

  undo(id: string, requireOwner: RequireOwner): void {
    const row = this.db.prepare(`SELECT t.facet_id, t.notebook_id FROM ai_messages m
      JOIN ai_threads t ON t.id = m.thread_id WHERE m.id = ?`).get(id) as { facet_id: string; notebook_id: string } | undefined
    if (!row) throw new AppError('AI_OPERATION_STALE', '此操作的撤回记录已失效')
    requireOwner(this.store.getFacet(row.facet_id).pageId)
    this.store.undoAiOperation(id, row.notebook_id, (ids) => ids.forEach(requireOwner))
  }

  private requirePending(id: string, owner: number, requireOwner: RequireOwner): StagedOperation {
    const entry = this.pending.get(id)
    if (!entry || entry.owner !== owner) throw new AppError('AI_OPERATION_STALE', '此方案已失效或已处理，请重新发送指令')
    requireOwner(this.store.getFacet(entry.facetId).pageId)
    return entry
  }

  private requireRevision(revision: number): void {
    if (revision !== this.revision) throw new AppError('AI_OPERATION_STALE', 'AI 操作权限已变更，请重新发送指令')
  }

  private requireWriteOwners(plan: OperationPlan, requireOwner: RequireOwner): void {
    for (const target of plan.writes.flatMap(writeTargets)) if ('pageId' in target) requireOwner(target.pageId)
  }

  private prepareTargets(plan: OperationPlan, sourcePageId: string, references: Set<string>, message: string): void {
    const targets = operationTargets(plan)
    const edits = new Set<string>()
    const uniqueEdit = (key: string, name: string): void => {
      if (edits.has(key)) throw new OperationQuestion(`请合并对「${name}」的重复修改，再发送指令。`)
      edits.add(key)
    }
    const targetKey = (target: (typeof targets)[number]): string => 'pageId' in target ? target.pageId : target.key
    if (plan.open?.number) {
      const { target, number } = plan.open
      const existing = 'pageId' in target ? this.store.listFacets(target.pageId).length : 1
      const additional = plan.writes.filter((write) => write.kind === 'append' && targetKey(write.target) === targetKey(target)).length
      if (number > existing + additional) throw new OperationQuestion(`「${target.name}」没有第 ${number} 个内容页。`)
    }
    let draftBudget = AI_LIMITS.contextChars
    for (const write of plan.writes) {
      if (write.kind === 'rename' || write.kind === 'summarize') {
        uniqueEdit(`${write.kind}:${targetKey(write.target)}`, write.target.name)
      }
      if (write.kind === 'create_link') {
        const addresses = message.match(/https?:\/\/[^\s<>"“”「」『』]+/gi) ?? []
        const supplied = addresses.flatMap((value) => [value, value.replace(/[。。，,；;！？!?）)】\]]+$/u, '')]).some((value) => {
          try {
            return parseWebUrl(value, 'browser').url === write.url
          } catch { return false }
        })
        if (!supplied) throw new OperationQuestion('请在本轮指令中提供要保存的完整网址。')
      }
      if (write.kind === 'delete') {
        const { target } = write
        if (!('pageId' in target) || target.pageId === sourcePageId) {
          throw new OperationQuestion('请选择当前对话之外的已有页面进行删除。')
        }
        if (targets.filter((item) => 'pageId' in item && item.pageId === target.pageId).length !== 1) {
          throw new OperationQuestion(`请将删除「${target.name}」与对此页面的其他操作分开发送。`)
        }
      }
      if (write.kind === 'unrelate') {
        const { from, to } = write
        if (!('pageId' in from && 'pageId' in to)) throw new OperationQuestion('请选择已有页面之间的关系。')
        const edge = this.store.listRelations(from.pageId)[write.role].find(({ pageId, excerptId }) => pageId === to.pageId && !excerptId)
        if (!edge) throw new OperationQuestion(`「${from.name}」与「${to.name}」之间没有指定方向的关系。`)
        uniqueEdit(`unrelate:${edge.id}`, from.name)
        write.relationId = edge.id
      }
      if (write.kind !== 'revise' && (write.kind !== 'summarize' || !write.needsDraft)) continue
      const { target } = write
      if (!('pageId' in target) || !references.has(target.pageId)) {
        throw new OperationQuestion(`请先将「${target.name}」勾选为参考页面，再发送指令。`)
      }
      const facets = this.store.listFacets(target.pageId)
      if (write.kind === 'revise') {
        const markdown = facets.filter(({ format }) => format === 'markdown')
        const facet = write.number ? facets[write.number - 1] : markdown.length === 1 ? markdown[0] : undefined
        if (facet?.format !== 'markdown') throw new OperationQuestion(`请指定「${target.name}」中要改写的 Markdown 内容页序号。`)
        uniqueEdit(`revise:${facet.id}`, target.name)
        const content = this.store.getFacet(facet.id).content
        if (content.length > Math.min(8000, draftBudget)) throw new OperationQuestion(`「${target.name}」的正文超出本轮改写容量。`)
        write.number = facets.indexOf(facet) + 1
        write.facetId = facet.id
        write.sourceContent = content
      } else {
        const body: string[] = []
        let remaining = Math.min(8000, draftBudget)
        for (const facet of facets) {
          if (remaining <= 0) break
          if (facet.format !== 'markdown' && facet.format !== 'mindmap') continue
          const content = this.store.getFacet(facet.id).content.slice(0, remaining).trim()
          if (content) body.push(content)
          remaining -= content.length + 2
        }
        if (!body.length) throw new OperationQuestion(`「${target.name}」本轮没有可用的正文。`)
        write.sourceContent = body.join('\n\n')
      }
      draftBudget -= write.sourceContent.length
    }
  }

  private metadata(model: string, operation: AiOperationReceipt): string {
    return JSON.stringify({ model, operation })
  }

  private updateMessage(id: string, model: string, receipt: AiOperationReceipt, content: string): void {
    const items = receipt.items.map(({ preview: _preview, ...item }) => item)
    this.db.prepare('UPDATE ai_messages SET content = ?, meta = ? WHERE id = ?')
      .run(content, this.metadata(model, { ...receipt, items }), id)
  }

  private markUndone(id: string, model: string): void {
    const row = this.db.prepare('SELECT meta FROM ai_messages WHERE id = ?').get(id) as { meta: string } | undefined
    if (!row) return
    const { operation } = JSON.parse(row.meta) as { operation: AiOperationReceipt }
    this.updateMessage(id, model, { ...operation, status: 'undone', canUndo: false }, '操作已撤回。')
  }
}
