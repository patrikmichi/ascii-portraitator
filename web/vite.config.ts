import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { offline } from './src/editor/offline/plugin'

export default defineConfig({
  plugins: [
    react(),
    // Memoizes by what is read, so that a drag renders its own row and not the editor around it.
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    offline(new URL('./src/editor/offline/sw.js', import.meta.url)),
    {
      // Emptying the output folder removes the tracked file that lets the Go binary build without a web build.
      name: 'keep-embed-placeholder',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: '.gitkeep', source: '' })
      },
    },
  ],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // The preview gateway looks for the server on the IPv4 loopback address.
  server: { host: '127.0.0.1' },
  // Imported only by the model worker and by an animated export, so the dev server would find them late and reload for them.
  optimizeDeps: { include: ['onnxruntime-web/jspi', 'onnxruntime-web/wasm', 'mediabunny', 'gifenc'] },
  build: {
    outDir: '../internal/webui/dist',
    emptyOutDir: true,
    rolldownOptions: { input: ['index.html', 'headless.html'] },
  },
})
