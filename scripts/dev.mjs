#!/usr/bin/env node
/**
 * 开发启动器：把 --user-data-dir 直接传给 Electron。
 *
 * 某些 Windows 环境对 %APPDATA% 的写入受限（Chromium GPU cache/crashpad 在
 * app 代码执行前就会失败），因此开发/预览默认使用工作区内的 .appdata。
 * 可用 PAGEMESH_USER_DATA 覆盖；用 PAGEMESH_EXTRA_ARGS（空格分隔）追加 Electron 参数。
 */
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const dataDir = process.env.PAGEMESH_USER_DATA?.trim() || join(root, '.appdata')
mkdirSync(dataDir, { recursive: true })

const command = process.argv[2] === 'preview' ? 'preview' : 'dev'
const extras = (process.env.PAGEMESH_EXTRA_ARGS ?? '')
  .split(' ')
  .map((item) => item.trim())
  .filter(Boolean)

// 这台 Windows 环境的 Chromium sandbox 初始化会失败（0x80000003）。
// 开发时默认关闭沙箱；设置 PAGEMESH_NO_SANDBOX=0 可恢复。
const disableSandbox = process.env.PAGEMESH_NO_SANDBOX !== '0'
const args = [
  `--user-data-dir=${dataDir}`,
  ...(disableSandbox ? ['--no-sandbox'] : []),
  ...extras
]
const bin = join(root, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js')

console.log(`[dev] userData: ${dataDir}`)
if (extras.length) console.log(`[dev] extra electron args: ${extras.join(' ')}`)

const child = spawn(process.execPath, [bin, command, '--', ...args], {
  cwd: root,
  stdio: 'inherit',
  env: process.env
})

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal)
  else process.exit(code ?? 0)
})
