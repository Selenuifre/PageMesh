import { t } from '../lib/language'
import { useEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent } from 'react'
import { MarkerType, Position, ViewportPortal, type Edge, type ReactFlowInstance } from '@xyflow/react'
import { layoutGraph } from '@shared/graph'
import { OVERVIEW_PAGE_NAME } from '@shared/naming'
import type { GraphData } from '@shared/types'
import { errorMessage, unwrap } from '../lib/api'
import { canvasNode, edgePorts, type CanvasNode } from './MindMapCanvas'
import { MapTool } from './MindMapTools'
import { MindMapView } from './MindMapView'
import { SurfaceNotice } from './SurfaceNotice'

export interface OverviewGraphProps {
  notebookId: string
  notebookName: string
  revision: number
  onOpenPage: (pageId: string) => void
}

const ROOT = 'overview:notebook'
const UNLINKED = 'overview:unlinked'

export default function OverviewGraph({ notebookId, notebookName, revision, onOpenPage }: OverviewGraphProps): JSX.Element {
  const [data, setData] = useState<GraphData | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let disposed = false
    void unwrap(window.pagemesh.graph.get(notebookId)).then((next) => {
      if (disposed) return
      setData(next)
      setError('')
    }).catch((cause) => { if (!disposed) setError(errorMessage(cause)) })
    return () => { disposed = true }
  }, [notebookId, revision])

  if (error) return <SurfaceNotice kind="links" className="graph-state" role="alert" title={error} />
  if (!data) return <SurfaceNotice kind="links" className="graph-state" role="status" title={t("正在读取{0}…", t(OVERVIEW_PAGE_NAME))} />
  return <ReadOnlyMap data={data} name={notebookName} onOpenPage={onOpenPage} />
}

function ReadOnlyMap({ data, name, onOpenPage }: {
  data: GraphData
  name: string
  onOpenPage: (pageId: string) => void
}): JSX.Element {
  const flow = useRef<ReactFlowInstance<CanvasNode, Edge> | null>(null)
  const [show, setShow] = useState({ reference: true, annotation: true })
  const layout = useMemo(() => layoutGraph(data), [data])
  const searchNodes = useMemo(() => layout.nodes.map(({ id, name, x, y }) => ({
    id, label: name, position: { x, y }
  })), [layout])
  const pages = new Map(layout.nodes.map((page) => [page.id, page]))
  const nodes = [
    canvasNode(ROOT, layout.root, { label: name }, { className: 'map-node map-node-root', focusable: false }),
    ...layout.nodes.map((page) => canvasNode(page.id, { x: page.x, y: page.y }, {
      label: page.name, tone: page.tone, description: page.summary
    }, { className: 'map-node graph-node nopan', ariaRole: 'button' }))
  ]

  const branches = layout.components.flatMap(({ nodeIds, x }) => nodeIds.filter((id) => pages.get(id)?.x === x))
  const isolated = new Set(layout.isolated.map(({ id }) => id))
  if (layout.tray) {
    nodes.push(canvasNode(UNLINKED, { x: layout.tray.x, y: layout.tray.y }, {
      label: t("未连接 · {0}", layout.isolated.length)
    }, { className: 'map-node graph-unlinked', focusable: false }))
    branches.push(UNLINKED)
    branches.push(...isolated)
  }

  const edges: Edge[] = branches.map((id) => ({
    id: `overview:branch:${id}`,
    source: isolated.has(id) ? UNLINKED : ROOT,
    target: id, sourceHandle: Position.Right, targetHandle: Position.Left,
    type: 'smoothstep', className: 'graph-branch'
  }))
  for (const edge of data.edges) {
    if (!show[edge.kind]) continue
    const source = pages.get(edge.from)
    const target = pages.get(edge.to)
    if (!source || !target) continue
    const backward = source.x > target.x || (source.x === target.x && source.y > target.y)
    const [sourceHandle, targetHandle] = edgePorts(source, target, backward ? 'link' : 'tree')
    edges.push({
      id: edge.id, source: edge.from, target: edge.to, sourceHandle, targetHandle,
      type: backward ? 'association' : 'smoothstep', className: `graph-edge is-${edge.kind}`,
      markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--text-dim)' }
    })
  }

  const openNode = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    const id = event.target instanceof Element ? event.target.closest('.graph-node')?.getAttribute('data-id') : null
    if (!id || !pages.has(id)) return
    event.preventDefault()
    event.stopPropagation()
    onOpenPage(id)
  }

  return (
    <MindMapView flow={flow} readOnly searchNodes={searchNodes} searchLabel={t("定位页面")} onKeyDown={openNode}
      viewTools={<>
        <MapTool icon="reference" label={t("引用")} tip={t("显示引用 / 推理")} aria-pressed={show.reference}
          onClick={() => setShow((current) => ({ ...current, reference: !current.reference }))} />
        <MapTool icon="annotation" label={t("注释")} tip={t("显示注释 / 原文")} aria-pressed={show.annotation}
          onClick={() => setShow((current) => ({ ...current, annotation: !current.annotation }))} />
      </>}
      canvas={{
        nodes, edges, onlyRenderVisibleElements: nodes.length > 500,
        className: 'overview-map', 'aria-label': t("只读{0}导图", t(OVERVIEW_PAGE_NAME)),
        ariaLabelConfig: {
          'node.a11yDescription.default': t("按 Enter 或空格打开页面"),
          'node.a11yDescription.keyboardDisabled': t("按 Enter 或空格打开页面")
        },
        onNodeClick: (_event, node) => { if (pages.has(node.id)) onOpenPage(node.id) },
        children: layout.tray ? <ViewportPortal>
          <div className="graph-tray" style={{
            left: layout.tray.x - 14, top: layout.tray.y - 12,
            width: layout.tray.width + 28, height: layout.tray.height + 26
          }} />
        </ViewportPortal> : null
      }}
      overlay={<span className="overview-count mono">{t('{0} 页 · {1} 关系', data.nodes.length, data.edges.length)}</span>}
    />
  )
}
