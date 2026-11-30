import { t } from '../lib/language'
import { syntaxTree } from '@codemirror/language'
import { Facet, StateEffect, StateField, type EditorSelection } from '@codemirror/state'
import type { EditorState, Range } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate
} from '@codemirror/view'
import type { SyntaxNode } from '@lezer/common'
import { GFM } from '@lezer/markdown'
import { markdown } from '@codemirror/lang-markdown'
import { readMath, renderMath } from './math'

/**
 * Obsidian 式实时预览：
 * - 光标不在某个元素里时，隐藏语法符号并把内容排成阅读版式；
 * - 光标进入某个元素时，只把该元素还原成源码，其余章节保持排版。
 */
const HIDE = Decoration.replace({})
export const localMarkdownImagesOnly = Facet.define<boolean, boolean>({ combine: (values) => values.includes(true) })
const STRONG = Decoration.mark({ class: 'cm-md-strong' })
const EM = Decoration.mark({ class: 'cm-md-em' })
const STRIKE = Decoration.mark({ class: 'cm-md-strike' })
const INLINE_CODE = Decoration.mark({ class: 'cm-md-inline-code' })
const LINK = Decoration.mark({ class: 'cm-md-link' })
const LIST_MARK = Decoration.mark({ class: 'cm-md-listmark' })

const lineCache = new Map<string, Decoration>()

function lineDeco(name: string): Decoration {
  let deco = lineCache.get(name)
  if (!deco) {
    deco = Decoration.line({ class: name })
    lineCache.set(name, deco)
  }
  return deco
}

function urlOf(state: EditorState, node: SyntaxNode): string {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === 'URL') return state.doc.sliceString(child.from, child.to)
  }
  return ''
}

function addLine(items: Range<Decoration>[], state: EditorState, pos: number, name: string): void {
  items.push(lineDeco(name).range(state.doc.lineAt(pos).from))
}

function addLinesBetween(
  items: Range<Decoration>[],
  state: EditorState,
  from: number,
  to: number,
  name: string
): void {
  const first = state.doc.lineAt(from).number
  const last = state.doc.lineAt(to).number
  for (let line = first; line <= last; line += 1) {
    items.push(lineDeco(name).range(state.doc.line(line).from))
  }
}

/** 极小的行内排版：加粗、斜体、行内代码、删除线。全部走 textContent，避免注入。 */
function renderInline(text: string): DocumentFragment {
  const fragment = document.createDocumentFragment()
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|~~[^~]+~~|\*[^*\s][^*]*\*)/g
  let last = 0
  for (const match of text.matchAll(pattern)) {
    const raw = match[0]
    const index = match.index
    if (index > last) fragment.append(document.createTextNode(text.slice(last, index)))
    let element: HTMLElement
    if (raw.startsWith('**')) {
      element = document.createElement('strong')
      element.textContent = raw.slice(2, -2)
    } else if (raw.startsWith('`')) {
      element = document.createElement('code')
      element.textContent = raw.slice(1, -1)
    } else if (raw.startsWith('~~')) {
      element = document.createElement('del')
      element.textContent = raw.slice(2, -2)
    } else {
      element = document.createElement('em')
      element.textContent = raw.slice(1, -1)
    }
    fragment.append(element)
    last = index + raw.length
  }
  if (last < text.length) fragment.append(document.createTextNode(text.slice(last)))
  return fragment
}

function splitRow(line: string): string[] {
  let text = line.trim()
  if (text.startsWith('|')) text = text.slice(1)
  if (text.endsWith('|')) text = text.slice(0, -1)
  return text.split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, '|').trim())
}

type Align = 'left' | 'center' | 'right' | null

function parseTable(source: string): { header: string[]; align: Align[]; rows: string[][] } {
  const lines = source.split('\n').filter((line) => line.trim().length > 0)
  const header = splitRow(lines[0] ?? '')
  const align = splitRow(lines[1] ?? '').map<Align>((cell) => {
    const left = cell.startsWith(':')
    const right = cell.endsWith(':')
    if (left && right) return 'center'
    if (right) return 'right'
    if (left) return 'left'
    return null
  })
  return { header, align, rows: lines.slice(2).map(splitRow) }
}

class ImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string
  ) {
    super()
  }

  override eq(other: ImageWidget): boolean {
    return other.src === this.src && other.alt === this.alt
  }

  override toDOM(): HTMLElement {
    const figure = document.createElement('span')
    figure.className = 'cm-md-figure'
    const image = document.createElement('img')
    image.className = 'cm-md-image'
    image.src = this.src
    image.alt = this.alt
    image.loading = 'lazy'
    image.draggable = false
    figure.append(image)
    if (this.alt) {
      const caption = document.createElement('span')
      caption.className = 'cm-md-caption'
      caption.textContent = this.alt
      figure.append(caption)
    }
    return figure
  }

  override ignoreEvent(): boolean {
    return true
  }
}

class RuleWidget extends WidgetType {
  override toDOM(): HTMLElement {
    const rule = document.createElement('span')
    rule.className = 'cm-md-hr'
    rule.append(document.createElement('i'))
    return rule
  }
}

class BulletWidget extends WidgetType {
  override toDOM(): HTMLElement {
    const bullet = document.createElement('span')
    bullet.className = 'cm-md-bullet'
    return bullet
  }

  override ignoreEvent(): boolean {
    return true
  }
}

class MathWidget extends WidgetType {
  constructor(readonly expression: string, readonly display: boolean, readonly from: number) { super() }

  override eq(other: MathWidget): boolean {
    return this.expression === other.expression && this.display === other.display && this.from === other.from
  }

  override toDOM(view: EditorView): HTMLElement {
    const node = document.createElement(this.display ? 'div' : 'span')
    node.className = this.display ? 'md-math-block' : 'md-math-inline'
    renderMath(node, this.expression, this.display)
    node.addEventListener('mousedown', (event) => {
      event.preventDefault()
      view.dispatch({ selection: { anchor: this.from + 1 } })
      view.focus()
    })
    return node
  }
}

class TaskWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly from: number,
    readonly to: number
  ) {
    super()
  }

  override eq(other: TaskWidget): boolean {
    return other.checked === this.checked && other.from === this.from && other.to === this.to
  }

  override toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('button')
    box.type = 'button'
    box.className = `cm-md-check${this.checked ? ' is-checked' : ''}`
    box.setAttribute('role', 'checkbox')
    box.setAttribute('aria-checked', String(this.checked))
    box.tabIndex = -1
    box.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
      view.dispatch({
        changes: { from: this.from, to: this.to, insert: this.checked ? '[ ]' : '[x]' }
      })
    })
    return box
  }

  override ignoreEvent(): boolean {
    return true
  }
}

/** 多行围栏代码：整块换成一块墨色代码板，点一下回到源码。 */
class CodeBlockWidget extends WidgetType {
  constructor(
    readonly code: string,
    readonly lang: string,
    readonly from: number
  ) {
    super()
  }

  override eq(other: CodeBlockWidget): boolean {
    return other.code === this.code && other.lang === this.lang && other.from === this.from
  }

  override toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'cm-md-code'

    const bar = document.createElement('div')
    bar.className = 'cm-md-code-bar'
    const label = document.createElement('span')
    label.className = 'cm-md-code-lang'
    label.textContent = this.lang || 'code'
    const copy = document.createElement('button')
    copy.type = 'button'
    copy.className = 'cm-md-code-copy'
    copy.textContent = t("复制")
    copy.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      void navigator.clipboard?.writeText(this.code).then(() => {
        copy.textContent = t("已复制")
        window.setTimeout(() => {
          copy.textContent = t("复制")
        }, 1200)
      })
    })
    bar.append(label, copy)

    const pre = document.createElement('pre')
    pre.className = 'cm-md-code-pre'
    const code = document.createElement('code')
    code.textContent = this.code
    pre.append(code)

    wrap.append(bar, pre)
    wrap.addEventListener('mousedown', (event) => {
      if ((event.target as HTMLElement).closest('button')) return
      event.preventDefault()
      view.dispatch({ selection: { anchor: Math.min(this.from + 1, view.state.doc.length) } })
      view.focus()
    })
    return wrap
  }

  override ignoreEvent(): boolean {
    return true
  }
}

