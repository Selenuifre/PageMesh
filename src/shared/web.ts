import type { EmbedProvider, WebMode } from './types'

export interface WebUrlInfo {
  url: string
  host: string
  site: string
  publisher: boolean
  provider?: EmbedProvider
  embedUrl?: string
  titleHint: string
  mode: 'embed' | WebMode
}

export const PUBLISHER_HOSTS = [
  'washingtonpost.com',
  'nytimes.com',
  'cn.nytimes.com',
  'economist.com',
  'theinitium.com',
  'wsj.com',
  'ft.com',
  'newyorker.com',
  'theatlantic.com',
  'bloomberg.com',
  'reuters.com',
  'apnews.com',
  'bbc.com',
  'bbc.co.uk',
  'theguardian.com',
  'lemonde.fr',
  'spiegel.de',
  'caixin.com',
  'jiemian.com',
  'thepaper.cn',
  'infzm.com'
] as const

const SITE_NAMES: Record<string, string> = {
  'washingtonpost.com': 'The Washington Post',
  'nytimes.com': 'The New York Times',
  'cn.nytimes.com': '纽约时报中文网',
  'economist.com': 'The Economist',
  'theinitium.com': '端传媒',
  'wsj.com': 'The Wall Street Journal',
  'ft.com': 'Financial Times',
  'newyorker.com': 'The New Yorker',
  'theatlantic.com': 'The Atlantic',
  'bloomberg.com': 'Bloomberg',
  'reuters.com': 'Reuters',
  'apnews.com': 'AP News',
  'bbc.com': 'BBC',
  'bbc.co.uk': 'BBC',
  'theguardian.com': 'The Guardian',
  'lemonde.fr': 'Le Monde',
  'spiegel.de': 'Der Spiegel',
  'caixin.com': '财新',
  'jiemian.com': '界面新闻',
  'thepaper.cn': '澎湃新闻',
  'infzm.com': '南方周末'
}

function bareHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, '')
}

function matchHost(host: string, hosts: readonly string[]): boolean {
  return hosts.some((item) => host === item || host.endsWith(`.${item}`))
}

export function isPublisherUrl(raw: string): boolean {
  const parsed = URL.parse(raw)
  return Boolean(
    parsed &&
    (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
    matchHost(parsed.hostname, PUBLISHER_HOSTS)
  )
}

function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function pathHint(url: URL): string {
  const segments = url.pathname.split('/').filter(Boolean)
  const last = segments.at(-1) ?? ''
  const base = decodeSegment(last).replace(/\.[^.]+$/, '')
  return base.replace(/[-_]+/g, ' ').trim()
}

function youtubeId(url: URL): string | null {
  const host = bareHost(url.hostname)
  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0] ?? ''
    return /^[A-Za-z0-9_-]{6,}$/.test(id) ? id : null
  }
  const value = url.searchParams.get('v')
  if (value && /^[A-Za-z0-9_-]{6,}$/.test(value)) return value
  const match = /\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{6,})/.exec(url.pathname)
  return match?.[1] ?? null
}

function vimeoId(url: URL): string | null {
  const match = /^\/(\d+)/.exec(url.pathname)
  return match?.[1] ?? null
}

function bilibiliId(url: URL): string | null {
  const match = /\/video\/(BV[0-9A-Za-z]+)/.exec(url.pathname)
  if (match?.[1]) return match[1]
  const aid = url.searchParams.get('aid')
  return aid && /^\d+$/.test(aid) ? `av${aid}` : null
}

export function parseWebUrl(raw: string, override?: WebMode): WebUrlInfo {
  if (!isHttpUrl(raw)) throw new Error('只支持 http(s) 网页')
  const parsed = new URL(raw)
  const host = bareHost(parsed.hostname)
  const site = SITE_NAMES[host] ?? host
  const publisher = matchHost(host, PUBLISHER_HOSTS)
  if (override === 'browser')
    return { url: parsed.href, host, site, publisher, titleHint: pathHint(parsed) || site, mode: 'browser' }

  if (matchHost(host, ['youtube.com', 'youtu.be'])) {
    const id = youtubeId(parsed)
    if (id) {
      return {
        url: parsed.toString(),
        host,
        site: 'YouTube',
        publisher: false,
        provider: 'youtube',
        embedUrl: `https://www.youtube.com/embed/${id}?rel=0`,
        titleHint: `YouTube · ${id}`,
        mode: override === 'bookmark' ? 'bookmark' : 'embed'
      }
    }
  }

  if (matchHost(host, ['bilibili.com', 'b23.tv'])) {
    const id = bilibiliId(parsed)
    if (id) {
      const embed = id.startsWith('BV')
        ? `https://player.bilibili.com/player.html?bvid=${id}&page=1&high_quality=1&danmaku=0`
        : `https://player.bilibili.com/player.html?aid=${id.slice(2)}&page=1&high_quality=1&danmaku=0`
      return {
        url: parsed.toString(),
        host,
        site: '哔哩哔哩',
        publisher: false,
        provider: 'bilibili',
        embedUrl: embed,
        titleHint: `Bilibili · ${id}`,
        mode: override === 'bookmark' ? 'bookmark' : 'embed'
      }
    }
  }

  if (matchHost(host, ['vimeo.com'])) {
    const id = vimeoId(parsed)
    if (id) {
      return {
        url: parsed.toString(),
        host,
        site: 'Vimeo',
        publisher: false,
        provider: 'vimeo',
        embedUrl: `https://player.vimeo.com/video/${id}`,
        titleHint: `Vimeo · ${id}`,
        mode: override === 'bookmark' ? 'bookmark' : 'embed'
      }
    }
  }

  const hint = pathHint(parsed) || site
  return {
    url: parsed.toString(),
    host,
    site,
    publisher,
    titleHint: hint,
    mode: override ?? (publisher ? 'live' : 'bookmark')
  }
}

export function isHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}
