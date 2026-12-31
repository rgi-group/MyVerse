// Builds the two pages the phone and tablet app carries: the game and the grown-up screen, each as
// one file with its scripts, styles, fonts, star map and pictures inside. The app opens them
// straight from its own storage, where a page may not fetch the files next to it.
import { build } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { fileURLToPath } from 'node:url'
import { cp, mkdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'

const root = path.resolve(fileURLToPath(import.meta.url), '../..')
const out = path.join(root, 'mobile/assets/web'), tmp = path.join(root, 'dist/app')
// These links point at files the app does not carry.
const noLinks = { name: 'no-web-links', transformIndexHtml: (html) => html.replace(/<link rel="(manifest|apple-touch-icon)"[^>]*>\n?/g, '') }

await mkdir(out, { recursive: true })
for (const [page, name] of [['index.html', 'game.html'], ['companion.html', 'companion.html']]) {
  await build({
    root, configFile: false, base: './', publicDir: false, logLevel: 'warn',
    plugins: [viteSingleFile({ removeViteModuleLoader: true }), noLinks],
    assetsInclude: ['**/*.bin'],
    resolve: { alias: ['files', 'host'].map((f) => ({ find: new RegExp(`^(\\.\\.?/)+shared/${f}\\.js$`), replacement: path.join(root, `src/app/${f}.js`) })) },
    build: { outDir: tmp, emptyOutDir: true, chunkSizeWarningLimit: 8000, rollupOptions: { input: path.join(root, page) } },
  })
  await cp(path.join(tmp, page), path.join(out, name))
  console.log(`${name}  ${Math.round((await stat(path.join(out, name))).size / 1024)} kB`)
}
await rm(tmp, { recursive: true })
