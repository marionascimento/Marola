import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import { resolve } from 'node:path'

// main and preload externalize dependencies by default, so the native sherpa-onnx addon is loaded from
// node_modules instead of going into the bundle.
export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
          // utilityProcess that runs sherpa-onnx (see src/main/transcription/worker.ts)
          'transcription-worker': resolve(__dirname, 'src/main/transcription/worker.ts'),
          // MCP server for Claude Code and other agents, run by the system's Node (see src/mcp/server.ts)
          mcp: resolve(__dirname, 'src/mcp/server.ts')
        }
      }
    }
  },
  preload: {},
  renderer: {
    plugins: [react(), tailwindcss()]
  }
})
