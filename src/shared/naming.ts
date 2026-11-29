const CONTROL_CHARS = /[\u0000-\u001f\u007f]/
export const NAME_MAX_LENGTH = 64

export interface ValidName {
  name: string
  norm: string
}

export function normalizeName(raw: string): string {
  return raw.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('zh-CN')
}

export function validateName(raw: string): { ok: true; value: ValidName } | { ok: false; message: string } {
  const name = raw.normalize('NFKC').trim().replace(/\s+/g, ' ')
  const length = [...name].length
  if (length === 0) return { ok: false, message: '名称不能为空' }
  if (length > NAME_MAX_LENGTH) return { ok: false, message: `名称不能超过 ${NAME_MAX_LENGTH} 个字符` }
  if (CONTROL_CHARS.test(name)) return { ok: false, message: '名称包含不可见控制字符' }
  if (name === '.' || name === '..') return { ok: false, message: '该名称不可用' }
  return { ok: true, value: { name, norm: normalizeName(name) } }
}

/** 新建页面的默认名称模板，序号从 1 开始。 */
export function defaultPageName(index: number): string {
  return `Untitled Page #${index}`
}

/**
 * 依次探测 Untitled Page #1、#2、#3……返回第一个未被占用的名称。
 * isTaken 接收规范化名称（NFKC + 小写 + 空白折叠），与页面唯一性判定一致。
 */
export function nextPageName(isTaken: (norm: string) => boolean, limit = 10000): string {
  for (let index = 1; index <= limit; index += 1) {
    const candidate = defaultPageName(index)
    const value = validateName(candidate)
    if (value.ok && !isTaken(value.value.norm)) return value.value.name
  }
  // 极端情况：序号区间被占满，退化为时间戳后缀，仍保证唯一性
  return `Untitled Page #${Date.now().toString(36).toUpperCase()}`
}

export const OVERVIEW_PAGE_NAME = '脉络'

export function filenameForExport(name: string, extension: string): string {
  const clean = name.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').replace(/[. ]+$/, '')
  const reserved = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(clean)
  return (reserved ? '_' : '') + (clean || 'PageMesh') + '.' + extension
}

/** 把任意文件名片段折成合法页面名：折叠空白、去掉控制字符、截断到上限。 */
export function fitPageName(raw: string, max = NAME_MAX_LENGTH): string {
  const clean = raw.normalize('NFKC').replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim()
  const chars = [...clean]
  if (chars.length === 0) return '未命名'
  return chars.slice(0, max).join('')
}

/**
 * 在 base 上找一个空闲名称：base、base 2、base 3……
 * 用于导入文件与摘录页，保留来源名字而不是退化成 Untitled Page。
 */
export function uniquePageName(base: string, isTaken: (norm: string) => boolean, limit = 999): string {
  const root = fitPageName(base)
  const first = validateName(root)
  if (first.ok && !isTaken(first.value.norm)) return first.value.name
  for (let index = 2; index <= limit; index += 1) {
    const suffix = ` ${index}`
    const candidate = `${[...root].slice(0, NAME_MAX_LENGTH - suffix.length).join('')}${suffix}`
    const value = validateName(candidate)
    if (value.ok && !isTaken(value.value.norm)) return value.value.name
  }
  return nextPageName(isTaken)
}
