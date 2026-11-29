import type { JSX, ReactNode } from 'react'
import { IconFileText, IconKey, IconLayers, IconLink, IconSearch } from './icons'

const symbols = {
  stack: IconLayers,
  search: IconSearch,
  links: IconLink,
  file: IconFileText,
  vault: IconKey
}

export function SurfaceNotice({ kind, title, detail, className, children, role }: {
  kind: keyof typeof symbols
  title: ReactNode
  detail?: string
  className?: string
  children?: ReactNode
  role?: 'status' | 'alert'
}): JSX.Element {
  const Symbol = symbols[kind]
  return <div className={`surface-notice${className ? ' ' + className : ''}`} data-kind={kind} role={role}>
    <span className="notice-symbol" aria-hidden="true"><Symbol /></span>
    <div className="notice-copy">
      <p>{title}</p>
      {detail ? <small>{detail}</small> : null}
      {children}
    </div>
  </div>
}
