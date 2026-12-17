/**
 * Адрес и ключ таблицы для `songs:sheet-push` / `songs:sheet-pull`.
 *
 * Источники по старшинству: переменные окружения `CHORD_SYNC_URL` /
 * `CHORD_SYNC_KEY`, затем файл `tools/chord-editor/apps-script/.deploy/sync.env`
 * (каталог в .gitignore). Файл — чтобы не вписывать ключ в каждую команду:
 * ключ не оседает ни в истории терминала, ни в переписке с агентом. Значения
 * отсюда только передаются в запрос — печатать их нельзя.
 */
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

export const SYNC_ENV_FILE = 'tools/chord-editor/apps-script/.deploy/sync.env'

/**
 * @param {Record<string, string|undefined>} env — окружение процесса
 * @param {() => string|null} readFile — текст sync.env или null, если файла нет
 * @returns {{ url: string, key: string, source: 'env'|'file' } | { error: string }}
 */
export function resolveSyncConfig(env, readFile) {
  if (env.CHORD_SYNC_URL && env.CHORD_SYNC_KEY) {
    return { url: env.CHORD_SYNC_URL, key: env.CHORD_SYNC_KEY, source: 'env' }
  }
  const text = readFile()
  if (text == null) {
    return { error: `Нет адреса и ключа таблицы: задайте CHORD_SYNC_URL и CHORD_SYNC_KEY или создайте ${SYNC_ENV_FILE}` }
  }
  const file = parseEnv(text)
  // Переменная окружения главнее строки файла — так можно разово сходить в мок
  const url = env.CHORD_SYNC_URL || file.CHORD_SYNC_URL
  const key = env.CHORD_SYNC_KEY || file.CHORD_SYNC_KEY
  const missing = [!url && 'CHORD_SYNC_URL', !key && 'CHORD_SYNC_KEY'].filter(Boolean)
  if (missing.length) return { error: `В ${SYNC_ENV_FILE} нет ${missing.join(' и ')}` }
  return { url, key, source: 'file' }
}

/** Прочитать файл настроек, если он есть. */
export function readSyncEnvFile(path) {
  try {
    return readFileSync(path, 'utf8')
  } catch (e) {
    if (e.code === 'ENOENT') return null
    throw e
  }
}
