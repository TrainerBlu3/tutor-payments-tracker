import react from '@vitejs/plugin-react'
import { defineConfig, normalizePath, type Plugin } from 'vite'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

// Check emitted chunks, not just direct source imports: shared chunks must not bring a live client into training.
const trainingIsolation: Plugin = {
  name: 'verify-training-isolation',
  transformIndexHtml: { order: 'post', handler(html, context) {
    // The dev refresh preamble needs inline scripts; shipped training does not.
    if (context.bundle && context.filename.endsWith('training.html')) return html.replace("script-src 'self' 'unsafe-inline'", "script-src 'self'")
  } },
  generateBundle(_options, bundle) {
    const entry = Object.values(bundle).find((output) => output.type === 'chunk' && output.isEntry && output.name === 'training')
    if (!entry || entry.type !== 'chunk') this.error('Training entry is missing from the build.')
    const visited = new Set<string>()
    const check = (file: string) => {
      if (visited.has(file)) return
      visited.add(file)
      const chunk = bundle[file]
      if (!chunk || chunk.type !== 'chunk') return
      for (const id of Object.keys(chunk.modules)) {
        if (/@supabase|src\/lib\/(supabase|terms|messages)|dev\/guideDemoSupabase|src\/payments\//i.test(normalizePath(id))) {
          this.error(`Unsafe dependency in the training build: ${id}`)
        }
      }
      ;[...chunk.imports, ...chunk.dynamicImports].forEach(check)
    }
    check(entry.fileName)
  },
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  // Both pages share one prebundle. Late discovery could otherwise reload a running guide or mix React instances.
  optimizeDeps: { entries: ['index.html', 'training.html'], include: [
    'react', 'react-dom/client', '@mantine/core', '@mantine/hooks', '@mantine/dates', '@mantine/notifications', 'read-excel-file/browser',
  ] },
  server: { watch: { ignored: ['**/test-results/**', '**/playwright-report/**', '**/dist/**', '**/dist-guide-demo/**'] } },
  build: { rolldownOptions: { input: {
    main: fileURLToPath(new URL('./index.html', import.meta.url)),
    training: fileURLToPath(new URL('./training.html', import.meta.url)),
  } } },
  plugins: [react(), trainingIsolation, ...(mode === 'guide-demo' ? [{
    name: 'local-guide-demo-client',
    enforce: 'pre' as const,
    // Resolve the actual file, including indirect ./supabase.ts imports from lib/terms.tsx.
    resolveId(source: string, importer?: string) {
      if (importer && source.startsWith('.') && normalizePath(resolve(dirname(importer), source))
        === normalizePath(fileURLToPath(new URL('./src/lib/supabase.ts', import.meta.url)))) {
        return fileURLToPath(new URL('./dev/guideDemoSupabase.ts', import.meta.url))
      }
    },
  }] : [])],
}))
