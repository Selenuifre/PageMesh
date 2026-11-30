import { SurfaceNotice } from './SurfaceNotice'
import { t } from '../lib/language'
import { useEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent } from 'react'
import {
  MarkerType, type Edge, type NodeChange, type OnNodeDrag,
  type ReactFlowInstance, type XYPosition
} from '@xyflow/react'
import {
  MAP_NODE_LIMIT, MAP_NODE_SIZE, mapBranch, mapBranchText, mapChildren, mapEdgeId, parseMindMap, reparentMapNode,
  type MindMap, type MindMapEdge
} from '@shared/mindmap'
import type { ExcerptMark, PageDetail } from '@shared/types'
import type { AiMindMapLayout } from '@shared/ai'
import type { PickExcerpt } from './DocumentView'
import type { MapLayoutTask } from '../lib/mindMapLayout'
import { registerWindowSave, useContentSave } from '../lib/contentSave'
import { errorMessage, unwrap } from '../lib/api'
import { useExcerptMarks } from './ExcerptMarks'
import { canvasNode, edgePorts, type CanvasNode } from './MindMapCanvas'
import { MapTool } from './MindMapTools'
import { MindMapView, mapFitOptions } from './MindMapView'
import { useAiWorkspace } from './AiWorkspace'

interface Props {
  page: PageDetail
  onSave: (content: string) => Promise<void>
  onExcerpt: PickExcerpt
}

const ariaLabels = {
  'node.a11yDescription.default': t("Enter 添加子节点，Shift+Enter 添加同级节点，F2 改名，Delete 删除，方向键移动。"),
  'edge.a11yDescription.default': t("按 Enter 或空格选中连线，按 Delete 删除关联线。"),
  'handle.ariaLabel': t("连线端点"),
  'node.a11yDescription.ariaLiveMessage': ({ x, y }: XYPosition) => t("节点位置 {0}，{1}", Math.round(x), Math.round(y))
}

export default function MindMapPage(props: Props): JSX.Element {
  const [initial] = useState(() => {
    try {
      return parseMindMap(props.page.content, props.page.name)
    } catch {
      return null
    }
  })
  return initial
    ? <MapEditor {...props} initial={initial} />
    : <SurfaceNotice kind="file" className="doc-fallback" role="alert" title={t("无法读取这份导图。")} />
}

