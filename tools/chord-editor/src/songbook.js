/**
 * Что из сданного уже в песеннике. Редактор читает опубликованный
 * `songs.json` песенника (тот же домен `puld.github.io`, CORS открыт) и
 * сверяет аккорды каждой сданной песни с тем, что видят люди.
 *
 * Сверка — по последовательности `{…}` песни целиком: парсер песенника
 * кладёт текст частей как есть, со всей разметкой и в порядке файла, а
 * `songs:merge` переносит аккорды без перестановок. Текст не сравнивается:
 * его правят в репозитории (опечатки), и песня от этого не перестаёт быть
 * выгруженной. Таблица — в немецкой нотации, файлы — в английской, поэтому
 * сданный текст переводится перед сверкой.
 *
 * Решение пользователя: метка — по факту публикации, без отдельного статуса
 * в таблице. Песенник публикуется из `main`, поэтому песня, слитая в рабочую
 * ветку, остаётся «ждёт выгрузки» до деплоя.
 */
import { textToEnglish } from '../../../lib/chordNotation.js'

export const SONGBOOK_URL = 'https://puld.github.io/nuxt-songs-app/assets/songs.json'

const MARK_RE = /\{[^}]*\}/g

/** Вся разметка в фигурных скобках по порядку — одной строкой. */
export function chordMarks(text) {
  return (String(text ?? '').match(MARK_RE) || []).join('')
}

/** `songs.json` песенника → Map «номер → разметка песни»; песни без аккордов не входят. */
export function songbookIndex(json) {
  const index = new Map()
  for (const song of json?.songs || []) {
    const variants = song.variants || [{ body: song.body || [] }]
    const marks = variants
      .flatMap((v) => v.body || [])
      .map((part) => chordMarks(part.content))
      .join('')
    if (marks) index.set(Number(song.n), marks)
  }
  return index
}

/**
 * Сданный текст (немецкая нотация) уже в песеннике? `null` — песенник не
 * загружен: тогда меток нет вовсе, а не «всё ждёт выгрузки».
 */
export function inSongbook(index, number, sheetText) {
  if (!index) return null
  const marks = chordMarks(textToEnglish(sheetText))
  return Boolean(marks) && index.get(Number(number)) === marks
}

/** Адрес песенника; `?songbook=` — для тестов и проверки чужой сборки. */
export function songbookUrlFromUrl(search = '') {
  return new URLSearchParams(search).get('songbook') || SONGBOOK_URL
}

/**
 * Загрузка песенника. Ошибка не мешает работе: метки просто не появятся.
 * `no-cache` — ревалидировать, а не брать десятиминутную копию из кэша
 * браузера (так же, как в самом песеннике).
 */
export async function loadSongbookIndex(url, fetchImpl = fetch) {
  try {
    const response = await fetchImpl(url, { cache: 'no-cache' })
    if (!response.ok) return null
    return songbookIndex(await response.json())
  } catch {
    return null
  }
}
