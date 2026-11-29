import { z } from 'zod'

export const MAP_NODE_SIZE = { width: 176, height: 60 }
export const MAP_NODE_LIMIT = 500

const id = z.string().regex(/^[a-z0-9_-]{1,80}$/i)
const point = z.number().min(-1_000_000).max(1_000_000)
const nodeSchema = z.object({
  id,
  label: z.string().trim().min(1).max(160),
  x: point,
  y: point,
  collapsed: z.boolean().optional()
})
const edgeSchema = z.object({ source: id, target: id, kind: z.enum(['tree', 'link']) })
export const mindMapSchema = z.object({
  version: z.literal(1),
  layout: z.enum(['auto', 'manual']),
  arrangement: z.enum(['tree', 'radial']),
  layoutPending: z.literal(true).optional(),
  root: id,
  nodes: z.array(nodeSchema).min(1).max(MAP_NODE_LIMIT),
  edges: z.array(edgeSchema).max(2500)
}).superRefine((map, ctx) => {
  const nodes = new Set(map.nodes.map((node) => node.id))
  const parents = new Map<string, string>()
  const edges = new Set<string>()
  const invalid = (): void => ctx.addIssue({ code: 'custom', message: '导图的节点或连线无效' })
  if (nodes.size !== map.nodes.length || !nodes.has(map.root)) return invalid()
  for (const edge of map.edges) {
    const key = mapEdgeId(edge)
    if (!nodes.has(edge.source) || !nodes.has(edge.target) || edge.source === edge.target || edges.has(key)) return invalid()
    edges.add(key)
    if (edge.kind === 'tree') {
      if (edge.target === map.root || parents.has(edge.target)) return invalid()
      parents.set(edge.target, edge.source)
    }
  }
  const rooted = new Set([map.root])
  for (const node of nodes) {
    const path = new Set<string>()
    let next: string | undefined = node
    while (next && !rooted.has(next) && !path.has(next)) {
      path.add(next)
      next = parents.get(next)
    }
    if (!next || !rooted.has(next)) return invalid()
    for (const member of path) rooted.add(member)
  }
})

export type MindMap = z.infer<typeof mindMapSchema>
export type MindMapNode = z.infer<typeof nodeSchema>
export type MindMapEdge = z.infer<typeof edgeSchema>

export function mapEdgeId(edge: MindMapEdge): string {
  return JSON.stringify([edge.kind, edge.source, edge.target])
}

export function parseMindMap(content: string, name: string): MindMap {
  if (!content.trim()) {
    return {
      version: 1, layout: 'auto', arrangement: 'tree', root: 'root',
      nodes: [{ id: 'root', label: name, x: 0, y: 0 }], edges: []
    }
  }
  return mindMapSchema.parse(JSON.parse(content))
}

export function mapChildren(map: MindMap): Map<string, string[]> {
  const children = new Map<string, string[]>()
  for (const edge of map.edges) {
    if (edge.kind !== 'tree') continue
    const group = children.get(edge.source) ?? []
    group.push(edge.target)
    children.set(edge.source, group)
  }
  return children
}

export function mapBranch(map: MindMap, root: string, visible = false): Set<string> {
  const children = mapChildren(map)
  const collapsed = new Set(visible ? map.nodes.filter((node) => node.collapsed).map((node) => node.id) : [])
  const branch = new Set<string>()
  const visit = (id: string): void => {
    branch.add(id)
    if (!collapsed.has(id)) for (const child of children.get(id) ?? []) visit(child)
  }
  visit(root)
  return branch
}

export function reparentMapNode(map: MindMap, node: string, parent: string): MindMap {
  const edge = map.edges.find((edge) => edge.kind === 'tree' && edge.target === node)
  if (!edge || edge.source === parent || !map.nodes.some(({ id }) => id === parent) || mapBranch(map, node).has(parent)) return map
  return { ...map, edges: map.edges.map((item) => item === edge ? { ...item, source: parent } : item) }
}

export function mapBranchText(map: MindMap, root: string): string {
  const children = mapChildren(map)
  const labels = new Map(map.nodes.map((node) => [node.id, node.label]))
  const lines: string[] = []
  const visit = (id: string, depth: number): void => {
    const label = labels.get(id)?.replace(/\s+/g, ' ').replace(/[\\`*_{}\[\]<>|]/g, '\\$&')
    lines.push(`${'  '.repeat(depth)}- ${label}`)
    for (const child of children.get(id) ?? []) visit(child, depth + 1)
  }
  visit(root, 0)
  return lines.join('\n')
}
