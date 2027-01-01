import { defineConfig, type Plugin } from 'vite'

/** Folds the script and styles into index.html, so the site is one file that also works offline. */
const oneFile = (): Plugin => ({
  name: 'one-file',
  enforce: 'post',
  generateBundle(_, bundle) {
    const html = bundle['index.html']
    if (html?.type !== 'asset') return
    let page = String(html.source)
    for (const [file, item] of Object.entries(bundle)) {
      if (item.type === 'chunk') {
        page = page.replace(new RegExp(`<script[^>]*src="[^"]*${file}"[^>]*></script>`), '')
        page = page.replace('</body>', () => `<script type="module">${item.code.replace(/<\/(script)/gi, '<\\/$1')}</script>\n</body>`)
        delete bundle[file]
      } else if (file.endsWith('.css')) {
        page = page.replace(new RegExp(`<link[^>]*href="[^"]*${file}"[^>]*>`), () => `<style>${item.source}</style>`)
        delete bundle[file]
      }
    }
    html.source = page
  },
})
export default defineConfig({ base: './', build: { assetsInlineLimit: 1e9, cssCodeSplit: false, modulePreload: false, target: 'es2022', chunkSizeWarningLimit: 5000 }, plugins: [oneFile()] })
