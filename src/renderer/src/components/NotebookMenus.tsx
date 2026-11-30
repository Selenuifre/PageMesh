import { t } from '../lib/language'
import { useEffect, useLayoutEffect, useRef, type JSX, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { WindowCommand } from '@shared/api'
import { LAYOUT_PRESETS, type LayoutPreset } from '@shared/layout'
import { OVERVIEW_PAGE_NAME } from '@shared/naming'
import { IconChevronRight } from './icons'

const menuNames = { file: '文件', edit: '编辑', view: '视图', settings: '设置', help: '帮助' }
type MenuName = keyof typeof menuNames
export type NotebookMenu = MenuName | 'layout'

interface MenuItem {
  label: string
  action: () => void
  keyHint?: string
  separated?: boolean
  disabled?: boolean
  edit?: boolean
  submenu?: NotebookMenu
  preset?: LayoutPreset
}

interface NotebookMenusProps {
  open: NotebookMenu | null
  onOpen: (menu: NotebookMenu | null) => void
  onCreate: () => void
  onCreateMap: () => void
  detached?: boolean
  onImport: () => void
  onSaveCopy?: () => void
  onRenameNotebook?: () => void
  onExit: () => void
  onUndoStructure: () => void
  onCommand: (command: WindowCommand) => void
  onPageList: () => void
  onOverview: () => void
  canOpenOverview: boolean
  layoutId?: string
  onLayout?: (id: string) => void
  onTheme: () => void
  dark: boolean
  onVault: () => void
  onBackground: () => void
  onAiSettings: () => void
  onAiAnnotationSettings: () => void
  onMarkSettings: () => void
  onLanguage: () => void
  onTour: () => void
  onGuide: () => void
}

export function NotebookMenus({
  open,
  onOpen,
  onCreate,
  onCreateMap,
  detached,
  onImport,
  onSaveCopy,
  onRenameNotebook,
  onExit,
  onUndoStructure,
  onCommand,
  onPageList,
  onOverview,
  canOpenOverview,
  layoutId,
  onLayout,
  onTheme,
  dark,
  onVault,
  onBackground,
  onAiSettings,
  onAiAnnotationSettings,
  onMarkSettings,
  onLanguage,
  onTour,
  onGuide
}: NotebookMenusProps): JSX.Element {
  const root = useRef<HTMLElement>(null)
  const outsideFocus = useRef<HTMLElement | null>(null)
  const focusRequested = useRef<'first' | 'last' | null>(null)
  const parent = open === 'layout' ? 'view' : open
  const layouts = open === 'layout'
  const focusTrigger = (): void => {
    root.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus()
  }

  useEffect(() => {
    const remember = (event: FocusEvent): void => {
      if (event.target instanceof HTMLElement && !root.current?.contains(event.target)) {
        outsideFocus.current = event.target
      }
    }
    document.addEventListener('focusin', remember)
    return () => document.removeEventListener('focusin', remember)
  }, [])

  useEffect(() => {
    if (!open) return
    const closeOutside = (event: PointerEvent): void => {
      if (!root.current?.contains(event.target as Node)) onOpen(null)
    }
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      if (root.current?.contains(document.activeElement)) focusTrigger()
      onOpen(null)
    }
    window.addEventListener('pointerdown', closeOutside)
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      window.removeEventListener('pointerdown', closeOutside)
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [open, onOpen])

  const items = (): HTMLButtonElement[] =>
    Array.from(root.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])

  useLayoutEffect(() => {
    if (!open || !focusRequested.current) return
    const choices = items()
    const target = focusRequested.current === 'first' ? choices[0] : choices.at(-1)
    focusRequested.current = null
    target?.focus()
  }, [open])

  const command =
    (value: WindowCommand): (() => void) =>
    () =>
      onCommand(value)
  const editItems: MenuItem[] = [
    { label: t("撤销编辑"), action: command('undo') },
    { label: t("重做编辑"), action: command('redo') },
    { label: t("剪切"), action: command('cut'), keyHint: 'Ctrl+X', separated: true },
    { label: t("复制"), action: command('copy'), keyHint: 'Ctrl+C' },
    { label: t("粘贴"), action: command('paste'), keyHint: 'Ctrl+V' },
    { label: t("全选"), action: command('selectAll'), keyHint: 'Ctrl+A' }
  ]
  const groups: Record<NotebookMenu, MenuItem[]> = {
    file: [
      { label: t("新建页面"), keyHint: 'Ctrl+N', action: onCreate },
      { label: t("新建思维导图"), action: onCreateMap },
      { label: t("导入文件…"), keyHint: 'Ctrl+O', action: onImport },
      ...(onRenameNotebook ? [{ label: t('重命名笔记本'), action: onRenameNotebook }] : []),
      ...(onSaveCopy ? [{ label: t('保存副本…'), action: onSaveCopy }] : []),
      { label: detached ? t("关闭独立窗口") : t("返回笔记本列表"), keyHint: 'Ctrl+Shift+L', action: onExit, separated: true }
    ],
    edit: [
      ...editItems.map((item) => ({ ...item, edit: true })),
      { label: t("撤销结构操作"), action: onUndoStructure, separated: true }
    ],
    view: [
      { label: t("页面列表"), action: onPageList },
      { label: t("打开{0}", t(OVERVIEW_PAGE_NAME)), action: onOverview, disabled: !canOpenOverview },
      ...(onLayout ? [{ label: t("窗格布局"), action: () => onOpen('layout'), submenu: 'layout' as const }] : []),
      { label: dark ? t("切换到浅色") : t("切换到深色"), action: onTheme, separated: true },
      { label: t("放大界面"), action: command('zoomIn'), keyHint: 'Ctrl++', separated: true },
      { label: t("缩小界面"), action: command('zoomOut'), keyHint: 'Ctrl+−' },
      { label: t("恢复实际大小"), action: command('zoomReset'), keyHint: 'Ctrl+0' },
      { label: t("切换全屏"), action: command('fullscreen'), keyHint: 'F11' }
    ],
    settings: [
      { label: t('语言'), action: onLanguage },
      { label: t("工作区背景"), action: onBackground },
      { label: t("配置 API"), action: onAiSettings },
      { label: t("标记设置"), action: onMarkSettings },
      { label: t("AI 自动注释"), action: onAiAnnotationSettings },
      { label: t("密码管理器"), action: onVault, keyHint: 'Ctrl+Shift+K' }
    ],
    help: [
      { label: t('引导'), action: onTour },
      { label: t('教程文档'), action: onGuide }
    ],
    layout: [
      { label: t("返回视图"), action: () => onOpen('view'), submenu: 'view' },
      ...LAYOUT_PRESETS.map((preset, index) => ({
        label: t(preset.label),
        action: () => onLayout?.(preset.id),
        preset,
        separated: index === 0
      }))
    ]
  }

  const navigate = (event: ReactKeyboardEvent): void => {
    if (event.key === 'Tab') {
      focusTrigger()
      onOpen(null)
      return
    }
    const horizontal = layouts && ['ArrowLeft', 'ArrowRight'].includes(event.key)
    if (!horizontal && !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const choices = items()
    if (!choices.length) return
    const current = choices.findIndex((item) => item === document.activeElement)
    const direction = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1
    const step = layouts && !horizontal && current > 0 ? 2 : 1
    const adjacent = current + direction * step
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? choices.length - 1
          : adjacent < 0 ? choices.length - 1 : adjacent >= choices.length ? 0 : adjacent
    choices[next]?.focus()
  }

  return (
    <nav className="notebook-menus" aria-label={t("笔记本菜单")} ref={root}>
      {(Object.keys(menuNames) as MenuName[]).map((name) => (
        <div className="notebook-menu" key={name}>
          <button
            type="button"
            className="notebook-menu-trigger"
            aria-haspopup="menu"
            aria-expanded={parent === name}
            aria-controls={parent === name ? 'notebook-dropdown' : undefined}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              if (parent !== name && event.detail === 0) focusRequested.current = 'first'
              onOpen(parent === name ? null : name)
            }}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
              event.preventDefault()
              const edge = event.key === 'ArrowDown' ? 'first' : 'last'
              if (parent === name) {
                const choices = items()
                const target = edge === 'first' ? choices[0] : choices.at(-1)
                target?.focus()
              } else {
                focusRequested.current = edge
                onOpen(name)
              }
            }}
          >
            {t(menuNames[name])}
          </button>
          {open && parent === name ? (
            <div
              className={`notebook-dropdown${layouts ? ' layout-menu' : ''}`}
              id="notebook-dropdown"
              role="menu"
              aria-label={open === 'layout' ? t("窗格布局") : t(menuNames[name])}
              onKeyDown={navigate}
            >
              {groups[open].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className={`notebook-menu-item${item.preset ? ' layout-choice' : item.separated ? ' is-separated' : ''}`}
                  aria-current={item.preset?.id && item.preset.id === layoutId ? 'true' : undefined}
                  aria-label={item.preset ? item.label : undefined}
                  aria-description={item.preset ? t(item.preset.hint) : undefined}
                  disabled={item.disabled}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={(event) => {
                    if (item.submenu) {
                      if (event.detail === 0) focusRequested.current = 'first'
                    } else {
                      if (item.edit && outsideFocus.current?.isConnected) {
                        outsideFocus.current.focus({ preventScroll: true })
                      } else if (event.detail === 0) {
                        focusTrigger()
                      }
                      onOpen(null)
                    }
                    item.action()
                  }}
                >
                  {item.preset ? (
                    <span className="preset-dots" aria-hidden="true">
                      {item.preset.rects.map((rect, index) => (
                        <i
                          key={index}
                          style={{
                            left: `${(rect.x / 12) * 100}%`,
                            top: `${(rect.y / 12) * 100}%`,
                            width: `${(rect.w / 12) * 100 - 4}%`,
                            height: `${(rect.h / 12) * 100 - 4}%`
                          }}
                        />
                      ))}
                    </span>
                  ) : null}
                  <span>{item.label}{item.preset ? <small>{t(item.preset.hint)}</small> : null}</span>
                  {item.keyHint ? <kbd aria-hidden="true">{item.keyHint}</kbd> : null}
                  {item.submenu === 'layout' ? <IconChevronRight width={13} height={13} /> : null}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ))}
    </nav>
  )
}
