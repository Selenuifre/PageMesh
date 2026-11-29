import type { GraphData, GraphNode } from './types'
import { MAP_NODE_SIZE } from './mindmap'

/**
 * 笔记作为根节点，连通分量分层后排为分支，独立页归入单独的分支。
 * 不依赖坐标持久化，同一份数据永远得到同一张图。
 */

export const NODE_W = MAP_NODE_SIZE.width
export const NODE_H = MAP_NODE_SIZE.height
export const COL_GAP = 76
export const ROW_GAP = 22
export const COMP_GAP = 64
export const PAD = 28
const BRANCH_X = PAD + NODE_W + COL_GAP
const ISO_COLS = 4
const ISO_LABEL_H = NODE_H + 16

export interface GraphLayoutNode extends GraphNode {
  x: number
  y: number
  degree: number
  component: number
}

export interface GraphComponentBox {
  index: number
  x: number
  y: number
  width: number
  height: number
  nodeIds: string[]
  edgeCount: number
}

export interface GraphTrayBox {
  x: number
  y: number
  width: number
  height: number
}

export interface GraphLayout {
  root: { x: number; y: number }
  nodes: GraphLayoutNode[]
  components: GraphComponentBox[]
  isolated: GraphLayoutNode[]
  tray: GraphTrayBox | null
  width: number
  height: number
}

interface SizedComponent {
  index: number
  nodeIds: string[]
  levels: string[][]
  width: number
  height: number
  edgeCount: number
}

function adjacency(data: GraphData, known: Set<string>): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>()
  for (const node of data.nodes) map.set(node.id, new Set<string>())
  for (const edge of data.edges) {
    if (!known.has(edge.from) || !known.has(edge.to) || edge.from === edge.to) continue
    map.get(edge.from)?.add(edge.to)
    map.get(edge.to)?.add(edge.from)
  }
  return map
}

function pickRoot(
  ids: string[],
  adj: Map<string, Set<string>>,
  byId: Map<string, GraphNode>,
  outDegree: Map<string, number>,
  inDegree: Map<string, number>
): string {
  const score = (id: string): number => (outDegree.get(id) ?? 0) * 2 - (inDegree.get(id) ?? 0)
  let best = ids[0] as string
  for (const id of ids) {
    if (score(id) !== score(best)) {
      if (score(id) > score(best)) best = id
      continue
    }
    const degree = adj.get(id)?.size ?? 0
    const bestDegree = adj.get(best)?.size ?? 0
    if (degree !== bestDegree) {
      if (degree > bestDegree) best = id
      continue
    }
    const created = byId.get(id)?.createdAt ?? 0
    const bestCreated = byId.get(best)?.createdAt ?? 0
    if (created !== bestCreated) {
      if (created < bestCreated) best = id
      continue
    }
    if (id < best) best = id
  }
  return best
}

function bfsLevels(root: string, adj: Map<string, Set<string>>, byId: Map<string, GraphNode>): string[][] {
  const seen = new Set<string>([root])
  let frontier = [root]
  const levels: string[][] = []
  const order = (ids: string[]): string[] =>
    ids.sort((a, b) => {
      const createdA = byId.get(a)?.createdAt ?? 0
      const createdB = byId.get(b)?.createdAt ?? 0
      if (createdA !== createdB) return createdA - createdB
      return a < b ? -1 : 1
    })

  while (frontier.length > 0) {
    levels.push(order(frontier))
    const next: string[] = []
    for (const id of frontier) {
      for (const neighbour of adj.get(id) ?? []) {
        if (seen.has(neighbour)) continue
        seen.add(neighbour)
        next.push(neighbour)
      }
    }
    frontier = next
  }

  return levels
}

function barycenter(levels: string[][], adj: Map<string, Set<string>>, byId: Map<string, GraphNode>): string[][] {
  const next = levels.map((level) => [...level])
  for (let sweep = 0; sweep < 2; sweep += 1) {
    for (let index = 1; index < next.length; index += 1) {
      const previous = new Map<string, number>()
      next[index - 1]?.forEach((id, position) => previous.set(id, position))
      const row = next[index] as string[]
      const score = new Map<string, number>()
      for (const id of row) {
        const positions: number[] = []
        for (const neighbour of adj.get(id) ?? []) {
          const value = previous.get(neighbour)
          if (value !== undefined) positions.push(value)
        }
        const average =
          positions.length > 0
            ? positions.reduce((sum, value) => sum + value, 0) / positions.length
            : Number.MAX_SAFE_INTEGER
        score.set(id, average)
      }
      row.sort((a, b) => {
        const diff = (score.get(a) ?? 0) - (score.get(b) ?? 0)
        if (Math.abs(diff) > 1e-6) return diff
        return (byId.get(a)?.createdAt ?? 0) - (byId.get(b)?.createdAt ?? 0)
      })
    }
  }
  return next
}

