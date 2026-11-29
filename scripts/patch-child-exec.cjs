/**
 * 沙箱/受限 Windows 环境下的 Vite 兼容垫片。
 *
 * Vite 在 Windows 上会执行 `net use` 探测网络驱动器；本工具运行环境禁止
 * 子进程管道（EPERM），因此这里把该探测替换为空结果。
 * 仅在构建/开发进程内生效，不影响应用运行时。
 */
const childProcess = require('node:child_process')

const originalExec = childProcess.exec

childProcess.exec = function exec(command, ...rest) {
  if (typeof command === 'string' && command.trim().toLowerCase() === 'net use') {
    const callback = rest.find((arg) => typeof arg === 'function')
    if (callback) process.nextTick(() => callback(null, '', ''))
    return {
      on() {},
      kill() {},
      stdin: null,
      stdout: null,
      stderr: null
    }
  }
  return originalExec.call(this, command, ...rest)
}
