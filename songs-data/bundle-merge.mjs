#!/usr/bin/env node
/**
 * Мерж файла от помощника (бандл из редактора аккордов) в songs-data/songs/.
 *
 * Использование:
 *   npm run songs:merge -- путь/к/бандлу.txt
 *   npm run songs:merge -- путь/к/бандлу.txt --dry-run   # только отчёт
 *
 * Решение по каждой песне — `planSongMerge` в `lib/songsBundle.js`:
 *   skip     — помощник песню не размечал, файл не трогается (старые аккорды остаются)
 *   same     — уже совпадает с репозиторием
 *   replace  — текст тот же, аккорды помощника заменяют старые целиком
 *   realign  — текст правился после упаковки, аккорды перенесены выравниванием
 *   conflict — файл не трогается, причина в отчёте
 *
 * Аккорды в немецкой записи (таблица, редактор — см. `bundleNotation`)
 * переводятся в английскую, как в файлах песен: `B` → `Bb`, `H` → `B`.
 *
 * Записанные файлы сразу проверяет линтер. Код возврата 1 — если есть
 * конфликты или линтер нашёл ошибки: записанное при этом остаётся, git diff
 * показывает всё, а откат — `git checkout -- songs-data/songs`.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bundleNotation, parseBundle, planSongMerge, withEolOf } from '../lib/songsBundle.js'
import { textToEnglish } from '../lib/chordNotation.js'

const DATA_DIR = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(DATA_DIR, '..')
const SONGS_DIR = join(DATA_DIR, 'songs')

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const file = args.find((a) => !a.startsWith('--'))
if (!file) {
  console.error('Укажите файл: npm run songs:merge -- путь/к/бандлу.txt [--dry-run]')
  process.exit(1)
}

const parsed = parseBundle(readFileSync(resolve(file), 'utf8'))
if (!parsed.ok) {
  console.error(parsed.error)
  process.exit(1)
}
const { header } = parsed
const notation = bundleNotation(header)
const songs = notation === 'de'
  ? parsed.songs.map((song) => ({ ...song, text: textToEnglish(song.text) }))
  : parsed.songs

/** Исходный коммит пригоден для сверки, только если упаковка шла с чистого дерева. */
function usableBase() {
  if (!header.base) return { ok: false, why: 'в шапке нет коммита упаковки' }
  if (header.dirty) return { ok: false, why: 'бандл упакован с незакоммиченными правками' }
  try {
    execFileSync('git', ['cat-file', '-e', `${header.base}^{commit}`], { cwd: ROOT, stdio: 'ignore' })
    return { ok: true }
  } catch {
    return { ok: false, why: `коммита ${header.base} нет в репозитории` }
  }
}
const baseState = usableBase()

function baseText(name) {
  try {
    return execFileSync('git', ['show', `${header.base}:songs-data/songs/${name}`], {
      cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    return undefined
  }
}

const results = { skip: [], same: [], replace: [], realign: [], conflict: [] }
const written = []

for (const { name, text } of songs) {
  const path = join(SONGS_DIR, name)
  const current = existsSync(path) ? readFileSync(path, 'utf8') : undefined

  // Сначала без исходника: git нужен только песням, чей текст разошёлся
  let plan = planSongMerge({ incoming: text, current })
  if (plan.action === 'conflict' && current !== undefined && baseState.ok) {
    plan = planSongMerge({ incoming: text, current, base: baseText(name) })
  }
  results[plan.action].push({ name, reason: plan.reason })

  if ((plan.action === 'replace' || plan.action === 'realign') && !dryRun) {
    writeFileSync(path, withEolOf(plan.text, current))
    written.push(name)
  }
}

const n = (key) => results[key].length
console.log(`Бандл: ${songs.length} песен, коммит упаковки ${header.base ?? '—'}${baseState.ok ? '' : ` (сверка с ним недоступна: ${baseState.why})`}`)
console.log(`  нотация аккордов: ${notation === 'de' ? 'немецкая (B → Bb, H → B)' : 'английская, как в файлах'}`)
console.log(`  размечено и записано:    ${n('replace')}${dryRun ? ' (dry-run, не записано)' : ''}`)
console.log(`  перенесено на новый текст: ${n('realign')}${dryRun ? ' (dry-run, не записано)' : ''}`)
console.log(`  уже совпадает:           ${n('same')}`)
console.log(`  не размечено (пропуск):  ${n('skip')}`)
console.log(`  конфликты:               ${n('conflict')}`)

for (const { name, reason } of results.realign) console.log(`  ↻ ${name}: ${reason}`)
if (n('conflict')) {
  console.log('\nКонфликты — файлы не тронуты:')
  for (const { name, reason } of results.conflict) console.log(`  ✗ ${name}: ${reason}`)
}

let lintFailed = false
if (written.length) {
  console.log(`\nЛинтер по ${written.length} записанным файлам:`)
  const lint = spawnSync(process.execPath, [join(DATA_DIR, 'lint.js'), ...written], { cwd: ROOT, stdio: 'inherit' })
  lintFailed = lint.status !== 0
}

process.exit(n('conflict') || lintFailed ? 1 : 0)
