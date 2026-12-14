/**
 * Сборка редактора аккордов в ОДИН html-файл: `npm run chord-editor:build`
 * → `dist/chord-editor/chord-editor.html`.
 *
 * Один файл — потому что его пересылают человеку, который откроет его двойным
 * кликом: страница, открытая с диска, не подгрузит соседние `.js` модульными
 * скриптами. Своя маленькая вставка вместо `vite-plugin-singlefile`: нужно
 * ровно одно действие, и зависимость ради него лишняя.
 */
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const outDir = fileURLToPath(new URL('../../dist/chord-editor', import.meta.url))

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Вкладывает собранные JS и CSS прямо в html и удаляет их как отдельные файлы. */
function inlineIntoHtml() {
  return {
    name: 'inline-into-html',
    enforce: 'post',
    generateBundle(_, bundle) {
      const html = Object.values(bundle).find((f) => f.fileName.endsWith('.html'))
      if (!html) return
      let source = String(html.source)
      for (const [name, file] of Object.entries(bundle)) {
        if (file === html) continue
        if (file.type === 'chunk' && name.endsWith('.js')) {
          const tag = new RegExp(`<script[^>]*src="[^"]*${escapeRe(name)}"[^>]*></script>`)
          const code = file.code.replace(/<\/script/g, '<\\/script')
          source = source.replace(tag, () => `<script type="module">${code}</script>`)
          delete bundle[name]
        } else if (file.type === 'asset' && name.endsWith('.css')) {
          const tag = new RegExp(`<link[^>]*href="[^"]*${escapeRe(name)}"[^>]*>`)
          source = source.replace(tag, () => `<style>${String(file.source)}</style>`)
          delete bundle[name]
        }
      }
      html.source = source
    },
  }
}

export default defineConfig({
  root,
  base: './',
  plugins: [vue(), inlineIntoHtml()],
  build: {
    outDir,
    emptyOutDir: true,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    cssCodeSplit: false,
    modulePreload: false,
    rollupOptions: {
      input: fileURLToPath(new URL('chord-editor.html', import.meta.url)),
      output: { inlineDynamicImports: true },
    },
  },
  server: { port: 3100 },
})
