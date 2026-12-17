#!/usr/bin/env node
/**
 * Локальная замена веб-приложения Apps Script — для разработки и проверки
 * редактора без Google. Логика та же (`sync-core.js`), хранилище — JSON-файл.
 *
 *   npm run chord-editor:mock-sync               # http://127.0.0.1:3102, tmp/mock-sync.json
 *
 * Ключи по умолчанию: admin-key (админ), anna-key, ivan-key (помощники).
 * Отвечает как Apps Script: POST с JSON в text/plain, ответ JSON с
 * `Access-Control-Allow-Origin: *`.
 */
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { syncHandle } = require('./sync-core.js')

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const FILE = process.env.MOCK_SYNC_FILE || join(ROOT, 'tmp', 'mock-sync.json')
const PORT = Number(process.env.MOCK_SYNC_PORT || 3102)

const DEFAULT_HELPERS = [
  { key: 'admin-key', name: 'Админ', role: 'admin' },
  { key: 'anna-key', name: 'Анна', role: 'helper' },
  { key: 'ivan-key', name: 'Иван', role: 'helper' },
]

const db = existsSync(FILE)
  ? JSON.parse(readFileSync(FILE, 'utf8'))
  : { songs: [], helpers: DEFAULT_HELPERS, meta: {} }

function save() {
  mkdirSync(dirname(FILE), { recursive: true })
  writeFileSync(FILE, JSON.stringify(db))
}

const server = createServer((req, res) => {
  const headers = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json; charset=utf-8' }
  let body = ''
  req.on('data', (chunk) => { body += chunk })
  req.on('end', () => {
    let parsed = null
    try {
      parsed = req.method === 'GET'
        ? JSON.parse(new URL(req.url, 'http://x').searchParams.get('q') || '{}')
        : JSON.parse(body || '{}')
    } catch {
      parsed = null
    }
    let out
    if (!parsed?.action) {
      out = { ok: false, code: 'bad-request', error: 'Пустой или испорченный запрос' }
    } else {
      const result = syncHandle(db, parsed, new Date().toISOString())
      if (result.changed.length || result.metaChanged) save()
      out = result.response
    }
    res.writeHead(200, headers)
    res.end(JSON.stringify(out))
  })
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Мок синхронизации: http://127.0.0.1:${PORT}  (данные: ${FILE})`)
  console.log(`Песен: ${db.songs.length}. Ключи: ${db.helpers.map((h) => `${h.key} (${h.name})`).join(', ')}`)
})
