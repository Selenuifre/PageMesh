import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

const r = (p: string): string => resolve(process.cwd(), p)
const rendererStartupBudget = 3 * 1024 * 1024

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['zod', 'yauzl', 'yazl', '@xmldom/xmldom', 'pend', 'buffer-crc32'] })],
    build: {
      rollupOptions: {
        input: { index: r('src/main/index.ts'), 'work-io': r('src/main/work-io.ts') },
        output: {
          format: 'cjs',
          entryFileNames: '[name].cjs',
          chunkFileNames: 'chunks/[name]-[hash].cjs'
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: { index: r('src/preload/index.ts') },
        output: {
          format: 'cjs',
          entryFileNames: '[name].cjs'
        }
      }
    }
  },
  renderer: {
    root: r('src/renderer'),
    resolve: {
      alias: {
        '@shared': r('src/shared'),
        '@renderer': r('src/renderer/src')
      }
    },
    plugins: [
      react(),
      {
        name: 'renderer-startup-budget',
        apply: 'build',
        generateBundle(_options, bundle) {
          const visited = new Set<string>()
          const pending = Object.values(bundle).filter((file) => file.type === 'chunk' && file.isEntry)
            .map((file) => file.fileName)
          let bytes = 0
          for (const fileName of pending) {
            if (visited.has(fileName)) continue
            const file = bundle[fileName]
            if (!file || file.type !== 'chunk') continue
            visited.add(fileName)
            bytes += Buffer.byteLength(file.code)
            pending.push(...file.imports)
          }
          if (bytes > rendererStartupBudget) {
            this.error(`Initial renderer JavaScript is ${bytes} bytes. The budget is ${rendererStartupBudget} bytes.`)
          }
        }
      }
    ],
    build: {
      rollupOptions: {
        input: { index: r('src/renderer/index.html') }
      }
    }
  }
})
