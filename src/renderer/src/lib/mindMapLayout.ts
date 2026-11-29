import { t } from './language'
import ELK from 'elkjs/lib/elk-api.js'
import { MAP_NODE_SIZE, mapEdgeId, type MindMap } from '@shared/mindmap'
import type { AiMindMapLayout } from '@shared/ai'
import LayoutWorker from './mindMapLayout.worker?worker&inline'

export function startMapLayout(map: MindMap, plan?: AiMindMapLayout) {
  const worker = new LayoutWorker()
  const elk = new ELK({ workerFactory: () => worker, algorithms: ['mrtree', 'radial'] })
  const order = new Map(plan?.order.map((id, index) => [id, index]))
  const rank = (id: string): number => order.get(id) ?? 0
  const nodes = plan ? [...map.nodes].sort((a, b) => rank(a.id) - rank(b.id)) : map.nodes
  const branches = map.edges.filter(({ kind }) => kind === 'tree')
  if (plan) branches.sort((a, b) => rank(a.target) - rank(b.target))
  let abort: (() => void) | undefined
  const result = new Promise<Array<{ id: string; x: number; y: number }>>((resolve, reject) => {
    abort = () => reject(new Error(t("布局已取消")))
    worker.addEventListener('error', (event) => reject(new Error(event.message)), { once: true })
    void elk.layout({
      id: 'map',
      layoutOptions: {
        'elk.algorithm': (plan?.arrangement ?? map.arrangement) === 'radial' ? 'radial' : 'mrtree',
        'elk.direction': plan?.direction ?? 'RIGHT',
        'elk.spacing.nodeNode': '42',
        'elk.mrtree.spacing.edgeNode': '26',
        'elk.radial.radius': '210',
        ...(plan ? { 'elk.radial.sorter': 'ID' } : {})
      },
      children: nodes.map(({ id }) => ({
        id, ...MAP_NODE_SIZE, ...(plan ? { layoutOptions: { 'elk.radial.orderId': String(rank(id)) } } : {})
      })),
      edges: branches.map((edge) => ({
        id: mapEdgeId(edge), sources: [edge.source], targets: [edge.target]
      }))
    }).then(({ children }) => resolve((children ?? []).map(({ id, x, y }) => ({ id, x: x ?? 0, y: y ?? 0 }))), reject)
  })
  return {
    result,
    cancel() {
      worker.terminate()
      abort?.()
    }
  }
}

export type MapLayoutTask = ReturnType<typeof startMapLayout>
