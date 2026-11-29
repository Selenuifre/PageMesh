import { getLanguage, systemMessage, t } from './language'
import type { ApiError, Result } from '@shared/api'

export class ApiCallError extends Error {
  readonly code: string
  constructor(error: ApiError) {
    super(error.message)
    this.name = 'ApiCallError'
    this.code = error.code
  }
}

export async function unwrap<T>(promise: Promise<Result<T>>): Promise<T> {
  const result = await promise
  if (!result.ok) throw new ApiCallError(result.error)
  return result.data
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return systemMessage(error.message)
  return String(error)
}

export function formatTime(ts: number | null | undefined): string {
  if (!ts) return '—'
  return new Intl.DateTimeFormat(getLanguage(), {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(ts))
}

export function formatDate(ts: number | null | undefined): string {
  if (!ts) return t("尚未打开")
  return new Intl.DateTimeFormat(getLanguage(), {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(ts))
}

export function debounce<T extends (...args: never[]) => void>(fn: T, delay: number): {
  call: (...args: Parameters<T>) => void
  flush: () => void
  cancel: () => void
} {
  let timer: number | undefined
  let lastArgs: Parameters<T> | null = null
  return {
    call(...args: Parameters<T>) {
      lastArgs = args
      if (timer !== undefined) window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        timer = undefined
        if (lastArgs) fn(...lastArgs)
      }, delay)
    },
    flush() {
      if (timer !== undefined) {
        window.clearTimeout(timer)
        timer = undefined
      }
      if (lastArgs) {
        fn(...lastArgs)
        lastArgs = null
      }
    },
    cancel() {
      if (timer !== undefined) window.clearTimeout(timer)
      timer = undefined
      lastArgs = null
    }
  }
}
