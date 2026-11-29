import { useId, type JSX } from 'react'
import {
  Background, BackgroundVariant, BaseEdge, ConnectionMode, Handle, Position, ReactFlow,
  type EdgeProps, type Node, type NodeProps, type ReactFlowProps, type XYPosition
} from '@xyflow/react'
import { ExcerptPin } from './ExcerptMarks'
import { MAP_NODE_SIZE, type MindMapEdge } from '@shared/mindmap'
import type { ExcerptMark } from '@shared/types'
import '@xyflow/react/dist/style.css'
import '../styles/mindmap.css'

export type CanvasNode = Node<{
  label: string
  description?: string
  tone?: number
  hiddenChildren?: number
  marks?: ExcerptMark[]
}, 'map'>

export function canvasNode(id: string, position: XYPosition, data: CanvasNode['data'], options?: Partial<CanvasNode>): CanvasNode {
  return { id, type: 'map', position, data, ariaLabel: data.label, className: 'map-node', ...MAP_NODE_SIZE, ...options }
}

function MapNode({ data, isConnectable }: NodeProps<CanvasNode>): JSX.Element {
  return (
    <>
      {data.tone ? <i className="map-node-tone" style={{ backgroundColor: `var(--page-${data.tone})` }} /> : null}
      <span title={data.description ? `${data.label} — ${data.description}` : data.label}>
        {data.label}{data.hiddenChildren ? <small> +{data.hiddenChildren}</small> : null}
      </span>
      {data.description ? <small className="map-node-description">{data.description}</small> : null}
      {data.marks?.length ? <div className="map-excerpt-pins">
        {data.marks.map((mark) => <ExcerptPin key={mark.id} mark={mark} />)}
      </div> : null}
      {Object.values(Position).map((position) => (
        <Handle key={position} id={position} type="source" position={position} isConnectable={isConnectable} />
      ))}
    </>
  )
}

function AssociationEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, markerEnd }: EdgeProps): JSX.Element {
  const distance = Math.hypot(targetX - sourceX, targetY - sourceY)
  const offset = Math.min(120, Math.max(42, distance / 4))
  const x = sourcePosition === Position.Right ? offset : sourcePosition === Position.Left ? -offset : 0
  const y = sourcePosition === Position.Top ? -offset : sourcePosition === Position.Bottom ? offset : 0
  const path = `M ${sourceX} ${sourceY} C ${sourceX + x} ${sourceY + y}, ${targetX + x} ${targetY + y}, ${targetX} ${targetY}`
  return <BaseEdge id={id} path={path} markerEnd={markerEnd} />
}

const nodeTypes = { map: MapNode }
const edgeTypes = { association: AssociationEdge }

export function MindMapCanvas({ children, ...props }: ReactFlowProps<CanvasNode>): JSX.Element {
  const gridId = useId()
  return (
    <ReactFlow nodeTypes={nodeTypes} edgeTypes={edgeTypes} connectionMode={ConnectionMode.Loose}
      proOptions={{ hideAttribution: true }} {...props}>
      <Background id={gridId} variant={BackgroundVariant.Lines} gap={36} lineWidth={0.6} color="var(--map-grid)" />
      {children}
    </ReactFlow>
  )
}

export function edgePorts(source: XYPosition, target: XYPosition, kind: MindMapEdge['kind']): [Position, Position] {
  const dx = target.x - source.x
  const dy = target.y - source.y
  const horizontal = Math.abs(dx) >= Math.abs(dy)
  if (kind === 'link') {
    const side = horizontal
      ? dx < 0 ? Position.Bottom : Position.Top
      : dy < 0 ? Position.Left : Position.Right
    return [side, side]
  }
  if (horizontal) return dx < 0 ? [Position.Left, Position.Right] : [Position.Right, Position.Left]
  return dy < 0 ? [Position.Top, Position.Bottom] : [Position.Bottom, Position.Top]
}
