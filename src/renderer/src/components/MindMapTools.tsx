import { t } from '../lib/language'
import { useEffect, useId, useRef, useState } from 'react'
import type { ComponentPropsWithRef, JSX, ReactNode } from 'react'

const glyphs = {
  hide: <path d="M4 5h16v14H4zM9 5v14m7-11-4 4 4 4" />,
  show: <path d="M4 5h16v14H4zM9 5v14m3-11 4 4-4 4" />,
  add: <path d="M3.5 4.5h6v5h-6zM6.5 9.5v6a2 2 0 0 0 2 2H13m4-4v8m-4-4h8" />,
  rename: <path d="M5 18.5v-4l10-10 4 4-10 10zM13 6.5l4 4M12 19h7" />,
  fold: <path d="M5 5h14v3H5zM5 8v10m-2-2 2 2 2-2m5-2h7m-7 4h7" />,
  unfold: <path d="M5 5h14v3H5zM5 18V8m-2 8 2 2 2-2m5-2h7m-3-3v6" />,
  connect: <><rect x="3.5" y="4" width="5" height="5" rx="1" /><rect x="15.5" y="15" width="5" height="5" rx="1" /><path d="M8.5 6.5H14a4 4 0 0 1 4 4v4.5" strokeDasharray="2 2" /></>,
  reparent: <path d="M3.5 4h5v4h-5zM15.5 4h5v4h-5zM9.5 16h5v4h-5zM12 16v-3a2 2 0 0 1 2-2h4V8m-3 3 3-3 3 3" />,
  excerpt: <path d="M7 5H4v14h3m10-14h3v14h-3M9 10h6m-6 4h6" />,
  remove: <path d="M5.5 7H19m-9-3h5M7 7l1 12h8l1-12m-7 6h4" />,
  undo: <path d="m9 5-5 5 5 5M4 10h10a5 5 0 0 1 0 10h-2" />,
  tree: <path d="M9 3h6v5H9zM3 16h6v5H3zm12 0h6v5h-6zM12 8v4m-6 4v-4h12v4" />,
  radial: <path d="M12 9v-4m3 7h4M9 12H5m7 3v4M11 3h2v2h-2zm0 16h2v2h-2zm8-8h2v2h-2zM3 11h2v2H3zm6-2h6v6H9z" />,
  manual: <path d="M12 3v18M3 12h18M9 6l3-3 3 3m-6 12 3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3" />,
  reflow: <path d="M5 9a7.5 7.5 0 0 1 12.5-2L20 9m0-5v5h-5m4 6A7.5 7.5 0 0 1 6.5 17L4 15m0 5v-5h5" />,
  ai: <path d="M13 3c0 4 2 6 6 6-4 0-6 2-6 6 0-4-2-6-6-6 4 0 6-2 6-6ZM5 13v6m-3-3h6m11-2v6m-3-3h6" />,
  search: <><circle cx="10" cy="10" r="5.5" /><path d="m14 14 5 5" /></>,
  previous: <path d="m6 14 6-6 6 6" />,
  next: <path d="m6 10 6 6 6-6" />,
  reference: <path d="M3 12h17m-5-5 5 5-5 5" />,
  annotation: <><path d="M3 12h11" strokeDasharray="2 3" /><path d="m14 7 5 5-5 5" /></>,
  zoomIn: <><circle cx="10" cy="10" r="6" /><path d="m14.5 14.5 5 5M7.5 10h5m-2.5-2.5v5" /></>,
  zoomOut: <><circle cx="10" cy="10" r="6" /><path d="m14.5 14.5 5 5M7.5 10h5" /></>,
  fit: <path d="M8 4H4v4m12-4h4v4m0 8v4h-4m-12-4v4h4m0-11h8v6H8z" />,
  confirm: <path d="m5 12 5 5L19 7" />,
  cancel: <path d="m6 6 12 12M18 6 6 18" />
}

type MapToolProps = Omit<ComponentPropsWithRef<'button'>, 'aria-label' | 'children' | 'title'> & {
  icon: keyof typeof glyphs
  label: string
  tip?: string
}

