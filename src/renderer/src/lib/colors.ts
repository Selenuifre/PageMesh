const CACHE = new Map<string, string>()

export function accentFor(id: string): string {
  const cached = CACHE.get(id)
  if (cached) return cached
  let hash = 2166136261
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  const value = `var(--page-${(Math.abs(hash) % 12) + 1})`
  CACHE.set(id, value)
  return value
}
