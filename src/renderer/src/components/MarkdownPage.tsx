import { t } from '../lib/language'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { JSX } from 'react'
import { Compartment, EditorState } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, drawSelection, dropCursor, highlightSpecialChars, keymap, placeholder } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { bracketMatching, indentOnInput, syntaxTree } from '@codemirror/language'
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search'
import { markdownKeymap } from '@codemirror/lang-markdown'
import type { ExcerptMark, PageDetail } from '@shared/types'
import { resolveTextExcerpt } from '@shared/excerpt'
import { useExcerptMarks } from './ExcerptMarks'
import { livePreview, blockPreviews, localMarkdownImagesOnly, pageMeshMarkdown } from '../markdown/livePreview'
import { QuoteMenu, type QuoteMenuState } from './QuoteMenu'
import type { PickExcerpt } from './DocumentView'
import { useContentSave } from '../lib/contentSave'

export interface MarkdownPageProps {
  page: PageDetail
  onSave: (content: string) => Promise<void>
  onExcerpt: PickExcerpt
}

function linkTarget(text: string): string | null {
  const inline = /\]\(\s*<?([^)\s>]+)/.exec(text)
  if (inline?.[1]) return inline[1]
  const trimmed = text.trim()
  const auto = /^<([^>]+)>$/.exec(trimmed) ?? /^(https?:\/\/\S+)$/.exec(trimmed)
  return auto?.[1] ?? null
}

/** 点击链接：交给系统默认浏览器，不在应用内打开网页。 */
const externalLinks = EditorView.domEventHandlers({
  click(event, view) {
    if (event.button !== 0) return false
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
    if (pos === null) return false
    let node = syntaxTree(view.state).resolveInner(pos, 1)
    while (node.parent && node.name !== 'Link' && node.name !== 'Autolink' && node.name !== 'URL') {
      node = node.parent
    }
    if (node.name !== 'Link' && node.name !== 'Autolink' && node.name !== 'URL') return false
    if (!view.state.selection.main.empty) return false
    const target = linkTarget(view.state.doc.sliceString(node.from, node.to))
    if (!target || !/^https?:\/\//i.test(target)) return false
    event.preventDefault()
    void window.pagemesh.shell
      .openExternal(target)
      .then((result) => {
        if (!result.ok) throw new Error(result.error.message)
      })
      .catch((error) => {
        window.dispatchEvent(
          new CustomEvent('pagemesh:external-error', {
            detail: {
              url: target,
              message: error instanceof Error ? error.message : t("无法打开浏览器")
            }
          })
        )
      })
    return true
  }
})

const liveTheme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'transparent',
    color: 'var(--text)'
  },
  '.cm-scroller': {
    fontFamily: 'var(--font-read)',
    fontSize: 'clamp(15px, 1.9cqi, 17px)',
    lineHeight: '1.85',
    overflow: 'auto'
  },
  '.cm-content': {
    maxWidth: 'min(100%, 76ch)',
    width: '100%',
    margin: '0 auto',
    padding: 'clamp(22px, 5cqi, 58px) clamp(14px, 5.5cqi, 54px) clamp(84px, 20cqi, 180px)',
    caretColor: 'var(--ink)'
  },
  '.cm-line': { padding: '0 2px' },
  '.cm-cursor': { borderLeftColor: 'var(--ink)', borderLeftWidth: '2px' },
  '&.cm-focused': { outline: 'none' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
    backgroundColor: 'color-mix(in srgb, var(--ink) 22%, transparent)'
  },
  '.cm-gutters': { display: 'none' }
})

class ExcerptWidget extends WidgetType {
  constructor(readonly mark: ExcerptMark, readonly onOpen: (mark: ExcerptMark) => void,
    readonly onMenu: (mark: ExcerptMark, anchor: HTMLElement) => void) { super() }

  override eq(other: ExcerptWidget): boolean {
    return this.mark.id === other.mark.id && this.mark.name === other.mark.name &&
      this.mark.pageId === other.mark.pageId && this.mark.facetId === other.mark.facetId
  }

  toDOM(): HTMLElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'excerpt-pin'
    button.title = t("打开注释 · {0}", this.mark.name)
    button.setAttribute('aria-label', button.title)
    button.setAttribute('aria-haspopup', 'menu')
    button.addEventListener('mousedown', (event) => event.preventDefault())
    button.addEventListener('click', (event) => {
      event.stopPropagation()
      this.onOpen(this.mark)
    })
    button.addEventListener('contextmenu', (event) => {
      event.preventDefault()
      event.stopPropagation()
      this.onMenu(this.mark, button)
    })
    return button
  }
}