function MapEditor({ page, onSave, onExcerpt, initial }: Props & { initial: MindMap }): JSX.Element {
  const { providerId, onToast } = useAiWorkspace()
  const [map, setMap] = useState(initial)
  const current = useRef(map)
  const [selectedNode, selectNode] = useState<string | null>(null)
  const [selectedEdge, selectEdge] = useState<string | null>(null)
  const [rename, setRename] = useState<{ id: string; label: string } | null>(null)
  const saveRename = useRef<() => Promise<void>>(async () => undefined)
  const [intent, setIntent] = useState<{ source: string; kind: MindMapEdge['kind'] } | null>(null)
  const [message, setMessage] = useState('')
  const [arranging, setArranging] = useState(false)
  const [aiBusy, setAiBusy] = useState(false)
  const [dragPositions, setDragPositions] = useState<Record<string, XYPosition>>({})
  const history = useRef<MindMap[]>([])
  const flow = useRef<ReactFlowInstance<CanvasNode, Edge> | null>(null)
  const host = useRef<HTMLDivElement>(null)
  const worker = useRef<MapLayoutTask | null>(null)
  const aiRequest = useRef<string | null>(null)
  const dragging = useRef(false)
  const altDrag = useRef(false)
  const { status, schedule, flush } = useContentSave(page.facetId, onSave)

  const [located, setLocated] = useState<string | null>(null)
  const normallyVisible = useMemo(() => mapBranch(map, map.root, true), [map])
  const visible = useMemo(() => {
    if (!located || normallyVisible.has(located)) return normallyVisible
    const parents = new Map(map.edges.filter(({ kind }) => kind === 'tree').map(({ source, target }) => [target, source]))
    const ancestors = new Set<string>()
    let parent = parents.get(located)
    while (parent && !ancestors.has(parent)) {
      ancestors.add(parent)
      parent = parents.get(parent)
    }
    const view = ancestors.size ? {
      ...map, nodes: map.nodes.map((node) => ancestors.has(node.id) ? { ...node, collapsed: false } : node)
    } : map
    return mapBranch(view, map.root, true)
  }, [map, located, normallyVisible])
  const searchNodes = useMemo(() => map.nodes.map(({ id, label, x, y }) => ({
    id, label, position: { x, y }, hidden: !normallyVisible.has(id)
  })), [map, normallyVisible])
  const children = useMemo(() => mapChildren(map), [map])
  const collapsed = map.nodes.find(({ id }) => id === selectedNode)?.collapsed
  const selectedLink = map.edges.find((edge) => edge.kind === 'link' && mapEdgeId(edge) === selectedEdge)

  const { marks } = useExcerptMarks()
  const marksByNode = useMemo(() => {
    const byNode = new Map<string, ExcerptMark[]>()
    const legacy = marks.some(({ selector }) => selector.type === 'text' && !selector.nodeId)
    const branchIds = new Map<string, string | null>()
    if (legacy) {
      for (const node of map.nodes) {
        const quote = mapBranchText(map, node.id)
        branchIds.set(quote, branchIds.has(quote) ? null : node.id)
      }
    }
    for (const mark of marks) {
      const selector = mark.selector
      if (selector.type !== 'text') continue
      const id = selector.nodeId ?? branchIds.get(selector.quote)
      if (!id) continue
      const group = byNode.get(id)
      if (group) group.push(mark)
      else byNode.set(id, [mark])
    }
    return byNode
  }, [map, marks])
  const nodes = map.nodes.filter(({ id }) => visible.has(id)).map((node) => canvasNode(
    node.id, dragPositions[node.id] ?? { x: node.x, y: node.y }, {
      label: node.label,
      hiddenChildren: node.collapsed && !children.get(node.id)?.some((child) => visible.has(child))
        ? children.get(node.id)?.length : undefined,
      marks: marksByNode.get(node.id)
    }, {
      className: [
        'map-node', node.id === map.root && 'map-node-root', marksByNode.has(node.id) && 'map-node-annotated'
      ].filter(Boolean).join(' '),
      selected: node.id === selectedNode
    }
  ))
  const visibleNodes = new Map(nodes.map((node) => [node.id, node]))
  const edges: Edge[] = map.edges.flatMap((edge) => {
    const source = visibleNodes.get(edge.source)
    const target = visibleNodes.get(edge.target)
    if (!source || !target) return []
    const id = mapEdgeId(edge)
    const link = edge.kind === 'link'
    const [sourceHandle, targetHandle] = edgePorts(source.position, target.position, edge.kind)
    return [{
      ...edge, id, sourceHandle, targetHandle,
      type: link ? 'association' : map.layout === 'auto' && map.arrangement === 'tree' ? 'smoothstep' : 'bezier',
      className: link ? 'map-link-edge' : 'map-tree-edge',
      ariaLabel: t("{0} 到 {1}，{2}", source.data.label, target.data.label, link ? '关联线' : '分支'),
      selected: id === selectedEdge,
      deletable: link,
      markerEnd: link ? { type: MarkerType.ArrowClosed, color: 'var(--signal-deep)' } : undefined
    }]
  })

  const stopLayout = (): void => {
    worker.current?.cancel()
    worker.current = null
    setArranging(false)
  }

  useEffect(() => () => {
    worker.current?.cancel()
    const id = aiRequest.current
    aiRequest.current = null
    if (id) void window.pagemesh.ai.cancel(id)
  }, [])
  useEffect(() => registerWindowSave(() => saveRename.current(), page.facetId), [page.facetId])

  const save = (next: MindMap): void => {
    current.current = next
    setMap(next)
    schedule(JSON.stringify(next))
  }

  const focusNode = (id: string): void => {
    requestAnimationFrame(() => host.current?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`)?.focus())
  }

  const arrange = async (next: MindMap, fit = false, plan?: AiMindMapLayout): Promise<boolean> => {
    if (next.nodes.length < 2) return false
    setArranging(true)
    try {
      const { startMapLayout } = await import('../lib/mindMapLayout')
      if (current.current !== next || !host.current) return false
      const engine = startMapLayout(next, plan)
      worker.current = engine
      const nodes = await engine.result
      if (worker.current !== engine || current.current !== next) return false
      if (nodes.length !== next.nodes.length) throw new Error(t("布局节点数量不匹配"))
      stopLayout()
      const positions = new Map(nodes.map(({ id, ...position }) => [id, position]))
      const positioned = { ...next, layoutPending: undefined, nodes: next.nodes.map((node) => ({ ...node, ...positions.get(node.id) })) }
      if (plan) change({ ...positioned, arrangement: plan.arrangement, layout: 'manual' })
      else save(positioned)
      if (fit) requestAnimationFrame(() => void flow.current?.fitView(mapFitOptions))
      return true
    } catch (error) {
      if (current.current === next && host.current) {
        console.error('[mindmap] ELK layout failed:', error)
        stopLayout()
        setMessage(t("自动布局失败，可重试或拖动节点。"))
      }
      return false
    }
  }

  const change = (next: MindMap, fit = false): void => {
    stopLayout()
    history.current = [...history.current.slice(-49), current.current]
    setMessage('')
    const changed = { ...next, layoutPending: next.layout === 'auto' && next.nodes.length > 1 ? true as const : undefined }
    save(changed)
    if (changed.layoutPending) void arrange(changed, fit)
  }

  const aiLayout = async (): Promise<void> => {
    if (aiRequest.current || arranging) return
    if (!providerId) {
      onToast(t("请先在「设置 → 配置 API」添加服务商"))
      return
    }
    const id = crypto.randomUUID()
    aiRequest.current = id
    setAiBusy(true)
    setMessage('')
    const base = current.current
    try {
      await flush()
      if (aiRequest.current !== id) return
      if (current.current !== base) throw new Error(t("导图已修改，请重新运行 AI 布局"))
      const result = await unwrap(window.pagemesh.ai.run({ id, providerId, job: { kind: 'mindmap', facetId: page.facetId } }))
      if (aiRequest.current !== id || result.kind !== 'mindmap') return
      if (current.current !== base || dragging.current) throw new Error(t("导图已修改，请重新运行 AI 布局"))
      const applied = await arrange(base, true, result.layout)
      if (applied && aiRequest.current === id) setMessage(t("AI 布局已应用"))
    } catch (cause) {
      if (aiRequest.current === id) setMessage(errorMessage(cause))
    } finally {
      if (aiRequest.current === id) {
        aiRequest.current = null
        setAiBusy(false)
      }
    }
  }

  useEffect(() => {
    if (current.current.layoutPending) void arrange(current.current)
    // 恢复在窗口切换前尚未完成的布局。
  }, [])

  const setSelection = (id: string | null): void => {
    selectNode(id)
    selectEdge(null)
  }

  const add = (parentId: string): void => {
    const base = current.current
    if (base.nodes.length >= MAP_NODE_LIMIT) {
      setMessage(t("每份导图最多 {0} 个节点。", MAP_NODE_LIMIT))
      return
    }
    const parent = base.nodes.find(({ id }) => id === parentId)
    if (!parent) return
    const id = crypto.randomUUID()
    const label = t("新节点")
    const siblings = base.edges.filter((edge) => edge.kind === 'tree' && edge.source === parentId).length
    change({
      ...base,
      nodes: [...base.nodes.map((node) => node.id === parentId ? { ...node, collapsed: false } : node),
        { id, label, x: parent.x + MAP_NODE_SIZE.width + 60, y: parent.y + siblings * (MAP_NODE_SIZE.height + 24) }],
      edges: [...base.edges, { source: parentId, target: id, kind: 'tree' }]
    })
    setSelection(id)
    setRename({ id, label })
  }

  const editLabel = (id: string): void => {
    const node = current.current.nodes.find((item) => item.id === id)
    if (node) setRename({ id, label: node.label })
  }

  const finishRename = (apply: boolean, restoreFocus = true): void => {
    if (!rename) return
    const base = current.current
    const label = rename.label.trim()
    if (apply && label && base.nodes.some((node) => node.id === rename.id && node.label !== label)) {
      change({ ...base, nodes: base.nodes.map((node) => node.id === rename.id ? { ...node, label } : node) })
    }
    setRename(null)
    if (restoreFocus) focusNode(rename.id)
  }

  saveRename.current = async () => {
    finishRename(true, false)
    await flush()
  }

  const connect = (source: string, target: string, kind: MindMapEdge['kind']): void => {
    const base = current.current
    const exists = base.nodes.some(({ id }) => id === source) && base.nodes.some(({ id }) => id === target)
    if (!exists || source === target) {
      setMessage(t("请选择另一个节点。"))
      return
    }
    if (kind === 'tree') {
      const next = reparentMapNode(base, source, target)
      if (next === base) {
        setMessage(t("请选择分支之外的新父节点。"))
        return
      }
      change({
        ...next, nodes: next.nodes.map((node) => node.id === target ? { ...node, collapsed: false } : node)
      })
    } else {
      if (base.edges.some((edge) => edge.kind === 'link' && edge.source === source && edge.target === target)) {
        setMessage(t("这条关联线已存在。"))
        return
      }
      if (base.edges.length >= 2500) {
        setMessage(t("导图连线已达到上限。"))
        return
      }
      change({ ...base, edges: [...base.edges, { source, target, kind: 'link' }] })
    }
    setIntent(null)
    setSelection(source)
  }

  const remove = (nodeId = selectedNode, edgeId = selectedEdge): void => {
    const base = current.current
    if (edgeId && !nodeId) {
      const edges = base.edges.filter((edge) => edge.kind !== 'link' || mapEdgeId(edge) !== edgeId)
      if (edges.length < base.edges.length) {
        change({ ...base, edges })
        selectEdge(null)
      }
      return
    }
    if (!nodeId || nodeId === base.root) return
    const removed = mapBranch(base, nodeId)
    const parent = base.edges.find(({ kind, target }) => kind === 'tree' && target === nodeId)?.source
    change({
      ...base,
      nodes: base.nodes.filter(({ id }) => !removed.has(id)),
      edges: base.edges.filter(({ source, target }) => !removed.has(source) && !removed.has(target))
    })
    setIntent(null)
    setSelection(parent ?? null)
    if (parent) focusNode(parent)
  }

  const undo = (): void => {
    const previous = history.current.pop()
    if (!previous) return
    stopLayout()
    setMessage('')
    save(previous)
    if (previous.layoutPending) void arrange(previous)
    setIntent(null)
    setSelection(null)
  }

  const place = (positions: Record<string, XYPosition>): void => {
    const base = current.current
    if (!base.nodes.some((node) => positions[node.id] && (positions[node.id]?.x !== node.x || positions[node.id]?.y !== node.y))) return
    change({ ...base, layout: 'manual', nodes: base.nodes.map((node) => ({ ...node, ...positions[node.id] })) })
  }

  const onNodesChange = (changes: NodeChange<CanvasNode>[]): void => {
    const positions = new Map<string, XYPosition>()
    for (const change of changes) {
      if (change.type === 'select') {
        if (change.selected) setSelection(change.id)
        else selectNode((id) => id === change.id ? null : id)
      }
      if (change.type === 'position' && change.position) positions.set(change.id, change.position)
    }
    if (!positions.size) return
    const next = Object.fromEntries(positions)
    if (dragging.current) setDragPositions((before) => ({ ...before, ...next }))
    else place(next)
  }

  const onDragStop: OnNodeDrag<CanvasNode> = (event, node) => {
    dragging.current = false
    setDragPositions({})
    const center = {
      x: node.position.x + MAP_NODE_SIZE.width / 2,
      y: node.position.y + MAP_NODE_SIZE.height / 2
    }
    const target = current.current.nodes.find(({ id, x, y }) =>
      id !== node.id && visible.has(id)
      && center.x >= x && center.x <= x + MAP_NODE_SIZE.width
      && center.y >= y && center.y <= y + MAP_NODE_SIZE.height
    )
    const linking = altDrag.current || event.altKey
    if (linking) {
      if (target) connect(node.id, target.id, 'link')
      return
    }
    const parent = current.current.edges.find((edge) => edge.kind === 'tree' && edge.target === node.id)?.source
    if (target && parent && target.id !== parent) connect(node.id, target.id, 'tree')
    else place({ [node.id]: node.position })
  }

  const keyboard = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.nativeEvent.isComposing || !(event.target instanceof Element) || event.target.closest('input, select, button')) return
    const edgeId = event.target.closest('.react-flow__edge')?.getAttribute('data-id')
    const id = edgeId ? null : event.target.closest<HTMLElement>('.react-flow__node')?.dataset.id ?? selectedNode
    let action: (() => void) | undefined
    if (event.key === 'Escape' && intent) action = () => setIntent(null)
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') action = undo
    if (event.key === 'Delete' || event.key === 'Backspace') action = () => remove(id, edgeId ?? selectedEdge)
    if (id && event.key === 'F2') action = () => editLabel(id)
    if (id && event.key === 'Enter') {
      const parent = current.current.edges.find((edge) => edge.kind === 'tree' && edge.target === id)?.source
      action = intent ? () => connect(intent.source, id, intent.kind) : () => add(event.shiftKey ? parent ?? id : id)
    }
    if (!action) return
    event.preventDefault()
    event.stopPropagation()
    action()
  }

  const excerpt = (ai = false): void => {
    if (!selectedNode) return
    const node = current.current.nodes.find(({ id }) => id === selectedNode)
    if (!node) return
    const text = ai ? node.label : mapBranchText(current.current, selectedNode)
    if (text.length > 20_000) {
      setMessage(t("此分支的文字超过摘录上限，请选择较小的分支。"))
      return
    }
    onExcerpt({ kind: 'text', text, selector: { type: 'text', quote: text, nodeId: selectedNode } }, ai)
  }

  const toggleBranch = (): void => {
    const base = current.current
    change({ ...base, nodes: base.nodes.map((node) => node.id === selectedNode ? { ...node, collapsed: !node.collapsed } : node) })
  }

  const feedback = message || (aiBusy ? t("正在生成 AI 布局…")
    : arranging ? t("正在排列节点…")
    : status === 'saving' ? t("保存中…")
    : status === 'error' ? t("保存失败") : '')

  return (
    <MindMapView facetId={page.facetId} host={host} onKeyDown={keyboard} flow={flow} searchNodes={searchNodes} onLocate={setLocated}
        mode={map.layout === 'manual' ? 'manual' : map.arrangement}
        onMode={(mode) => {
          if (mode === 'manual') change({ ...current.current, layout: 'manual' })
          else change({ ...current.current, layout: 'auto', arrangement: mode }, true)
        }}
        edit={(
          <>
            <MapTool icon="add" label={t("添加子节点")} onClick={() => add(selectedNode ?? map.root)} />
            <MapTool icon="rename" label={t("重命名节点")} disabled={!selectedNode} onClick={() => selectedNode && editLabel(selectedNode)} />
            <MapTool icon={collapsed ? 'unfold' : 'fold'} label={collapsed ? t("展开分支") : t("折叠分支")}
              disabled={!selectedNode || !children.get(selectedNode)?.length} onClick={toggleBranch} />
            <MapTool icon="connect" label={t("关联")} tip={t("关联两个节点")} disabled={!selectedNode} aria-pressed={intent?.kind === 'link'}
              onClick={() => selectedNode && setIntent({ source: selectedNode, kind: 'link' })} />
            <MapTool icon="reparent" label={t("更改父节点")} disabled={!selectedNode || selectedNode === map.root}
              aria-pressed={intent?.kind === 'tree'} onClick={() => selectedNode && setIntent({ source: selectedNode, kind: 'tree' })} />
            <MapTool icon="excerpt" label={t("摘录分支")} disabled={!selectedNode} onClick={() => excerpt()} />
            <MapTool icon="ai" label={t("为节点生成 AI 注释")} disabled={!selectedNode} onClick={() => excerpt(true)} />
            <MapTool icon="remove" label={t("删除所选")} disabled={!selectedLink && (!selectedNode || selectedNode === map.root)}
              onClick={() => remove()} />
            <MapTool icon="undo" label={t("撤销导图编辑")} disabled={!history.current.length} onClick={undo} />
          </>
        )}
        arrange={(
          <>
            <MapTool icon="reflow" label={t("重新排列节点")} disabled={arranging}
              onClick={() => change({ ...current.current, layout: 'auto' }, true)} />
            <MapTool icon="ai" label={t("AI 布局")} className="map-tool-accent"
              tip={t("AI 布局 · 向当前服务商发送节点名称和连线")}
              aria-busy={aiBusy} disabled={map.nodes.length < 2 || aiBusy || arranging} onClick={() => void aiLayout()} />
          </>
        )}
        canvas={{
          nodes, edges, onNodesChange,
          onNodeClick: (_event, node) => intent ? connect(intent.source, node.id, intent.kind) : setSelection(node.id),
          onNodeDoubleClick: (_event, node) => editLabel(node.id),
          onEdgeClick: (_event, edge) => { selectNode(null); selectEdge(edge.id) },
          onEdgesChange: (changes) => {
            for (const change of changes) {
              if (change.type !== 'select') continue
              if (change.selected) { selectNode(null); selectEdge(change.id) }
              else selectEdge((id) => id === change.id ? null : id)
            }
          },
          onPaneClick: () => setSelection(null),
          onNodeDragStart: (event) => { dragging.current = true; altDrag.current = event.altKey },
          onNodeDragStop: onDragStop,
          onConnect: ({ source, target }) => connect(source, target, 'link'),
          multiSelectionKeyCode: null, selectionKeyCode: null,
          nodeExtent: [[-999_000, -999_000], [999_000, 999_000]],
          minZoom: 0.18, 'aria-label': t("思维导图画布"), ariaLabelConfig: ariaLabels
        }}
        overlay={<>
        {rename || intent ? (
          <div className="map-notices">
            {rename ? (
              <form className="map-message" onSubmit={(event) => { event.preventDefault(); finishRename(true) }}
                onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) finishRename(true, false) }}>
                <input aria-label={t("节点名称")} ref={(input) => { if (input && document.activeElement !== input) { input.focus(); input.select() } }}
                  maxLength={160} value={rename.label} onChange={(event) => setRename({ ...rename, label: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return
                    if (event.key === 'Escape') { event.stopPropagation(); finishRename(false) }
                  }} />
                <MapTool icon="confirm" type="submit" label={t("确定重命名")} disabled={!rename.label.trim()} />
                <MapTool icon="cancel" label={t("取消重命名")} onClick={() => finishRename(false)} />
              </form>
            ) : null}
            {intent ? (
              <div className="map-message">
                <span role="status">{intent.kind === 'link' ? t("选择关联的目标节点") : t("选择新的父节点")}</span>
                <MapTool icon="cancel" label={t("取消选择节点")} onClick={() => setIntent(null)} />
              </div>
            ) : null}
          </div>
        ) : null}
        {status === 'saved' && !feedback ? <span className="saved-indicator" role="status">{t("已保存")}</span> : null}
        {feedback || status === 'error' ? (
          <div className="map-status">
            <span role="status">{feedback}</span>
            {status === 'error' ? (
              <MapTool icon="reflow" label={t("重试保存")} onClick={() => void flush().catch(() => undefined)} />
            ) : null}
          </div>
        ) : null}
        </>}
    />
  )
}
