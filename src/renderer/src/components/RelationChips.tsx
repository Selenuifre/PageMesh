import { t } from '../lib/language'
import type { JSX, MouseEvent as ReactMouseEvent } from 'react'
import type { RelationBundle, RelationRole } from '@shared/types'
import { PAIRED_ROLE, RELATION_LABEL, roleCount } from '@shared/relations'
import { IconBranch, IconFileText, IconLink, IconMerge } from './icons'
import type { PanelAnchor } from './RelationPanel'

export const RELATION_MIME = 'application/x-pagemesh-relation'

export interface RelationDraft {
  pageId: string
  pageName: string
  role: RelationRole
}

export interface RelationChipsProps {
  pageId: string
  pageName: string
  bundle?: RelationBundle
  draft: RelationDraft | null
  onOpenRole: (role: RelationRole, anchor: PanelAnchor) => void
  onStartDraft: (role: RelationRole) => void
  onDragRole: (role: RelationRole, event: React.DragEvent<HTMLElement>) => void
}

const ROLE_ICONS = {
  reference: IconLink,
  reasoning: IconBranch,
  source: IconFileText,
  common: IconMerge
} satisfies Record<Exclude<RelationRole, 'annotation'>, typeof IconLink>
const ROLE_ORDER = Object.keys(ROLE_ICONS) as Array<keyof typeof ROLE_ICONS>

export function RelationChips({
  pageId,
  pageName,
  bundle,
  draft,
  onOpenRole,
  onStartDraft,
  onDragRole
}: RelationChipsProps): JSX.Element {
  const isSource = draft?.pageId === pageId
  const waitingFor = draft ? PAIRED_ROLE[draft.role] : null

  const handleClick = (role: RelationRole, event: ReactMouseEvent<HTMLButtonElement>): void => {
    const button = event.currentTarget
    const { left, top, bottom } = button.getBoundingClientRect()
    onOpenRole(role, { left, top, bottom, button })
  }

  return (
    <div className="relation-chips no-drag" data-page-id={pageId} role="group" aria-label={t("{0}的页面关系", pageName)}>
      {ROLE_ORDER.map((role) => {
        const Icon = ROLE_ICONS[role]
        const label = t(RELATION_LABEL[role])
        const count = roleCount(bundle, role)
        const source = isSource && draft?.role === role
        const paired = Boolean(draft) && !isSource && waitingFor === role
        const classes = [
          'relation-chip',
          count > 0 ? 'is-filled' : '',
          source ? 'is-source' : '',
          paired ? 'is-paired' : '',
          role === 'common' ? 'is-common' : ''
        ]
          .filter(Boolean)
          .join(' ')

        return (
          <button
            key={role}
            type="button"
            className={classes}
            data-role={role}
            title={label}
            aria-label={role === 'common' ? label : `${label} ${count}`}
            draggable={role !== 'source'}
            onClick={(event) => handleClick(role, event)}
            onContextMenu={(event) => {
              if (role === 'source') return
              event.preventDefault()
              onStartDraft(role)
            }}
            onDragStart={role === 'source' ? undefined : (event) => onDragRole(role, event)}
          >
            <Icon />
            {role === 'common' ? null : (
              <span className="relation-chip-count mono" aria-hidden="true">
                {count}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
