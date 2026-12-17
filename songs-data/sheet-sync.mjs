#!/usr/bin/env node
/**
 * Обмен с Google Таблицей редактора аккордов (см. tools/chord-editor/SYNC.md).
 *
 *   npm run songs:sheet-push   # залить песни (без аккордов)
 *   npm run songs:sheet-pull   # сданные → tmp/songs-sheet.txt
 *   npm run songs:merge -- tmp/songs-sheet.txt   # дальше — обычный мерж
 *
 * `CHORD_SYNC_URL` — адрес веб-приложения Apps Script (…/exec) или мок-сервера,
 * `CHORD_SYNC_KEY` — ключ с ролью admin из листа users. Берутся из окружения,
 * иначе из tools/chord-editor/apps-script/.deploy/sync.env (sync-config.mjs) —
 * не аргументом: ключ не должен оседать в истории команд и в репозитории.
 * Значения не печатаются.
 *
 * push добавляет только песни, которых в таблице ещё нет: уже взятые в работу
 * и сданные не трогаются. Коммит первой заливки запоминается в таблице — по
 * нему мерж сверяет текст и переносит аккорды, если текст правился после.
 *
 * Аккорды в таблице — в немецкой записи (`notation=de` в шапке выгрузки),
 * в английскую их переводит `songs:merge`.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serializeBundle, stripFileChords } from '../lib/songsBundle.js'
import { resolveSyncConfig, readSyncEnvFile, SYNC_ENV_FILE } from './sync-config.mjs'

const DATA_DIR = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(DATA_DIR, '..')
const SONGS_DIR = join(DATA_DIR, 'songs')

const [command, ...rest] = process.argv.slice(2)
if (!['push', 'pull'].includes(command)) {
  console.error('Использование: node songs-data/sheet-sync.mjs push|pull')
  process.exit(1)
}
const config = resolveSyncConfig(process.env, () => readSyncEnvFile(join(ROOT, SYNC_ENV_FILE)))
if (config.error) {
  console.error(config.error)
  process.exit(1)
}
const { url, key } = config

async function call(action, payload = {}) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, key, ...payload }),
    redirect: 'follow',
  })
  const text = await response.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error(`Ответ не JSON (HTTP ${response.status}): ${text.slice(0, 200)}`)
  }
  if (!data.ok) throw new Error(data.error || data.code)
  return data
}

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim()

try {
  if (command === 'push') {
    if (git('status', '--porcelain', '--', relative(ROOT, SONGS_DIR)) && !rest.includes('--allow-dirty')) {
      console.error('В songs-data/songs/ есть незакоммиченные правки — закоммитьте их или передайте --allow-dirty.')
      process.exit(1)
    }
    const songs = readdirSync(SONGS_DIR).filter((f) => f.endsWith('.txt')).sort()
      .map((name) => ({ name, text: stripFileChords(readFileSync(join(SONGS_DIR, name), 'utf8')).replace(/\n+$/, '') }))
    const result = await call('seed', { base: git('rev-parse', '--short', 'HEAD'), songs })
    console.log(`Добавлено песен: ${result.added}, всего в таблице: ${result.total}, коммит заливки: ${result.base || '—'}`)
  } else {
    const result = await call('export')
    const out = resolve(rest.find((a) => !a.startsWith('--')) || join(ROOT, 'tmp', 'songs-sheet.txt'))
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, serializeBundle(result.songs.map(({ name, text }) => ({ name, text })), { base: result.base || undefined, chords: 'sheet', notation: 'de' }))
    const authors = {}
    for (const s of result.songs) authors[s.assignee] = (authors[s.assignee] || 0) + 1
    console.log(`Сданных песен: ${result.songs.length} → ${relative(process.cwd(), out)}`)
    for (const [name, n] of Object.entries(authors)) console.log(`  ${name}: ${n}`)
    console.log(`Дальше: npm run songs:merge -- ${relative(process.cwd(), out)}`)
  }
} catch (e) {
  console.error(`Ошибка: ${e.message}`)
  process.exit(1)
}
