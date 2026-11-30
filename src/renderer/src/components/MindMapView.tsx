import { t } from '../lib/language'
import { useEffect, useId, useMemo, useRef, useState, type JSX, type KeyboardEventHandler, type ReactNode, type Ref, type RefObject } from 'react'
import type { Edge, ReactFlowInstance, ReactFlowProps, Viewport, XYPosition } from '@xyflow/react'
import { MAP_NODE_SIZE } from '@shared/mindmap'
import { MindMapCanvas, type CanvasNode } from './MindMapCanvas'
import { useReadingPosition } from '../lib/reading'
import { MapTool, MindMapTools } from './MindMapTools'

export const mapFitOptions = { padding: 0.2, maxZoom: 1 }

interface SearchNode {
  id: string
  label: string
  position: XYPosition
  hidden?: boolean
}

interface Props {
  canvas: ReactFlowProps<CanvasNode>
  flow: RefObject<ReactFlowInstance<CanvasNode, Edge> | null>
  host?: Ref<HTMLDivElement>
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>
  searchNodes: SearchNode[]
  searchLabel?: string
  onLocate?: (id: string | null) => void
  mode?: 'tree' | 'radial' | 'manual'
  onMode?: (mode: NonNullable<Props['mode']>) => void
  edit?: ReactNode
  arrange?: ReactNode
  viewTools?: ReactNode
  overlay?: ReactNode
  readOnly?: boolean
  facetId?: string
}

export function MindMapView({
  canvas, flow, host, onKeyDown, searchNodes, searchLabel = t("查找节点"), onLocate,
  mode, onMode, edit, arrange, viewTools, overlay, readOnly, facetId
}: Props): JSX.Element {
  const [initialized, setInitialized] = useState(false)
  const recordReading = useReadingPosition(facetId ?? '', Boolean(facetId && initialized), (position) => {
    if (position?.kind === 'mindmap') void flow.current?.setViewport({ x: position.x, y: position.y, zoom: position.zoom })
  })
  const move = async (action: (map: NonNullable<typeof flow.current>) => Promise<boolean>): Promise<void> => {
    const map = flow.current
    if (map) {
      await action(map)
      recordReading({ kind: 'mindmap', ...map.getViewport() })
    }
  }
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const trigger = useRef<HTMLButtonElement>(null)
  const beforeSearch = useRef<Viewport>(undefined)
  const searchId = useId()
  const needle = query.trim().toLocaleLowerCase()
  const matches = useMemo(() => {
    if (!needle) return []
    const exact: SearchNode[] = []
    const partial: SearchNode[] = []
    for (const node of searchNodes) {
      const label = node.label.toLocaleLowerCase()
      if (label === needle) exact.push(node)
      else if (label.includes(needle)) partial.push(node)
    }
    return exact.concat(partial)
  }, [needle, searchNodes])
  const active = matches[index % matches.length]
  const matchedIds = useMemo(() => new Set(matches.map(({ id }) => id)), [matches])

  useEffect(() => {
    if (!active) return
    const frame = requestAnimationFrame(() => {
      if (!flow.current) return
      const { x, y } = active.position
      void flow.current.setCenter(x + MAP_NODE_SIZE.width / 2, y + MAP_NODE_SIZE.height / 2, {
        zoom: Math.max(0.85, flow.current.getZoom())
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [active?.id, active?.position.x, active?.position.y, flow])

  useEffect(() => {
    onLocate?.(active?.id ?? null)
  }, [active?.id, onLocate])

  const close = (): void => {
    if (active?.hidden && beforeSearch.current) void flow.current?.setViewport(beforeSearch.current)
    setSearchOpen(false)
    setQuery('')
    setIndex(0)
    trigger.current?.focus()
  }

  const cycle = (direction: number): void => {
    if (matches.length) setIndex((previous) => (previous + direction + matches.length) % matches.length)
  }

  const nodes = needle ? canvas.nodes?.map((node) => ({
    ...node,
    className: `${node.className ?? ''}${matchedIds.has(node.id) ? ' is-match' : ''}${node.id === active?.id ? ' is-current-match' : ''}`
  })) : canvas.nodes

  return (
    <div className="map-editor" ref={host} onKeyDownCapture={onKeyDown}>
      <MindMapTools mode={mode} onMode={onMode} edit={edit} arrange={arrange}
        search={<MapTool ref={trigger} icon="search" label={searchLabel} aria-expanded={searchOpen}
          aria-controls={searchOpen ? searchId : undefined} onClick={() => {
            if (searchOpen) close()
            else {
              beforeSearch.current = flow.current?.getViewport()
              setSearchOpen(true)
            }
          }} />}
        viewport={(
          <>
            {viewTools}
            <MapTool icon="zoomIn" label={t("放大导图")} onClick={() => void move((map) => map.zoomIn())} />
            <MapTool icon="zoomOut" label={t("缩小导图")} onClick={() => void move((map) => map.zoomOut())} />
            <MapTool icon="fit" label={t("适应导图大小")} onClick={() => void move((map) => map.fitView(mapFitOptions))} />
          </>
        )}
      />
      <div className="map-workspace">
        <div className={readOnly ? 'map-canvas graph-canvas' : 'map-canvas'}>
          <MindMapCanvas minZoom={0.08} fitView fitViewOptions={mapFitOptions}
            zoomOnDoubleClick={false} edgesReconnectable={false} deleteKeyCode={null}
            {...canvas} nodes={nodes} onInit={(instance) => { flow.current = instance; setInitialized(true) }}
            onMoveEnd={(event, viewport) => {
              canvas.onMoveEnd?.(event, viewport)
              if (event) recordReading({ kind: 'mindmap', ...viewport })
            }}
            {...(readOnly ? { nodesDraggable: false, nodesConnectable: false, elementsSelectable: false, edgesFocusable: false } : {})}
          />
        </div>
        {searchOpen ? (
          <form id={searchId} className="map-search" role="search" aria-label={searchLabel}
            onSubmit={(event) => { event.preventDefault(); cycle(1) }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Escape') { event.stopPropagation(); close() }
              if (event.key === 'Enter' && event.shiftKey && event.target instanceof HTMLInputElement) {
                event.preventDefault()
                cycle(-1)
              }
            }}>
            <input autoFocus type="search" aria-label={searchLabel} placeholder={searchLabel}
              value={query} onChange={(event) => { setQuery(event.target.value); setIndex(0) }} />
            <span className="map-search-count mono" role="status">
              {needle ? matches.length ? `${index % matches.length + 1} / ${matches.length}` : t("无匹配") : ''}
            </span>
            <MapTool icon="previous" label={t("上一个匹配")} disabled={!matches.length} onClick={() => cycle(-1)} />
            <MapTool icon="next" label={t("下一个匹配")} disabled={!matches.length} onClick={() => cycle(1)} />
            <MapTool icon="cancel" label={t("关闭查找")} onClick={close} />
          </form>
        ) : null}
        {overlay}
      </div>
    </div>
  )
}
