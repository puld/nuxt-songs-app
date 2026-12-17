/**
 * Кладёт собранный редактор в локальный клон репозитория GitHub Pages как
 * `index.html`: `npm run chord-editor:publish [-- путь/к/клону]`.
 *
 * Редактор публикуется отдельным репозиторием, а не рядом с песенником: у
 * песенника на Pages работает service worker со своим navigateFallback, и
 * чужая страница под его адресом могла бы задеть приложение.
 *
 * Скрипт ничего не делает с git — коммит и пуш остаются за человеком.
 * Клон по умолчанию — `../songs-chord-editor` рядом с этим репозиторием.
 */
import { copyFileSync, existsSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '..', '..')
const built = join(repoRoot, 'dist', 'chord-editor', 'chord-editor.html')
const target = resolve(process.argv[2] || join(repoRoot, '..', 'songs-chord-editor'))

function fail(message) {
  console.error(message)
  process.exit(1)
}

if (!existsSync(built)) fail(`No build at ${built}: run npm run chord-editor:build first`)
if (!existsSync(join(target, '.git'))) {
  fail(`${target} is not a git clone. Clone the Pages repository there or pass its path:\n  npm run chord-editor:publish -- /path/to/clone`)
}

const dest = join(target, 'index.html')
copyFileSync(built, dest)
console.log(`Copied ${(statSync(dest).size / 1024).toFixed(1)} kB → ${dest}`)
console.log('Next: review, commit and push in that clone yourself.')
