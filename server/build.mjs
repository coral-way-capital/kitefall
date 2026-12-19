import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { writeFile, rename } from 'node:fs/promises'

// Ship the browser's actual scoring and physics with the server. Node never
// reads a rider's browser records, and a heat must not write global state.
const root = fileURLToPath(new URL('../', import.meta.url))
const result = await build({
  stdin: {
    contents: [
      "export { Run, positionOrder } from './src/online/run'",
      "export { protocolVersion, sheetStep } from './server/protocol'",
      "export { fps } from './src/film'",
      "export { spots, modes, gearKeys, spotKeys } from './src/catalog'",
    ].join('\n'),
    resolveDir: root,
    loader: 'ts',
  },
  platform: 'node', target: 'node22', format: 'esm',
  bundle: true, write: false, external: ['three'], metafile: true,
  // Course.attach() alone needs the canvas and WebGL view. Its method is
  // still reachable on the class, so normal tree shaking retains Three.js.
  plugins: [{
    name: 'headless-course',
    setup(builder) {
      builder.onResolve({ filter: /^\.\/cross\/view$/ }, () => ({ path: 'course', namespace: 'headless' }))
      builder.onLoad({ filter: /.*/, namespace: 'headless' }, () => ({
        contents: 'export class CourseView { constructor() { throw Error("A server cannot attach a course view") } }',
      }))
    },
  }],
})
if (Object.values(result.metafile.outputs).some(output => output.imports.length)) {
  throw new Error('The headless gameplay module has a new runtime dependency')
}
const target = new URL('game.bundle.mjs', import.meta.url)
const temp = new URL('game.bundle.mjs.' + process.pid, import.meta.url)
await writeFile(temp, result.outputFiles[0].contents)
await rename(temp, target)
