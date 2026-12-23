import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    react(),
    {
      // Emptying the output folder removes the tracked file that lets the Go binary build without a web build.
      name: 'keep-embed-placeholder',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: '.gitkeep', source: '' })
      },
    },
  ],
  // The preview gateway looks for servers on IPv4 only.
  server: { host: '127.0.0.1' },
  // Only the model worker imports these, which the dev server would otherwise find late and reload for.
  optimizeDeps: { include: ['onnxruntime-web/jspi', 'onnxruntime-web/wasm'] },
  build: {
    outDir: '../internal/webui/dist',
    emptyOutDir: true,
    rolldownOptions: { input: ['index.html', 'headless.html'] },
  },
})
