import { t } from '../lib/language'
import { createContext, useContext } from 'react'
import type { AiProvider, AiProviderOptionsInput, AiSaveChatInput } from '@shared/ai'
import type { AiOperationLink, AiOperationPermission, AiOperationResult } from '@shared/ai-operation'
import type { PageSummary } from '@shared/types'

interface AiWorkspace {
  providers: AiProvider[]
  providerId: string
  pages: PageSummary[]
  operationPermission: AiOperationPermission
  onOperationPermission: (permission: AiOperationPermission) => void
  onReferenceOverlay: (open: boolean) => void
  onProvider: (id: string) => void
  onProviderOptions: (input: AiProviderOptionsInput) => Promise<void>
  onSettings: () => void
  onToast: (message: string) => void
  onSaveChat: (input: AiSaveChatInput) => Promise<void>
  onOperationUpdate: (result?: AiOperationResult) => Promise<void>
  onOpenOperationPage: (link: AiOperationLink) => Promise<void>
}

export const AiWorkspaceContext = createContext<AiWorkspace | null>(null)

export function useAiWorkspace(): AiWorkspace {
  const workspace = useContext(AiWorkspaceContext)
  if (!workspace) throw new Error(t("AI 界面需要在笔记本内打开"))
  return workspace
}
