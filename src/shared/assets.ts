export const ASSET_SCHEME = 'pagemesh'

/** 资产库 URL；主进程用同一 scheme 提供带 Range 的只读响应。 */
export function assetUrl(assetId: string): string {
  return `${ASSET_SCHEME}://asset/${assetId}`
}

export function parseAssetId(url: string): string | null {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== `${ASSET_SCHEME}:` || parsed.hostname !== 'asset') return null
    const id = parsed.pathname.replace(/^\/+/, '')
    return id || null
  } catch {
    return null
  }
}
