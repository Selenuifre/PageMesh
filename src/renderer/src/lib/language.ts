import { useSyncExternalStore } from 'react'
import { english } from './en'

export type Language = 'en' | 'zh-CN'
const storageKey = 'pm:language'
const listeners = new Set<() => void>()

export function getLanguage(): Language {
  return localStorage.getItem(storageKey) === 'zh-CN' ? 'zh-CN' : 'en'
}

export function setLanguage(language: Language): void {
  localStorage.setItem(storageKey, language)
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const sync = (event: StorageEvent): void => {
    if (event.key === storageKey || event.key === null) listener()
  }
  window.addEventListener('storage', sync)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', sync)
  }
}

export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, getLanguage)
}

export function t(message: string, ...values: unknown[]): string {
  const text = getLanguage() === 'en' && Object.hasOwn(english, message) ? english[message] ?? message : message
  return values.length ? text.replace(/\{(\d+)\}/g, (token, index: string) => {
    const position = Number(index)
    return position < values.length ? String(values[position] ?? '') : token
  }) : text
}

const messagePatterns = Object.keys(english)
  .filter((key) => key.includes('{0}'))
  .sort((a, b) => b.length - a.length)
  .map((key) => {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{\d+\\\}/g, '([\\s\\S]+?)')
    return { key, pattern: new RegExp(`^${escaped}$`, 'u') }
  })

/** Translate messages from the local backend, retaining interpolated page names and values. */
export function systemMessage(message: string): string {
  if (getLanguage() !== 'en' || !/\p{Script=Han}/u.test(message)) return message
  if (Object.hasOwn(english, message)) return english[message] ?? message
  for (const { key, pattern } of messagePatterns) {
    const match = pattern.exec(message)
    if (match) return t(key, ...match.slice(1))
  }
  return message
}
