import { isHttpUrl } from './web'

/**
 * 凭据的作用域只到 origin（scheme + host + port）。
 * 不把 path/query 纳入匹配，避免同一站点不同文章各存一份；
 * 也不放宽到父域，避免把密码填到仿冒子域。
 */
export function normalizeVaultOrigin(raw: string): string {
  const value = raw.trim()
  if (!isHttpUrl(value)) throw new Error('请输入完整的 http(s) 网址')
  const parsed = new URL(value)
  if (parsed.username || parsed.password) throw new Error('网址不能包含账号密码')
  return parsed.origin
}

export function originHost(origin: string): string {
  try {
    return new URL(origin).host
  } catch {
    return origin
  }
}

export function originSite(origin: string, site?: string): string {
  const trimmed = site?.trim()
  if (trimmed) return trimmed.slice(0, 120)
  return originHost(origin).replace(/^www\./, '')
}
