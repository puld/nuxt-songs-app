/**
 * Бандл песен для редактора аккордов (`tools/chord-editor/`) и мерж обратно.
 *
 * Помощнику уходит один файл со всеми песнями, он размечает аккорды в
 * редакторе и возвращает такой же файл. Модуль в `lib/`, а не в `songs-data/`:
 * разбирать и собирать бандл нужно и в браузере (редактор), и в Node (CLI
 * `songs:pack` / `songs:merge`).
 *
 * Формат:
 *
 *     #@bundle v=1 base=1526d70 songs-version=3 chords=stripped
 *     #@song 0001.txt
 *     #1 Слушайте повесть любви в простоте
 *     ...
 *     @end
 *
 *     #@song 0002.txt
 *     ...
 *
 * - **Явная строка `#@song <файл>`, а не склейка файлов подряд.** 72 файла
 *   сборника не кончаются переводом строки — склейка встык слепила бы `@end`
 *   со следующим заголовком. Строк, начинающихся с `#@`, в песнях нет
 * - **Хвостовые переводы строк в бандле не значимы.** Между песнями — пустая
 *   строка для читаемости; конец файла при мерже берётся у файла в
 *   репозитории, иначе дифф шумел бы на каждой второй песне
 * - **`base` — коммит, с которого собран бандл.** Если текст песни правился
 *   после выгрузки, мерж берёт из этого коммита исходник помощника и переносит
 *   аккорды на новый текст по выравниванию
 * - **`chords=stripped`** — аккорды сняты при упаковке: разметка начинается с
 *   чистого листа, старым 581 песне пользователь не доверяет
 * - **`notation=de`** — аккорды в немецкой записи (`B` — си-бемоль, `H` — си):
 *   так пишут редактор и таблица (см. `lib/chordNotation.js`). Без поля
 *   нотацию задаёт происхождение — `bundleNotation`
 */
import { parseChordText, serialize } from './chordEditModel.js'

export const BUNDLE_VERSION = 1

const HEADER_PREFIX = '#@bundle'
const SONG_PREFIX = '#@song '
const SONG_NAME_RE = /^(\d{4})\.txt$/
const TITLE_RE = /^#(\d+)\s/

/** Текст без аккордов — то, что помощник менять не вправе. */
export function stripFileChords(text) {
  return parseChordText(text).plain
}

/** Есть ли в тексте хоть один аккорд. */
export function hasChordMarkup(text) {
  return parseChordText(text).chords.length > 0
}

function trimEol(text) {
  return text.replace(/\n+$/, '')
}

/** Равны ли тексты с точностью до хвостовых переводов строк. */
export function sameText(a, b) {
  return trimEol(a) === trimEol(b)
}

/**
 * Собирает бандл.
 *
 * @param {Array<{ name: string, text: string }>} songs
 * @param {{ base?: string, songsVersion?: number, chords?: string, notation?: string, dirty?: boolean }} header
 */
export function serializeBundle(songs, header = {}) {
  const fields = [`v=${BUNDLE_VERSION}`]
  if (header.base) fields.push(`base=${header.base}`)
  if (header.songsVersion !== undefined) fields.push(`songs-version=${header.songsVersion}`)
  if (header.chords) fields.push(`chords=${header.chords}`)
  if (header.notation) fields.push(`notation=${header.notation}`)
  if (header.dirty) fields.push('dirty=1')

  const blocks = songs.map(({ name, text }) => `${SONG_PREFIX}${name}\n${trimEol(text)}\n`)
  return `${HEADER_PREFIX} ${fields.join(' ')}\n${blocks.join('\n')}`
}

/**
 * Упаковка для помощника: по умолчанию с аккордов снимается разметка.
 */
export function packBundle(songs, { stripChords = true, ...header } = {}) {
  const packed = stripChords
    ? songs.map(({ name, text }) => ({ name, text: stripFileChords(text) }))
    : songs
  return serializeBundle(packed, { ...header, chords: stripChords ? 'stripped' : 'kept' })
}

/**
 * Разбирает бандл. Ошибки — значением, как в `lib/collectionsBackup.js`:
 * файл приходит от человека, и «не тот файл» — нормальный сценарий.
 *
 * @returns {{ ok: true, header: object, songs: Array<{ name, text }> }
 *         | { ok: false, error: string }}
 */
