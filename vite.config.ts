import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// Keep license texts with the redistributed libraries and fonts even when
// the player only has the one-file offline edition.
const notices = ['three', '@fontsource/anton', '@fontsource-variable/inter', '@fontsource-variable/archivo'].map(pkg => {
  const file = new URL(`node_modules/${pkg}/LICENSE`, import.meta.url)
  return pkg + '\n\n' + readFileSync(file, 'utf8').trim()
}).join('\n\n')

export default defineConfig({
  base: './',
  server: {
    proxy: { '/ws': { target: 'http://127.0.0.1:3000', ws: true } },
  },
  plugins: [{
    name: 'third-party-notices',
    transformIndexHtml() {
      return [{
        tag: 'template',
        attrs: { id: 'third-party-notices' },
        children: notices.replaceAll('&', '&amp;').replaceAll('<', '&lt;'),
        injectTo: 'body',
      }]
    },
  }, viteSingleFile()],
  build: { target: 'es2022' },
})
