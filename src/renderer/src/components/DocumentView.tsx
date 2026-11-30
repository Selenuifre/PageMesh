import { t } from '../lib/language'
import { lazy } from 'react'
import type { JSX } from 'react'
import type { AssetRef, CreateExcerptInput, PageDetail } from '@shared/types'
import { ImageViewer } from './ImageViewer'
import { VideoViewer } from './VideoViewer'
import { EmbedView, WebPageView } from './WebPageView'
import { SurfaceNotice } from './SurfaceNotice'

export type ExcerptDraft = Omit<CreateExcerptInput, 'sourcePageId' | 'sourceFacetId'>
export type PickExcerpt = (draft: ExcerptDraft, ai?: boolean) => void

export interface AssetViewerProps {
  asset: AssetRef
  originalAsset?: AssetRef
  facetId: string
  name: string
  onExcerpt: PickExcerpt
}

const assetViewers = {
  image: ImageViewer,
  video: VideoViewer,
  pdf: lazy(async () => ({ default: (await import('./PdfViewer')).PdfViewer })),
  docx: lazy(async () => ({ default: (await import('./DocxViewer')).DocxViewer })),
  pptx: lazy(async () => ({ default: (await import('./PptxViewer')).PptxViewer }))
}

export interface DocumentViewProps {
  page: PageDetail
  live: boolean
  uncovered: boolean
  placement: string
  onExcerpt: PickExcerpt
  onWebCapture: () => void
  onRelink: (assetId: string) => void
  onOpenExternal: (url: string) => Promise<void>
}

export function DocumentView({ page, live, uncovered, placement, onExcerpt, onWebCapture, onRelink, onOpenExternal }: DocumentViewProps): JSX.Element {
  const asset = page.asset

  if (asset && asset.storage === 'link' && !asset.available) {
    return (
      <SurfaceNotice kind="file" className="doc-fallback" title={t("原文件已移动。")}>
        <button className="doc-btn" onClick={() => onRelink(asset.id)}>
          {t("重新链接")}
        </button>
      </SurfaceNotice>
    )
  }

  switch (page.format) {
    case 'image':
    case 'video':
    case 'pdf':
    case 'docx':
    case 'pptx': {
      if (!asset) return <SurfaceNotice kind="file" className="doc-fallback" title={t("文件缺失。")} />
      const Viewer = assetViewers[page.format]
      return <Viewer key={asset.id} asset={asset} originalAsset={page.originalAsset} facetId={page.facetId} name={page.name} onExcerpt={onExcerpt} />
    }
    case 'web':
      return (
        <WebPageView
          key={page.web?.mode}
          page={page}
          live={live}
          uncovered={uncovered}
          placement={placement}
          onExcerpt={onExcerpt}
          onCapture={onWebCapture}
          onOpenExternal={onOpenExternal}
        />
      )
    case 'embed':
      return <EmbedView page={page} onOpenExternal={onOpenExternal} />
    default:
      return <SurfaceNotice kind="file" className="doc-fallback" title={t("暂不支持这种格式。")} />
  }
}
