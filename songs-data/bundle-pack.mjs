#!/usr/bin/env node
/**
 * Упаковка песен в один файл для редактора аккордов.
 *
 * Использование:
 *   npm run songs:pack                        # → tmp/songs-bundle.txt, аккорды сняты
 *   npm run songs:pack -- путь/к/файлу.txt
 *   npm run songs:pack -- --keep-chords       # оставить разметку аккордов
 *   npm run songs:pack -- --allow-dirty       # упаковать, хотя песни не закоммичены
 *
 * Формат бандла и мерж — `lib/songsBundle.js`, обратная операция —
 * `npm run songs:merge`.
 *
 * Незакоммиченные правки песен блокируют упаковку: в шапку пишется коммит
 * `base`, и мерж сверяет с ним текст помощника. Упакованный текст, которого
 * нет ни в одном коммите, превратил бы каждую правленую песню в ложное
 * «помощник испортил текст».
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { packBundle } from '../lib/songsBundle.js'

const require = createRequire(import.meta.url)
const { readVersion } = require('./version.js')

const DATA_DIR = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(DATA_DIR, '..')
const SONGS_DIR = join(DATA_DIR, 'songs')

const args = process.argv.slice(2)
const keepChords = args.includes('--keep-chords')
const allowDirty = args.includes('--allow-dirty')
const out = resolve(args.find((a) => !a.startsWith('--')) || join(ROOT, 'tmp', 'songs-bundle.txt'))

const git = (...gitArgs) => execFileSync('git', gitArgs, { cwd: ROOT, encoding: 'utf8' }).trim()

const base = git('rev-parse', '--short', 'HEAD')
const dirty = git('status', '--porcelain', '--', relative(ROOT, SONGS_DIR)) !== ''
if (dirty && !allowDirty) {
  console.error('В songs-data/songs/ есть незакоммиченные правки.')
  console.error('Мерж сверяет текст с коммитом упаковки — закоммитьте их или передайте --allow-dirty.')
  process.exit(1)
}

const { version: songsVersion, error } = readVersion(DATA_DIR)
if (error) {
  console.error(error)
  process.exit(1)
}

const songs = readdirSync(SONGS_DIR)
  .filter((f) => f.endsWith('.txt'))
  .sort()
  .map((name) => ({ name, text: readFileSync(join(SONGS_DIR, name), 'utf8') }))

mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, packBundle(songs, { base, songsVersion, dirty, stripChords: !keepChords }))

console.log(`Упаковано песен: ${songs.length} → ${relative(process.cwd(), out)}`)
console.log(`Коммит: ${base}${dirty ? ' (с незакоммиченными правками — мерж не сможет сверить правленые песни)' : ''}`)
console.log(keepChords ? 'Аккорды оставлены.' : 'Аккорды сняты — разметка с чистого листа.')