export function layoutGraph(data: GraphData): GraphLayout {
  const byId = new Map(data.nodes.map((node) => [node.id, node]))
  const known = new Set(byId.keys())
  const adj = adjacency(data, known)
  const degrees = new Map<string, number>()
  for (const [id, neighbours] of adj) degrees.set(id, neighbours.size)

  // 连通分量
  const visited = new Set<string>()
  const components: string[][] = []
  for (const node of data.nodes) {
    if (visited.has(node.id)) continue
    const queue = [node.id]
    visited.add(node.id)
    const ids: string[] = []
    for (let index = 0; index < queue.length; index += 1) {
      const current = queue[index]!
      ids.push(current)
      for (const neighbour of adj.get(current) ?? []) {
        if (visited.has(neighbour)) continue
        visited.add(neighbour)
        queue.push(neighbour)
      }
    }
    components.push(ids)
  }

  const isolatedIds = components.filter((ids) => ids.length === 1).map((ids) => ids[0] as string)

  const edgeCounts = new Map<string, number>()
  const outDegree = new Map<string, number>()
  const inDegree = new Map<string, number>()
  for (const edge of data.edges) {
    if (!known.has(edge.from) || !known.has(edge.to)) continue
    edgeCounts.set(edge.from, (edgeCounts.get(edge.from) ?? 0) + 1)
    edgeCounts.set(edge.to, (edgeCounts.get(edge.to) ?? 0) + 1)
    outDegree.set(edge.from, (outDegree.get(edge.from) ?? 0) + 1)
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1)
  }

  const groups = components.filter((ids) => ids.length > 1).map((ids) => {
    const root = pickRoot(ids, adj, byId, outDegree, inDegree)
    return barycenter(bfsLevels(root, adj, byId), adj, byId)
  })
  const sized: SizedComponent[] = groups.map((levels, index) => {
    const ids = levels.flat()
    const maxRows = levels.reduce((max, level) => Math.max(max, level.length), 1)
    const width = levels.length * NODE_W + (levels.length - 1) * COL_GAP
    const height = maxRows * NODE_H + (maxRows - 1) * ROW_GAP
    const edgeCount = ids.reduce((sum, id) => sum + (edgeCounts.get(id) ?? 0), 0) / 2
    return { index, nodeIds: ids, levels, width, height, edgeCount }
  })

  const ordered = sized.sort((a, b) => {
    if (a.width !== b.width) return b.width - a.width
    if (a.height !== b.height) return b.height - a.height
    const firstA = byId.get(a.nodeIds[0] as string)?.createdAt ?? 0
    const firstB = byId.get(b.nodeIds[0] as string)?.createdAt ?? 0
    return firstA - firstB
  })

  const positioned = new Map<string, GraphLayoutNode>()
  const boxes: GraphComponentBox[] = []
  let branchY = PAD
  let maxWidth = PAD

  ordered.forEach((component, orderIndex) => {
    const componentIndex = orderIndex
    let maxRows = 1
    for (const level of component.levels) maxRows = Math.max(maxRows, level.length)

    component.levels.forEach((level, depth) => {
      const offset = ((maxRows - level.length) * (NODE_H + ROW_GAP)) / 2
      level.forEach((id, row) => {
        const node = byId.get(id)
        if (!node) return
        positioned.set(id, {
          ...node,
          degree: degrees.get(id) ?? 0,
          component: componentIndex,
          x: BRANCH_X + depth * (NODE_W + COL_GAP),
          y: branchY + offset + row * (NODE_H + ROW_GAP)
        })
      })
    })

    boxes.push({
      index: componentIndex,
      x: BRANCH_X,
      y: branchY,
      width: component.width,
      height: component.height,
      nodeIds: component.nodeIds,
      edgeCount: component.edgeCount
    })

    branchY += component.height + COMP_GAP
    maxWidth = Math.max(maxWidth, BRANCH_X + component.width)
  })

  // 独立页托盘
  let tray: GraphTrayBox | null = null
  const isolated: GraphLayoutNode[] = []
  if (isolatedIds.length > 0) {
    const trayY = branchY
    const trayX = BRANCH_X
    const columns = Math.min(ISO_COLS, isolatedIds.length)
    const rows = Math.ceil(isolatedIds.length / ISO_COLS)
    const trayWidth = columns * NODE_W + (columns - 1) * COL_GAP
    const trayHeight = rows * NODE_H + (rows - 1) * ROW_GAP
    const sorted = [...isolatedIds].sort((a, b) => {
      const createdA = byId.get(a)?.createdAt ?? 0
      const createdB = byId.get(b)?.createdAt ?? 0
      if (createdA !== createdB) return createdA - createdB
      return a < b ? -1 : 1
    })
    sorted.forEach((id, index) => {
      const node = byId.get(id)
      if (!node) return
      isolated.push({
        ...node,
        degree: 0,
        component: -1,
        x: trayX + (index % ISO_COLS) * (NODE_W + COL_GAP),
        y: trayY + ISO_LABEL_H + Math.floor(index / ISO_COLS) * (NODE_H + ROW_GAP)
      })
    })
    tray = { x: trayX, y: trayY, width: trayWidth, height: trayHeight + ISO_LABEL_H }
    maxWidth = Math.max(maxWidth, trayX + trayWidth)
  }

  const allNodes = [...positioned.values(), ...isolated]
  const height =
    Math.max(
      0,
      ...allNodes.map((node) => node.y + NODE_H),
      ...boxes.map((box) => box.y + box.height),
      tray ? tray.y + tray.height : 0
    ) + PAD

  return {
    root: { x: PAD, y: Math.max(PAD, (height - NODE_H) / 2) },
    nodes: allNodes,
    components: boxes,
    isolated,
    tray,
    width: maxWidth + PAD,
    height: Math.max(height, PAD * 2)
  }
}