/** 表格整块渲染成真正的表格；光标进入时还原为源码。 */
class TableWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly from: number
  ) {
    super()
  }

  override eq(other: TableWidget): boolean {
    return other.source === this.source && other.from === this.from
  }

  override toDOM(view: EditorView): HTMLElement {
    const { header, align, rows } = parseTable(this.source)
    const wrap = document.createElement('div')
    wrap.className = 'cm-md-table-wrap'
    const table = document.createElement('table')
    table.className = 'cm-md-table'

    const thead = document.createElement('thead')
    const headRow = document.createElement('tr')
    header.forEach((cell, index) => {
      const th = document.createElement('th')
      const headAlign = align[index]
      if (headAlign) th.style.textAlign = headAlign
      th.append(renderInline(cell))
      headRow.append(th)
    })
    thead.append(headRow)
    table.append(thead)

    const tbody = document.createElement('tbody')
    for (const row of rows) {
      const tr = document.createElement('tr')
      for (let index = 0; index < header.length; index += 1) {
        const td = document.createElement('td')
        const cellAlign = align[index]
        if (cellAlign) td.style.textAlign = cellAlign
        td.append(renderInline(row[index] ?? ''))
        tr.append(td)
      }
      tbody.append(tr)
    }
    table.append(tbody)
    wrap.append(table)
    wrap.addEventListener('mousedown', (event) => {
      event.preventDefault()
      view.dispatch({ selection: { anchor: Math.min(this.from + 1, view.state.doc.length) } })
      view.focus()
    })
    return wrap
  }

  override ignoreEvent(): boolean {
    return true
  }
}

const holdPreview = StateEffect.define<boolean>()
const previewSelection = StateField.define<EditorSelection | null>({
  create: () => null,
  update(selection, transaction) {
    const effect = transaction.effects.find((item) => item.is(holdPreview))
    if (effect) return effect.value ? transaction.startState.selection : null
    return selection && transaction.docChanged ? selection.map(transaction.changes) : selection
  }
})

export const stableDragPreview = [
  previewSelection,
  ViewPlugin.fromClass(class {
    private dragging = false
    private frame = 0
    constructor(private readonly view: EditorView) {
      view.dom.addEventListener('pointerdown', this.start, true)
      window.addEventListener('pointerup', this.finish)
      window.addEventListener('pointercancel', this.finish)
      window.addEventListener('blur', this.finish)
    }
    private start = (event: PointerEvent): void => {
      if (event.button !== 0 || !this.view.contentDOM.contains(event.target as Node)) return
      cancelAnimationFrame(this.frame)
      this.dragging = true
      this.view.dispatch({ effects: holdPreview.of(true) })
    }
    private finish = (): void => {
      if (!this.dragging) return
      this.dragging = false
      this.frame = requestAnimationFrame(() => this.view.dispatch({ effects: holdPreview.of(false) }))
    }
    destroy(): void {
      cancelAnimationFrame(this.frame)
      this.view.dom.removeEventListener('pointerdown', this.start, true)
      window.removeEventListener('pointerup', this.finish)
      window.removeEventListener('pointercancel', this.finish)
      window.removeEventListener('blur', this.finish)
    }
  })
]