export function MarkdownPage({ page, onSave, onExcerpt }: MarkdownPageProps): JSX.Element {
  const { status, schedule, flush } = useContentSave(page.facetId, onSave, 650)
  const [quote, setQuote] = useState<QuoteMenuState>()
  const hostRef = useRef<HTMLDivElement | null>(null)
  const editorRef = useRef<EditorView | null>(null)
  const { marks, open, menu } = useExcerptMarks()
  const annotations = useMemo(() => new Compartment(), [])
  const openMark = useRef(open)
  openMark.current = open
  const markMenu = useRef(menu)
  markMenu.current = menu

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let quoteFrame = 0
    const view = new EditorView({
      state: EditorState.create({
        doc: page.content,
        extensions: [
          highlightSpecialChars(),
          history(),
          drawSelection(),
          dropCursor(),
          EditorState.allowMultipleSelections.of(true),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          highlightSelectionMatches(),
          keymap.of([...markdownKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...closeBracketsKeymap]),
          pageMeshMarkdown,
          localMarkdownImagesOnly.of(Boolean(page.aiGenerated)),
          blockPreviews,
          livePreview,
          externalLinks,
          annotations.of([]),
          liveTheme,
          placeholder(t("从一句话开始。")),
          EditorView.lineWrapping,
          EditorView.updateListener.of((update) => {
            if (update.selectionSet || update.focusChanged || update.viewportChanged || update.docChanged) {
              cancelAnimationFrame(quoteFrame)
              quoteFrame = requestAnimationFrame(() => {
                const editor = update.view
                const range = editor.state.selection.main
                const text = !range.empty && editor.hasFocus ? editor.state.sliceDoc(range.from, range.to).trim() : ''
                const point = text ? editor.coordsAtPos(range.from) : null
                const scroller = editor.scrollDOM.getBoundingClientRect()
                setQuote(point && point.bottom > scroller.top && point.top < scroller.bottom
                  ? { text, x: point.left, y: point.top } : undefined)
              })
            }
            if (!update.docChanged) return
            schedule(update.state.doc.toString())
          })
        ]
      }),
      parent: host
    })
    editorRef.current = view
    return () => {
      cancelAnimationFrame(quoteFrame)
      editorRef.current = null
      view.destroy()
    }
    // 仅页面切换时重建编辑器
  }, [page.id])

  useEffect(() => {
    editorRef.current?.dispatch({ effects: annotations.reconfigure(marks.length
      ? EditorView.decorations.compute(['doc'], (state) => {
          const text = state.doc.toString()
          return Decoration.set(marks.flatMap((mark) => {
            if (mark.selector.type !== 'text') return []
            const from = resolveTextExcerpt(text, mark.selector)
            if (from === undefined) return []
            const to = from + mark.selector.quote.length
            return [
              Decoration.mark({ class: 'excerpt-highlight' }).range(from, to),
              Decoration.widget({ widget: new ExcerptWidget(mark, (item) => openMark.current(item),
                (item, anchor) => markMenu.current(item, anchor)), side: 1 }).range(to)
            ]
          }), true)
        })
      : []) })
  }, [annotations, marks])

  const dismiss = (): void => {
    const view = editorRef.current
    if (view) view.dispatch({ selection: { anchor: view.state.selection.main.head } })
    setQuote(undefined)
  }
  const pick = (ai: boolean): void => {
    const state = editorRef.current?.state
    if (!quote || !state) return
    const { from, to } = state.selection.main
    const selection = state.sliceDoc(from, to)
    const text = selection.trim()
    if (!text) return
    const offset = from + selection.length - selection.trimStart().length
    const end = offset + text.length
    onExcerpt({ kind: 'text', text, selector: {
      type: 'text', quote: text, offset,
      prefix: state.sliceDoc(Math.max(0, offset - 64), offset),
      suffix: state.sliceDoc(end, Math.min(state.doc.length, end + 64))
    } }, ai)
    dismiss()
  }
  return (
    <div className="md-live">
      <div className="md-live-host" ref={hostRef} />
      {status === 'error' ? (
        <button className="editor-save-retry doc-btn" onClick={() => void flush().catch(() => undefined)}>{t("保存失败，重试")}</button>
      ) : status === 'saving' ? <span className="save-dot save-saving" title={t("保存中")} aria-hidden="true" /> : null}
      {status === 'saved' ? <span className="saved-indicator" role="status">{t("已保存")}</span> : null}
      {quote ? <QuoteMenu state={quote} onPick={() => pick(false)} onAiPick={() => pick(true)} onDismiss={dismiss} /> : null}
    </div>
  )
}
