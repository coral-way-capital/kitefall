import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// Change the link-preview URL with its artwork even when an edge keeps
// the previous poster cached longer than the game HTML.
const previewId = createHash('sha256').update(readFileSync(new URL('public/poster.webp', import.meta.url)))
  .digest('hex').slice(0, 12)

// Keep license texts with the redistributed libraries and fonts even when
// the player only has the one-file offline edition.
const notices = ['three', 'uqr', '@fontsource/anton', '@fontsource-variable/inter', '@fontsource-variable/archivo'].map(pkg => {
  const file = new URL(`node_modules/${pkg}/LICENSE`, import.meta.url)
  return pkg + '\n\n' + readFileSync(file, 'utf8').trim()
}).join('\n\n')

export default defineConfig({
  base: './',
  server: {
    proxy: { '/ws': { target: 'http://127.0.0.1:3000', ws: true } },
  },
  plugins: [{
    name: 'version-link-preview',
    transformIndexHtml(html) {
      return html.replace('/poster.webp"', '/poster.webp?v=' + previewId + '"')
    },
  }, {
    name: 'third-party-notices',
    transformIndexHtml() {
      return [{
        tag: 'template',
        attrs: { id: 'third-party-notices' },
        children: notices.replaceAll('&', '&amp;').replaceAll('<', '&lt;'),
        injectTo: 'body',
      }]
    },
  }, viteSingleFile(), {
    name: 'kitefall-offline',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        // Run after inlining. The installed copy is byte-for-byte the single
        // HTML edition, with no asset dependencies for gameplay.
        const page = bundle['index.html']
        if (page?.type !== 'asset' || typeof page.source !== 'string') throw new Error('No inline game')
        const worker = readFileSync(new URL('src/mobile/worker.js', import.meta.url), 'utf8')
        const integrity = (bytes: string | Buffer) => 'sha256-' + createHash('sha256').update(bytes).digest('base64')
        const extras = ['manifest.webmanifest', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png']
        const assets = Object.fromEntries(extras.map(file =>
          [file, integrity(readFileSync(new URL('public/' + file, import.meta.url)))]))
        const release = createHash('sha256').update(page.source).update(worker)
          .update(JSON.stringify(assets)).digest('hex').slice(0, 24)
        page.source = page.source.replace('<head>', '<head>\n    <meta name="kitefall-release" content="' + release + '" />')
        const files = { './': integrity(page.source), ...assets }
        this.emitFile({
          type: 'asset', fileName: 'kitefall-sw.js',
          source: "const release = '" + release + "'\nconst files = " + JSON.stringify(files) + '\n' + worker,
        })
      },
    },
  }],
  build: { target: 'es2022' },
})