export function MapTool({ icon, label, tip = label, className, type = 'button', ...props }: MapToolProps): JSX.Element {
  return (
    <span className="map-tool-tip" title={tip}>
      <button {...props} type={type} aria-label={label} className={`map-tool${className ? ` ${className}` : ''}`}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {glyphs[icon]}
        </svg>
      </button>
    </span>
  )
}

const layouts = { tree: t("树形布局"), radial: t("径向布局"), manual: t("手动布局") } as const
const layoutOptions = Object.keys(layouts) as Array<keyof typeof layouts>
type LayoutMode = keyof typeof layouts

interface MindMapToolsProps {
  search: ReactNode
  edit?: ReactNode
  arrange?: ReactNode
  viewport: ReactNode
  mode?: LayoutMode
  onMode?: (mode: LayoutMode) => void
}

export function MindMapTools({ search, edit, arrange, viewport, mode, onMode }: MindMapToolsProps): JSX.Element {
  const [expanded, setExpanded] = useState(true)
  const [pickerTop, setPickerTop] = useState<number | null>(null)
  const rail = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const picker = useRef<HTMLDivElement>(null)
  const toolsId = useId()
  const pickerId = useId()
  const pickerOpen = pickerTop !== null

  const positionPicker = (): void => {
    if (!rail.current || !trigger.current) return
    const top = trigger.current.getBoundingClientRect().top - rail.current.getBoundingClientRect().top
    setPickerTop(Math.max(4, Math.min(top, rail.current.clientHeight - 44)))
  }

  const closePicker = (restoreFocus = false): void => {
    setPickerTop(null)
    if (restoreFocus) trigger.current?.focus()
  }

  useEffect(() => {
    if (!pickerOpen) return
    picker.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus()
    const dismissOutside = (event: PointerEvent): void => {
      if (!(event.target instanceof Node) || picker.current?.contains(event.target) || trigger.current?.contains(event.target)) return
      setPickerTop(null)
    }
    const resize = new ResizeObserver(positionPicker)
    if (rail.current) resize.observe(rail.current)
    document.addEventListener('pointerdown', dismissOutside, true)
    return () => {
      resize.disconnect()
      document.removeEventListener('pointerdown', dismissOutside, true)
    }
  }, [pickerOpen])

  return (
    <div className={`map-tools${expanded ? '' : ' is-collapsed'}`} ref={rail}>
      <div className="map-tool-toggle">
        <MapTool icon={expanded ? 'hide' : 'show'} label={expanded ? t("收起导图工具栏") : t("展开导图工具栏")}
          aria-expanded={expanded} aria-controls={toolsId}
          onClick={() => { closePicker(); setExpanded(!expanded) }} />
      </div>
      <div id={toolsId} className="map-tool-scroll" role="group" aria-label={t("导图工具")} hidden={!expanded}
        onScroll={() => { if (pickerOpen) positionPicker() }}>
        <div className="map-tool-group">{search}</div>
        {edit ? <div className="map-tool-group" role="group" aria-label={t("编辑节点")}>{edit}</div> : null}
        {mode ? <div className="map-tool-group" role="group" aria-label={t("排列导图")}>
          <MapTool ref={trigger} icon={mode} label={t("节点布局")} tip={t("节点布局 · {0}", layouts[mode])}
            aria-expanded={pickerOpen} aria-controls={pickerId}
            onClick={() => { if (pickerOpen) closePicker(); else positionPicker() }} />
          {arrange}
        </div> : null}
        <div className="map-tool-group" role="group" aria-label={t("查看导图")}>{viewport}</div>
      </div>
      {pickerOpen ? (
        <div id={pickerId} className="map-layout-picker" role="group" aria-label={t("节点布局选项")} ref={picker}
          style={{ top: pickerTop }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== trigger.current) closePicker()
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              closePicker(true)
            }
          }}>
          {layoutOptions.map((option) => (
            <MapTool key={option} icon={option} label={layouts[option]} aria-pressed={mode === option}
              onClick={() => { if (mode !== option) onMode?.(option); closePicker(true) }} />
          ))}
        </div>
      ) : null}
    </div>
  )
}