function build(view: EditorView): DecorationSet {
  const state = view.state
  const doc = state.doc
  const items: Range<Decoration>[] = []
  const fixed = state.field(previewSelection, false)
  const ranges = fixed?.ranges ?? state.selection.ranges.filter((range) => range.empty)
  // 编辑器失焦时整页按阅读版式渲染；只有真正在编辑的那一页才露出光标附近的光标语法。
  const focused = Boolean(fixed) || view.hasFocus

  const touches = (from: number, to: number): boolean =>
    focused && ranges.some((range) => range.from <= to && range.to >= from)
  const lineTouched = (pos: number): boolean => {
    const line = doc.lineAt(pos)
    return touches(line.from, line.to)
  }
  const add = (from: number, to: number, deco: Decoration): void => {
    if (from < to) items.push(deco.range(from, to))
  }
  const hideMark = (mark: { from: number; to: number }, owner: { from: number; to: number } | null): void => {
    if (!touches(owner?.from ?? mark.from, owner?.to ?? mark.to)) add(mark.from, mark.to, HIDE)
  }

  for (const visible of view.visibleRanges) {
    syntaxTree(state).iterate({
      from: visible.from,
      to: visible.to,
      enter: (node) => {
        const name = node.name
        const syntax = node.node
        const parent = syntax.parent
        const parentName = parent?.name

        if (name === 'InlineMath' || name === 'DisplayMath') {
          if (name === 'InlineMath' && !touches(node.from, node.to)) {
            const math = readMath(doc.sliceString(node.from, node.to))
            if (math) add(node.from, node.to, Decoration.replace({ widget: new MathWidget(math.expression, false, node.from) }))
          }
          return false
        }

        if (name === 'ATXHeading1' || name === 'ATXHeading2' || name === 'ATXHeading3' || name === 'ATXHeading4' || name === 'ATXHeading5' || name === 'ATXHeading6') {
          addLine(items, state, node.from, `cm-md-h${name.slice(-1)}`)
          return
        }

        if (name === 'SetextHeading1' || name === 'SetextHeading2') {
          addLine(items, state, node.from, `cm-md-h${name.slice(-1)}`)
          return
        }

        if (name === 'HeaderMark') {
          if (lineTouched(node.from)) return
          if (parentName?.startsWith('SetextHeading')) {
            addLinesBetween(items, state, node.from, node.to, 'cm-md-hidden-line')
          }
          let end = node.to
          if (doc.sliceString(end, end + 1) === ' ') end += 1
          add(node.from, end, HIDE)
          return
        }

        if (name === 'StrongEmphasis') {
          add(node.from, node.to, STRONG)
          return
        }

        if (name === 'Emphasis') {
          add(node.from, node.to, EM)
          return
        }

        if (name === 'Strikethrough') {
          add(node.from, node.to, STRIKE)
          return
        }

        if (name === 'EmphasisMark' && (parentName === 'StrongEmphasis' || parentName === 'Emphasis')) {
          hideMark(node, parent)
          return
        }

        if (name === 'StrikethroughMark' && parentName === 'Strikethrough') {
          hideMark(node, parent)
          return
        }

        if (name === 'InlineCode') {
          add(node.from, node.to, INLINE_CODE)
          return
        }

        if (name === 'CodeMark' && parentName === 'InlineCode') {
          hideMark(node, parent)
          return
        }

        if (name === 'Link') {
          add(node.from, node.to, LINK)
          return
        }

        if ((name === 'LinkMark' || name === 'URL') && parentName === 'Link') {
          hideMark(node, parent)
          return
        }

        if (name === 'Image') {
          if (touches(node.from, node.to)) return
          const src = urlOf(state, syntax)
          const allowed = state.facet(localMarkdownImagesOnly) ? /^pagemesh:\/\/asset\//i : /^(https?:|data:|pagemesh:|file:|\/)/i
          if (allowed.test(src)) {
            const alt = doc.sliceString(node.from, node.to).match(/^!\[([^\]]*)\]/)?.[1] ?? ''
            items.push(Decoration.replace({ widget: new ImageWidget(src, alt) }).range(node.from, node.to))
            return false
          }
          return
        }

        if (name === 'Blockquote') {
          addLinesBetween(items, state, node.from, node.to, 'cm-md-quote')
          return
        }

        if (name === 'QuoteMark') {
          if (lineTouched(node.from)) return
          let end = node.to
          if (doc.sliceString(end, end + 1) === ' ') end += 1
          add(node.from, end, HIDE)
          return
        }

        if (name === 'ListMark') {
          if (lineTouched(node.from)) {
            add(node.from, node.to, LIST_MARK)
            return
          }
          const item = syntax.parent
          const isTask = item?.getChild('Task') !== null
          if (isTask) {
            let end = node.to
            if (doc.sliceString(end, end + 1) === ' ') end += 1
            add(node.from, end, HIDE)
          } else if (item?.parent?.name === 'BulletList') {
            items.push(Decoration.replace({ widget: new BulletWidget() }).range(node.from, node.to))
          } else {
            add(node.from, node.to, LIST_MARK)
          }
          return
        }

        if (name === 'TaskMarker') {
          if (lineTouched(node.from)) return
          const checked = doc.sliceString(node.from, node.to).toLowerCase().includes('x')
          items.push(
            Decoration.replace({ widget: new TaskWidget(checked, node.from, node.to) }).range(node.from, node.to)
          )
          return
        }

        if (name === 'FencedCode') {
          if (!touches(node.from, node.to)) return false
          addLinesBetween(items, state, node.from, node.to, 'cm-md-codeblock')
          return
        }

        if (name === 'Table') {
          if (!touches(node.from, node.to)) return false
          addLinesBetween(items, state, node.from, node.to, 'cm-md-table-source')
          return
        }

        if (name === 'HorizontalRule') {
          if (lineTouched(node.from)) return
          items.push(Decoration.replace({ widget: new RuleWidget() }).range(node.from, node.to))
          return false
        }

        return
      }
    })
  }

  items.sort((a, b) => a.from - b.from || a.to - b.to)
  return Decoration.set(items, true)
}