export function parseBundle(raw) {
  const text = String(raw ?? '').replace(/\r\n/g, '\n')
  const lines = text.split('\n')

  if (!lines[0].startsWith(`${HEADER_PREFIX} `) && lines[0] !== HEADER_PREFIX) {
    return { ok: false, error: 'Это не файл песен для редактора аккордов: нет строки #@bundle в начале' }
  }

  const header = {}
  for (const field of lines[0].slice(HEADER_PREFIX.length).trim().split(/\s+/).filter(Boolean)) {
    const eq = field.indexOf('=')
    if (eq === -1) continue
    header[field.slice(0, eq)] = field.slice(eq + 1)
  }
  const version = Number(header.v)
  if (!Number.isInteger(version) || version < 1) {
    return { ok: false, error: 'В строке #@bundle нет версии формата' }
  }
  if (version > BUNDLE_VERSION) {
    return { ok: false, error: `Файл собран более новой версией инструмента (формат ${version}, понимаю до ${BUNDLE_VERSION})` }
  }

  const songs = []
  const seen = new Set()
  let current = null
  const flush = () => {
    if (!current) return
    current.text = trimEol(current.lines.join('\n'))
    delete current.lines
    songs.push(current)
  }

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]
    if (line.startsWith(SONG_PREFIX)) {
      flush()
      const name = line.slice(SONG_PREFIX.length).trim()
      if (!SONG_NAME_RE.test(name)) {
        return { ok: false, error: `Строка ${i + 1}: неверное имя песни «${name}»` }
      }
      if (seen.has(name)) {
        return { ok: false, error: `Песня ${name} встречается в файле дважды` }
      }
      seen.add(name)
      current = { name, lines: [] }
      continue
    }
    if (!current) {
      if (line.trim() === '') continue
      return { ok: false, error: `Строка ${i + 1}: текст до первой строки #@song` }
    }
    current.lines.push(line)
  }
  flush()

  for (const song of songs) {
    const m = song.text.match(TITLE_RE)
    if (!m || Number(m[1]) !== Number(song.name.match(SONG_NAME_RE)[1])) {
      return { ok: false, error: `Песня ${song.name}: заголовок не совпадает с номером файла` }
    }
  }

  return {
    ok: true,
    header: {
      version,
      base: header.base || null,
      songsVersion: header['songs-version'] === undefined ? null : Number(header['songs-version']),
      chords: header.chords || null,
      notation: header.notation || null,
      dirty: header.dirty === '1',
    },
    songs,
  }
}

/**
 * Нотация аккордов бандла: `'de'` (немецкая) или `'en'` (английская, как в
 * файлах песен). Явное поле `notation` главнее. Без него английская только
 * разметка, взятая из файлов как есть (`chords=kept` — `songs:pack` без снятия,
 * бэкап `songs-data/chords-backup.txt`); всё остальное пришло от людей —
 * выгрузка таблицы (`chords=sheet`) и файлы редактора, сохранённые до
 * появления поля, — а люди пишут по-немецки.
 *
 * @param {{ notation?: string|null, chords?: string|null }} header
 * @returns {'de'|'en'}
 */
export function bundleNotation(header = {}) {
  if (header?.notation === 'de' || header?.notation === 'en') return header.notation
  return header?.chords === 'kept' ? 'en' : 'de'
}

/**
 * Карта смещений `from` → `to` по наибольшей общей подпоследовательности:
 * `map[i]` — индекс в `to` символа `from[i]`, `-1` если он удалён или заменён;
 * `map[from.length] = to.length`.
 *
 * Общие начало и конец отрезаются до расчёта: правки текста после выгрузки —
 * это опечатки, и средняя часть обычно в несколько символов.
 */
export function alignOffsets(from, to) {
  const map = new Array(from.length + 1).fill(-1)
  map[from.length] = to.length

  let prefix = 0
  while (prefix < from.length && prefix < to.length && from[prefix] === to[prefix]) {
    map[prefix] = prefix
    prefix++
  }
  let suffix = 0
  while (
    suffix < from.length - prefix && suffix < to.length - prefix
    && from[from.length - 1 - suffix] === to[to.length - 1 - suffix]
  ) {
    map[from.length - 1 - suffix] = to.length - 1 - suffix
    suffix++
  }

  const a = from.slice(prefix, from.length - suffix)
  const b = to.slice(prefix, to.length - suffix)
  if (!a.length || !b.length) return map

  // Классическая таблица LCS: середина маленькая, памяти хватает с запасом
  const w = b.length + 1
  const dp = new Uint32Array((a.length + 1) * w)
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i * w + j] = a[i] === b[j]
        ? dp[(i + 1) * w + j + 1] + 1
        : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1])
    }
  }
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      map[prefix + i] = prefix + j
      i++
      j++
    } else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) {
      i++
    } else {
      j++
    }
  }
  return map
}

