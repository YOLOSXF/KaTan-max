import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

// Resolve the same Vue/browser entrypoints as the app, without writing a bundle.
export async function loadFrontend(entry) {
  const result = await build({
    entryPoints: [fileURLToPath(new URL('../frontend/' + entry, import.meta.url))],
    write: false, bundle: true, format: 'esm', platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64'))
}
