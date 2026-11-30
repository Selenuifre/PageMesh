import type { JSX, SVGProps } from 'react'

const base: SVGProps<SVGSVGElement> = {
  width: 16,
  height: 16,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.65,
  strokeLinecap: 'square',
  strokeLinejoin: 'miter',
  'aria-hidden': true
}

export function IconPlus(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

export function IconCapture(props: SVGProps<SVGSVGElement>): JSX.Element {
  return <svg {...base} {...props}>
    <path d="M9 3H3v6m12-6h6v6M3 15v6h6m6 0h6v-6" />
    <path d="M7 7h10v10H7z" />
  </svg>
}

export function IconOpenBook(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="M12 6.5C9.5 4.8 6.3 4.3 3 5v13c3.3-.7 6.5-.2 9 1.5 2.5-1.7 5.7-2.2 9-1.5V5c-3.3-.7-6.5-.2-9 1.5Z" />
      <path d="M12 6.5v13" />
    </svg>
  )
}

export function IconSearch(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </svg>
  )
}

export function IconClose(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  )
}

export function IconMinimize(props: SVGProps<SVGSVGElement>): JSX.Element {
  return <svg {...base} {...props}><path d="M5 12h14" /></svg>
}

export function IconMaximize(props: SVGProps<SVGSVGElement>): JSX.Element {
  return <svg {...base} {...props}><rect x="5.5" y="5.5" width="13" height="13" /></svg>
}

export function IconRestore(props: SVGProps<SVGSVGElement>): JSX.Element {
  return <svg {...base} {...props}><path d="M8 8V4h12v12h-4M4 8h12v12H4Z" /></svg>
}

export function IconPopOut(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="M12 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M15 4h5v5m0-5-9 9" />
    </svg>
  )
}

export function IconChevronLeft(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="m14 6-6 6 6 6" />
    </svg>
  )
}

export function IconChevronRight(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="m10 6 6 6-6 6" />
    </svg>
  )
}

export function IconMovePageLeft(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <rect x="15" y="6" width="6" height="12" rx="1" />
      <path d="M12 12H3m4-4-4 4 4 4" />
    </svg>
  )
}

export function IconMovePageRight(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <rect x="3" y="6" width="6" height="12" rx="1" />
      <path d="M12 12h9m-4-4 4 4-4 4" />
    </svg>
  )
}

export function IconBookmark(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="M7 4h10v16l-5-3.5L7 20Z" />
    </svg>
  )
}

export function IconGrid(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <rect x="4" y="4" width="7" height="7" rx="1" />
      <rect x="13" y="4" width="7" height="7" rx="1" />
      <rect x="4" y="13" width="7" height="7" rx="1" />
      <rect x="13" y="13" width="7" height="7" rx="1" />
    </svg>
  )
}

export function IconSun(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  )
}

export function IconMoon(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="M20 14.5A8 8 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />
    </svg>
  )
}

export function IconSpark(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" />
    </svg>
  )
}

export function IconTrash(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
    </svg>
  )
}

export function IconArrowUpRight(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="M7 17 17 7M8 7h9v9" />
    </svg>
  )
}

export function IconLayers(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="m12 3 8 4.5-8 4.5-8-4.5Z" />
      <path d="m4 12 8 4.5 8-4.5M4 16.5 12 21l8-4.5" />
    </svg>
  )
}

export function IconLink(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="M10 13a4 4 0 0 0 5.7 0l2.3-2.3a4 4 0 0 0-5.7-5.7L11 6.3" />
      <path d="M14 11a4 4 0 0 0-5.7 0L6 13.3a4 4 0 0 0 5.7 5.7l1.3-1.3" />
    </svg>
  )
}

export function IconSparkle(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="M12 3c0 5-4 9-9 9 5 0 9 4 9 9 0-5 4-9 9-9-5 0-9-4-9-9Z" />
    </svg>
  )
}

export function IconBranch(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <circle cx="6" cy="5" r="2" />
      <circle cx="6" cy="19" r="2" />
      <circle cx="18" cy="5" r="2" />
      <path d="M6 7v10m12-10v2a4 4 0 0 1-4 4H6" />
    </svg>
  )
}

export function IconComment(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" />
      <path d="M7 9h10m-10 4h6" />
    </svg>
  )
}

export function IconFileText(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="M6 3h8l4 4v14H6V3Zm8 0v5h4M9 12h6m-6 4h6" />
    </svg>
  )
}

export function IconDot(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function IconUndo(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="M9 7 4 12l5 5" />
      <path d="M4 12h9a6 6 0 0 1 6 6v1" />
    </svg>
  )
}

export function IconFit(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="M9 4H4v5M15 4h5v5M15 20h5v-5M9 20H4v-5" />
    </svg>
  )
}

export function IconImport(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="M12 3v10M8 9l4 4 4-4" />
      <path d="M4 15v4h16v-4" />
    </svg>
  )
}

export function IconExport(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="M12 13V3M8 7l4-4 4 4" />
      <path d="M4 15v4h16v-4" />
    </svg>
  )
}

export function IconMerge(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="M6 4v5a4 4 0 0 0 4 4h8" />
      <path d="M6 20v-5a4 4 0 0 1 4-4" />
      <path d="m15 10 3 3-3 3" />
    </svg>
  )
}

export function IconReverseDirection(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <path d="M4 9a8 8 0 0 1 13-4l3 3m0-5v5h-5" />
      <path d="M20 15a8 8 0 0 1-13 4l-3-3m0 5v-5h5" />
    </svg>
  )
}

export function IconKey(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg {...base} {...props}>
      <circle cx="8" cy="12" r="4" />
      <path d="M12 12h9M18 12v3M15 12v2" />
    </svg>
  )
}

export function IconRestoreLayout(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M5 9a8 8 0 1 1 0 6M5 4v5h5m0 1h7v5h-7zm4 0v5" />
    </svg>
  )
}

export function IconMarkJump({ next = false }: { next?: boolean }): JSX.Element {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
    aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 4h5v12l-2.5-2L5 16zM5 20h5" />
    <path d={next ? 'M17 5v13m-4-4 4 4 4-4' : 'M17 19V6m-4 4 4-4 4 4'} />
  </svg>
}
