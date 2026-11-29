#!/usr/bin/env node
/**
 * 在受限环境里手动安装 Electron 二进制。
 * 正常桌面环境不需要它：`pnpm install` 会执行 electron 的 postinstall。
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

process.env.ELECTRON_MIRROR ??= 'https://registry.npmmirror.com/-/binary/electron/'
process.env.ELECTRON_CACHE ??= join(process.cwd(), '.cache', 'electron')
process.env.LOCALAPPDATA ??= join(process.cwd(), '.cache', 'localappdata')
process.env.APPDATA ??= join(process.cwd(), '.cache', 'appdata')

const require = createRequire(import.meta.url)
const packagePath = require.resolve('electron/package.json')
const installScript = join(dirname(packagePath), 'install.js')

console.log('[electron] mirror', process.env.ELECTRON_MIRROR)
console.log('[electron] cache ', process.env.ELECTRON_CACHE)
await import(pathToFileURL(installScript).href)
