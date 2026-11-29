import katex from 'katex'

const delimiters = [
  { open: '\\[', close: '\\]', display: true },
  { open: '$$', close: '$$', display: true },
  { open: '\\(', close: '\\)', display: false },
  { open: '$', close: '$', display: false }
] as const

export function readMath(text: string, from = 0): { expression: string; display: boolean; end: number } | undefined {
  const pair = delimiters.find(({ open }) => text.startsWith(open, from))
  if (!pair) return
  const start = from + pair.open.length
  if (pair.open === '$' && /\s/.test(text[start] ?? ' ')) return
  for (let end = text.indexOf(pair.close, start); end !== -1; end = text.indexOf(pair.close, end + pair.close.length)) {
    let backslashes = 0
    while (text[end - backslashes - 1] === '\\') backslashes += 1
    if (backslashes % 2) continue
    const expression = text.slice(start, end)
    if (!expression.trim() || expression.length > 8000 || (!pair.display && expression.includes('\n'))) return
    if (pair.open === '$' && (/\s$/.test(expression) || /\d/.test(text[end + 1] ?? '') || text[end + 1] === '$')) return
    return { expression, display: pair.display, end: end + pair.close.length }
  }
}

export function renderMath(node: HTMLElement, expression: string, displayMode: boolean): void {
  katex.render(expression.trim(), node, {
    output: 'mathml', displayMode, trust: false, throwOnError: false, maxExpand: 500, maxSize: 40
  })
}