/** Фрагмент текста вокруг позиции — для отчёта: номера символа человеку мало. */
function around(text, at) {
  return text.slice(Math.max(0, at - 12), at + 12).replace(/\n/g, '⏎')
}

/**
 * Символы, которые должны уцелеть, чтобы аккорд на позиции `at` переносился:
 * слово, на котором он стоит (для паузы — слово перед ней), и сам символ
 * позиции. Диапазон `[start, end)`.
 */
function anchorContext(plain, at) {
  const isSpace = (ch) => /\s/.test(ch)
  let start = at
  let end = at
  if (at < plain.length) {
    end = at + 1
    if (!isSpace(plain[at])) {
      while (end < plain.length && !isSpace(plain[end])) end++
    }
  }
  while (start > 0 && !isSpace(plain[start - 1])) start--
  return [start, end]
}

/**
 * Переносит аккорды с текста `incoming` (его текст без аккордов — старый) на
 * новый текст `targetPlain`.
 *
 * Аккорд переносится, только если **слово, на котором он стоит, уцелело
 * целиком и подряд** (для паузы — слово перед ней и сам пробел). Уцелевшей
 * буквы мало: посимвольное выравнивание сопоставит «д» из «детей» с «д» в
 * «чадей», и аккорд встал бы на чужой слог. Правка внутри слова меняет
 * слоги, и угадывать, на какой из них теперь приходится аккорд, — решение
 * человека, а не скрипта.
 *
 * @returns {{ ok: true, text: string } | { ok: false, lost: string[] }}
 */
export function transferChords(incoming, targetPlain) {
  const model = parseChordText(incoming)
  const map = alignOffsets(model.plain, targetPlain)
  const lost = []
  const chords = model.chords.map((chord) => {
    const [start, end] = anchorContext(model.plain, chord.at)
    // В конце текста слово может удлиниться («да» → «дай») без единой
    // несовпавшей буквы — проверяем и стык с концом: map[length] = to.length
    const last = chord.at >= model.plain.length ? end + 1 : end
    let intact = true
    for (let i = start; i < last && intact; i++) {
      if (map[i] === -1 || (i > start && map[i] !== map[i - 1] + 1)) intact = false
    }
    const at = intact ? map[chord.at] : -1
    if (at === -1) lost.push(`{${chord.text}} у «${around(model.plain, chord.at)}»`)
    return { ...chord, at }
  })
  if (lost.length) return { ok: false, lost }
  return { ok: true, text: serialize({ plain: targetPlain, chords }) }
}

/**
 * Решение по одной песне из бандла помощника.
 *
 * @param {object} input
 * @param {string} input.incoming — песня из бандла
 * @param {string|undefined} input.current — файл в репозитории сейчас
 * @param {string|undefined} input.base — файл в коммите `base` бандла (если известен)
 * @returns {{ action: 'skip'|'same'|'replace'|'realign'|'conflict', reason: string, text?: string }}
 *   `text` — новое содержимое файла без хвостового перевода строки
 */
export function planSongMerge({ incoming, current, base }) {
  if (current === undefined) {
    return { action: 'conflict', reason: 'такой песни нет в репозитории' }
  }
  if (!hasChordMarkup(incoming)) {
    // Помощник песню не размечал: старые аккорды (если были) остаются
    return { action: 'skip', reason: 'аккорды не расставлены' }
  }
  if (sameText(incoming, current)) {
    return { action: 'same', reason: 'совпадает с репозиторием' }
  }

  const incomingPlain = stripFileChords(incoming)
  const currentPlain = trimEol(stripFileChords(current))
  if (sameText(incomingPlain, currentPlain)) {
    return { action: 'replace', reason: 'аккорды помощника', text: trimEol(incoming) }
  }

  if (base === undefined) {
    return {
      action: 'conflict',
      reason: 'текст песни отличается от репозитория, а исходного коммита бандла нет — не с чем сверить',
    }
  }
  if (!sameText(incomingPlain, stripFileChords(base))) {
    return { action: 'conflict', reason: 'текст песни в файле помощника изменён — редактор не должен был этого допустить' }
  }

  const moved = transferChords(trimEol(incoming), currentPlain)
  if (!moved.ok) {
    return {
      action: 'conflict',
      reason: `текст правился после выгрузки, и аккорды стоят на изменённых местах: ${moved.lost.join('; ')}`,
    }
  }
  return { action: 'realign', reason: 'текст правился после выгрузки — аккорды перенесены', text: moved.text }
}

/** Конец файла как у файла в репозитории: иначе дифф шумел бы переводами строк. */
export function withEolOf(text, reference) {
  return reference.endsWith('\n') ? `${text}\n` : text
}
