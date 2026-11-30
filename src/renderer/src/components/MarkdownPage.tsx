import { t } from '../lib/language'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { JSX } from 'react'
import { Annotation, Compartment, EditorState, Transaction, type Text } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, drawSelection, dropCursor, highlightSpecialChars, keymap, placeholder } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { bracketMatching, indentOnInput, syntaxTree } from '@codemirror/language'
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { searchKeymap } from '@codemirror/search'
import { markdownKeymap } from '@codemirror/lang-markdown'
import type { ExcerptMark, PageDetail, TextExcerptSelector } from '@shared/types'
import { resolveTextExcerpt } from '@shared/excerpt'
import { useMarkNavigation, useTextMarks, type MarkTarget } from './TextMarks'
import { useExcerptMarks } from './ExcerptMarks'
import { livePreview, blockPreviews, localMarkdownImagesOnly, pageMeshMarkdown, stableDragPreview } from '../markdown/livePreview'
import { QuoteMenu, type QuoteMenuState } from './QuoteMenu'
import type { PickExcerpt } from './DocumentView'
import { useReadingPosition } from '../lib/reading'
import { useContentSave } from '../lib/contentSave'

const externalMarkdown = Annotation.define<boolean>()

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
  const sent = useRef<string | undefined>(undefined)
  const { status, schedule, flush } = useContentSave(page.facetId, async (content) => {
    sent.current = content
    await onSave(content)
  }, 650)
  const [quote, setQuote] = useState<QuoteMenuState & { selector: TextExcerptSelector }>()
  const { marks: textMarks, toggle } = useTextMarks()
  const highlightMarks = useMemo(() => new Compartment(), [])
  const getRoot = useCallback(() => editorRef.current?.scrollDOM ?? null, [])
  const cachedTargets = useRef<{ doc: Text; marks: typeof textMarks; targets: MarkTarget[] } | undefined>(undefined)
  const getTargets = useCallback(() => {
    const editor = editorRef.current
    if (!editor || !textMarks.length) return []
    const doc = editor.state.doc
    if (cachedTargets.current?.doc === doc && cachedTargets.current.marks === textMarks) return cachedTargets.current.targets
    const text = doc.toString()
    const targets = textMarks.flatMap(({ id, selector }) => {
      const from = resolveTextExcerpt(text, selector)
      if (from === undefined) return []
      return [{ id, from, top: () => editor.documentTop + editor.lineBlockAt(from).top,
        reveal: () => editor.dispatch({ effects: EditorView.scrollIntoView(from, { y: 'start', yMargin: 24 }) }) }]
    }).sort((a, b) => a.from - b.from)
    cachedTargets.current = { doc, marks: textMarks, targets }
    return targets
  }, [textMarks])
  const hostRef = useRef<HTMLDivElement | null>(null)
  const editorRef = useRef<EditorView | null>(null)
  const recordReading = useReadingPosition(page.facetId, true, (position) => {
    const editor = editorRef.current
    if (!editor || position?.kind !== 'markdown') return
    const doc = editor.state.doc
    let offset = Math.min(position.offset, doc.length)
    if (position.paragraph && !doc.lineAt(offset).text.startsWith(position.paragraph)) {
      const text = doc.toString()
      const nearby = text.lastIndexOf('\n' + position.paragraph, offset)
      const next = text.indexOf('\n' + position.paragraph, offset)
      const candidates = [nearby, next].filter((at) => at >= 0).map((at) => at + 1)
      if (text.startsWith(position.paragraph)) candidates.push(0)
      candidates.sort((a, b) => Math.abs(a - offset) - Math.abs(b - offset))
      offset = candidates[0] ?? offset
    }
    const number = Math.max(1, Math.min(doc.lines, doc.lineAt(offset).number + (position.lineDelta ?? 0)))
    editor.requestMeasure({
      read: () => {
        const line = editor.lineBlockAt(doc.line(number).from)
        return line.top + line.height * position.fraction + editor.documentTop - editor.scrollDOM.getBoundingClientRect().top
      },
      write: (distance) => { editor.scrollDOM.scrollTop += distance }
    })
  })

  const { marks, open, menu } = useExcerptMarks()
  const annotations = useMemo(() => new Compartment(), [])
  const openMark = useRef(open)
  openMark.current = open
  const markMenu = useRef(menu)
  markMenu.current = menu

  useMarkNavigation(getRoot, getTargets)
  const receiveContent = useRef(page.content)
  useEffect(() => {
    const editor = editorRef.current
    if (!editor || receiveContent.current === page.content) return
    receiveContent.current = page.content
    const localSave = sent.current === page.content
    sent.current = undefined
    if (localSave || editor.state.doc.toString() === page.content) return
    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: page.content },
      annotations: [externalMarkdown.of(true), Transaction.addToHistory.of(false)]
    })
  }, [page.content])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let quoteFrame = 0
    let dragging = false
    const readQuote = (menuAt?: { x: number; y: number }): boolean => {
      if (dragging || !view.hasFocus) return false
      const { from, to } = view.state.selection.main
      const raw = view.state.sliceDoc(from, to)
      const text = raw.trim()
      const point = text && text.length <= 20000 ? view.coordsAtPos(from) ?? view.coordsAtPos(to) : null
      if (!point) { setQuote(undefined); return false }
      const offset = from + raw.length - raw.trimStart().length
      const end = offset + text.length
      setQuote({ text, ...(menuAt ?? { x: point.left, y: point.top }), selector: {
        type: 'text', quote: text, offset,
        prefix: view.state.sliceDoc(Math.max(0, offset - 64), offset),
        suffix: view.state.sliceDoc(end, Math.min(view.state.doc.length, end + 64))
      } })
      return true
    }
    const scheduleQuote = (): void => {
      cancelAnimationFrame(quoteFrame)
      quoteFrame = requestAnimationFrame(() => { readQuote() })
    }
    const start = (event: PointerEvent): void => {
      if (event.button !== 0) return
      dragging = true
      setQuote(undefined)
    }
    const finish = (): void => {
      if (!dragging) return
      dragging = false
      scheduleQuote()
    }
    const contextMenu = (event: MouseEvent): void => {
      const menuAt = event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : undefined
      if (readQuote(menuAt)) event.preventDefault()
    }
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
          keymap.of([...markdownKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...closeBracketsKeymap]),
          pageMeshMarkdown,
          localMarkdownImagesOnly.of(Boolean(page.aiGenerated)),
          stableDragPreview,
          blockPreviews,
          livePreview,
          externalLinks,
          annotations.of([]),
          highlightMarks.of([]),
          liveTheme,
          placeholder(t("从一句话开始。")),
          EditorView.lineWrapping,
          EditorView.updateListener.of((update) => {
            if (update.focusChanged && !update.view.hasFocus) setQuote(undefined)
            if (!dragging && (update.selectionSet || update.docChanged)) scheduleQuote()
            if (!update.docChanged || update.transactions.some((transaction) => transaction.annotation(externalMarkdown))) return
            schedule(update.state.doc.toString())
          })
        ]
      }),
      parent: host
    })
    editorRef.current = view
    receiveContent.current = page.content
    view.dom.addEventListener('pointerdown', start, true)
    view.dom.addEventListener('contextmenu', contextMenu)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    window.addEventListener('blur', finish)
    return () => {
      view.dom.removeEventListener('pointerdown', start, true)
      view.dom.removeEventListener('contextmenu', contextMenu)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      window.removeEventListener('blur', finish)
      cancelAnimationFrame(quoteFrame)
      editorRef.current = null
      view.destroy()
    }
    // 仅页面切换时重建编辑器
  }, [page.facetId])

  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return
    const scroller = editor.scrollDOM
    let frame = 0
    const scroll = (): void => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const offset = Math.max(0, scroller.getBoundingClientRect().top - editor.documentTop)
        const line = editor.lineBlockAtHeight(offset + 0.5)
        const doc = editor.state.doc
        const visible = doc.lineAt(line.from)
        let paragraph = visible
        if (!visible.text.trim()) {
          for (let number = visible.number + 1; number <= Math.min(doc.lines, visible.number + 4); number++) {
            const candidate = doc.line(number)
            if (candidate.text.trim()) { paragraph = candidate; break }
          }
        }
        recordReading({ kind: 'markdown', offset: paragraph.from, paragraph: paragraph.text.slice(0, 256),
          lineDelta: visible.number - paragraph.number, fraction: Math.min(1, Math.max(0, (offset - line.top) / Math.max(1, line.height))) })
      })
    }
    scroller.addEventListener('scroll', scroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      scroller.removeEventListener('scroll', scroll)
    }
  }, [page.facetId, recordReading])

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

  useEffect(() => {
    editorRef.current?.dispatch({ effects: highlightMarks.reconfigure(textMarks.length
      ? EditorView.decorations.compute(['doc'], (state) => {
          const text = state.doc.toString()
          const ranges = textMarks.flatMap(({ selector }) => {
            const from = resolveTextExcerpt(text, selector)
            return from === undefined ? [] : [Decoration.mark({ class: 'markdown-text-mark' }).range(from, from + selector.quote.length)]
          })
          return Decoration.set(ranges, true)
        })
      : []) })
  }, [highlightMarks, textMarks])

  const dismiss = (): void => {
    const view = editorRef.current
    if (view) view.dispatch({ selection: { anchor: view.state.selection.main.head } })
    setQuote(undefined)
  }
  const pick = (ai: boolean): void => {
    if (!quote) return
    onExcerpt({ kind: 'text', text: quote.text, selector: quote.selector }, ai)
    dismiss()
  }
  const existingMark = quote && textMarks.length && editorRef.current
    ? textMarks.find(({ selector }) => selector.quote === quote.text &&
      resolveTextExcerpt(editorRef.current!.state.doc.toString(), selector) === quote.selector.offset)
    : undefined
  return (
    <div className="md-live">
      <div className="md-live-host" ref={hostRef} />
      {status === 'error' ? (
        <button className="editor-save-retry doc-btn" onClick={() => void flush().catch(() => undefined)}>{t("保存失败，重试")}</button>
      ) : status === 'saving' ? <span className="save-dot save-saving" title={t("保存中")} aria-hidden="true" /> : null}
      {status === 'saved' ? <span className="saved-indicator" role="status">{t("已保存")}</span> : null}
      {quote ? <QuoteMenu state={quote} onPick={() => pick(false)} onAiPick={() => pick(true)} onDismiss={dismiss}
        marked={Boolean(existingMark)}
        onMark={() => { void toggle(quote.selector, existingMark?.id || undefined); dismiss() }} /> : null}
    </div>
  )
}
