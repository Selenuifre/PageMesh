import type { RelationBundle, RelationEdge, RelationKind, RelationRole } from './types'

export const RELATION_LABEL: Record<RelationRole, string> = {
  reference: '引用',
  reasoning: '推理',
  annotation: '注释',
  source: '原文',
  common: '内容页'
}

/** 四种关系在存储层只有 reference / annotation 两种方向，其余靠方向派生。 */
export const ROLE_KIND: Record<Exclude<RelationRole, 'common'>, RelationKind> = {
  reference: 'reference',
  reasoning: 'reference',
  annotation: 'annotation',
  source: 'annotation'
}

/** 右键设为起点后，另一页需要点击的配对角色。 */
export const PAIRED_ROLE: Record<RelationRole, RelationRole> = {
  reference: 'reasoning',
  reasoning: 'reference',
  annotation: 'source',
  source: 'annotation',
  common: 'common'
}

/** 列表里的边指向本页（本页引用的原文 / 本页收到的注释）。 */
export const INCOMING_ROLES: ReadonlySet<RelationRole> = new Set<RelationRole>(['reference', 'annotation'])

export interface StorageEdge {
  fromPageId: string
  toPageId: string
  kind: RelationKind
}

/**
 * 把「我在本页点了 role」翻译成存储方向。箭头表示来源流向使用方：
 * 引用：对方 → 本页；推理：本页 → 对方；
 * 注释：对方 → 本页；原文：本页 → 对方。
 */
export function toStorageEdge(role: RelationRole, fromPageId: string, toPageId: string): StorageEdge | null {
  if (role === 'common') return null
  if (INCOMING_ROLES.has(role)) {
    return { fromPageId: toPageId, toPageId: fromPageId, kind: ROLE_KIND[role] }
  }
  return { fromPageId, toPageId, kind: ROLE_KIND[role] }
}

export function emptyBundle(pageId: string): RelationBundle {
  return { pageId, reference: [], reasoning: [], annotation: [], source: [] }
}

export function roleCount(bundle: RelationBundle | undefined, role: RelationRole): number {
  if (!bundle || role === 'common') return 0
  return bundle[role].length
}

export function bundleTotal(bundle: RelationBundle | undefined): number {
  if (!bundle) return 0
  return bundle.reference.length + bundle.reasoning.length + bundle.annotation.length + bundle.source.length
}

/** 用于展示的短标签：如「引用 3」。 */
export function roleSummary(bundle: RelationBundle | undefined): string {
  const parts: string[] = []
  for (const role of ['reference', 'reasoning', 'annotation', 'source'] as const) {
    const count = roleCount(bundle, role)
    if (count > 0) parts.push(`${RELATION_LABEL[role]} ${count}`)
  }
  return parts.join(' · ')
}

export function edgeKey(edge: Pick<RelationEdge, 'id'>): string {
  return edge.id
}
