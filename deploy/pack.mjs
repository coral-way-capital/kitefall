import { createHash } from 'node:crypto'
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// Use an explicit allowlist. Never copy a .git directory, a database, an
// environment file or a development dependency into the runtime archive.
const root = fileURLToPath(new URL('..',import.meta.url))
const build = resolve(root,process.env.DIST_DIR || 'dist')
const stage = join(root,'.stage')
mkdirSync(stage,{recursive:true})
const out = mkdtempSync(join(stage,'release-'))
const base = join(out,'kitefall')
function bundle(src,path) {
  if (!lstatSync(src).isFile()) throw new Error('Expected a regular file for ' + path)
  const file = join(base,path)
  mkdirSync(dirname(file),{recursive:true})
  copyFileSync(src,file)
}
for (const p of ['index.html','poster.webp','kitefall-sw.js','manifest.webmanifest',
  'apple-touch-icon.png','icon-192.png','icon-512.png','icon-maskable-512.png']) {
  bundle(join(build,p),'dist/'+p)
}
for (const f of ['arena','boards','index','play','game.bundle']) {
  const p = 'server/'+f+'.mjs'
  bundle(join(root,p),p)
}
for (const p of ['deploy/kitefall.service','deploy/route.caddy','deploy/site.caddy']) bundle(join(root,p),p)
const ws = 'node_modules/ws/'
for (const f of ['index.js','wrapper.mjs','LICENSE','package.json',
  ...readdirSync(join(root,ws,'lib')).filter(n => /^[a-z-]+\.js$/.test(n)).map(n=>'lib/'+n)]) {
  bundle(join(root,ws,f),ws+f)
}
const archive = join(out,'kitefall-server.tar.gz')
execFileSync('tar',['--sort=name','--mtime=@0','--owner=0','--group=0','--numeric-owner','--mode=u+rwX,go+rX,go-w',
  '-czf',archive,'-C',base,'.'])
const hash = createHash('sha256').update(readFileSync(archive)).digest('hex')
writeFileSync(archive+'.sha256',hash+'  kitefall-server.tar.gz\n')
console.log(archive)
console.log('SHA256 '+hash)