function codeWidgetFor(state: EditorState, from: number, to: number): CodeBlockWidget {
  const doc = state.doc
  const first = doc.lineAt(from).from
  const last = doc.lineAt(to).to
  const lines = doc.sliceString(first, last).split('\n')
  const fence = (lines[0] ?? '').trim()
  const lang = fence.replace(/^[`~]+/, '').trim()
  const closes = lines.length > 1 && (lines[lines.length - 1] ?? '').trim().startsWith(fence.slice(0, 3))
  return new CodeBlockWidget(lines.slice(1, closes ? -1 : undefined).join('\n'), lang, first)
}

/**
 * 块级替换（表格、围栏代码）必须来自 StateField，ViewPlugin 不能提供 block decoration。
 */
function buildBlocks(state: EditorState): DecorationSet {
  const doc = state.doc
  const items: Range<Decoration>[] = []
  const ranges = state.field(previewSelection, false)?.ranges ?? state.selection.ranges.filter((range) => range.empty)
  const touches = (from: number, to: number): boolean =>
    ranges.some((range) => range.from <= to && range.to >= from)

  syntaxTree(state).iterate({
    from: 0,
    to: doc.length,
    enter: (node) => {
      if (node.name === 'DisplayMath') {
        if (!ranges.some((range) => range.from < node.to && range.to > node.from)) {
          const math = readMath(doc.sliceString(node.from, node.to))
          if (math) items.push(Decoration.replace({ block: true, widget: new MathWidget(math.expression, true, node.from) }).range(node.from, node.to))
        }
        return false
      }
      if (node.name !== 'FencedCode' && node.name !== 'Table') return
      if (!touches(node.from, node.to)) {
        const first = doc.lineAt(node.from).from
        const last = doc.lineAt(node.to).to
        const widget =
          node.name === 'FencedCode'
            ? codeWidgetFor(state, node.from, node.to)
            : new TableWidget(doc.sliceString(first, last), first)
        items.push(Decoration.replace({ block: true, widget }).range(first, last))
      }
      return false
    }
  })

  return Decoration.set(items, true)
}

export const blockPreviews = StateField.define<DecorationSet>({
  create(state) {
    return buildBlocks(state)
  },
  update(value, tr) {
    if (tr.docChanged || (tr.selection && !tr.state.field(previewSelection, false)) ||
        tr.effects.some((effect) => effect.is(holdPreview))) return buildBlocks(tr.state)
    return value
  },
  provide: (field) => EditorView.decorations.from(field)
})

export const livePreview = ViewPlugin.fromClass(  class {
    decorations: DecorationSet

    constructor(view: EditorView) {
      this.decorations = build(view)
    }

    update(update: ViewUpdate): void {
      if (update.docChanged || update.selectionSet || update.viewportChanged || update.focusChanged ||
          update.transactions.some((transaction) => transaction.effects.some((effect) => effect.is(holdPreview)))) {
        this.decorations = build(update.view)
      }
    }
  },
  {
    decorations: (value) => value.decorations
  }
)

export const pageMeshMarkdown = markdown({ extensions: [GFM, {
  defineNodes: ['InlineMath', 'DisplayMath'],
  parseInline: [{
    name: 'Math', before: 'Escape',
    parse(cx, next, pos) {
      if (next !== 36 && next !== 92) return -1
      const math = readMath(cx.text, pos - cx.offset)
      if (!math) return -1
      const end = cx.offset + math.end
      const standalone = math.display && !cx.slice(cx.offset, pos).split('\n').at(-1)?.trim() &&
        !cx.slice(end, cx.end).split('\n')[0]?.trim()
      if (!standalone && math.expression.includes('\n')) return -1
      return cx.addElement(cx.elt(standalone ? 'DisplayMath' : 'InlineMath', pos, end))
    }
  }]
}] })
