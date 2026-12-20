// Bundle styles and scripts into a single portable document for offline/file URLs.
import { build, transform } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
const {
  outputFiles: [app],
} = await build({
  entryPoints: ['src/main.ts'],
  platform: 'browser',
  format: 'iife',
  bundle: true,
  write: false,
  minify: true,
  target: 'es2022',
  charset: 'utf8',
})
const styles = await Promise.all(['ui', 'compare'].map((n) => readFile('src/' + n + '.css', 'utf8')))
const { code: style } = await transform(styles.join('\n'), { loader: 'css', minify: true })
const html = (await readFile('src/index.html', 'utf8'))
  .replace('/*style*/', () => style)
  .replace('/*bundle*/', () => app.text.replace(/<\/script/gi, '<\\/script'))
await mkdir('dist', { recursive: true })
await Promise.all(['dist/index.html', 'autonomous-driving-simulator.html'].map((p) => writeFile(p, html)))
console.log('Built standalone and Pages files (' + Buffer.byteLength(html) + ' bytes each).')
