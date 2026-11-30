export type ReadingPosition =
  | { kind: 'paged'; assetId: string; index: number; fraction: number }
  | { kind: 'markdown'; offset: number; paragraph: string; lineDelta?: number; fraction: number }
  | { kind: 'video'; assetId: string; seconds: number }
  | { kind: 'chat'; messageId: string; offset: number; bottom: boolean }
  | { kind: 'image'; assetId: string; x: number; y: number; zoom: number }
  | { kind: 'mindmap'; x: number; y: number; zoom: number }

export interface ReadingCheckpoint {
  position: ReadingPosition
  observedAt: number
}
