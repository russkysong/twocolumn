import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { copyFileSync, createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = dirname(fileURLToPath(import.meta.url))
const APP_FILE = '▶ Open Two Column.html'
const pdfjsRoot = join(repoRoot, 'node_modules/pdfjs-dist')

function servePdfjsDir(absDir: string) {
  const root = resolve(absDir)
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const rel = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/').replace(/^\/+/, '')
    const file = resolve(root, rel)
    if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) {
      next()
      return
    }
    const ext = extname(file)
    res.setHeader(
      'Content-Type',
      ext === '.bcmap' ? 'application/octet-stream' : ext === '.ttf' ? 'font/ttf' : 'application/octet-stream',
    )
    createReadStream(file).pipe(res)
  }
}

export default defineConfig({
  base: './',
  // Shown in the app, so a saved copy can tell its age.
  define: { __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)) },
  plugins: [
    svelte(),
    {
      // Inlined so the single file keeps its icon offline.
      name: 'favicon',
      transformIndexHtml: () => [{
        tag: 'link',
        attrs: {
          rel: 'icon',
          type: 'image/svg+xml',
          href: `data:image/svg+xml,${encodeURIComponent(readFileSync(join(repoRoot, 'src/icon.svg'), 'utf8').trim())}`,
        },
        injectTo: 'head' as const,
      }],
    },
    viteSingleFile(),
    {
      name: 'copy-app-file',
      apply: 'build',
      closeBundle() {
        copyFileSync(join(repoRoot, 'dist/index.html'), join(repoRoot, APP_FILE))
      },
    },
    {
      name: 'pdfjs-cmaps',
      configureServer(server) {
        server.middlewares.use('/cmaps', servePdfjsDir(join(pdfjsRoot, 'cmaps')))
        server.middlewares.use('/standard_fonts', servePdfjsDir(join(pdfjsRoot, 'standard_fonts')))
      },
    },
  ],
  server: {
    port: 23187,
    strictPort: true,
    proxy: {
      '/api': { target: 'https://twocolumn.russkysong.com', changeOrigin: true },
    },
  },
})
