/**
 * Нотация аккордов: немецкая у людей, английская в файлах песен.
 *
 * Помощники и пользователь думают по-немецки — гитарная мнемоника «A, с баррэ
 * на 1-м ладу B, на 2-м H, на 3-м C»: `B` — си-бемоль, `H` — си. Файлы
 * `songs-data/songs/` записаны по-английски (`B` — си, `Bb` — си-бемоль): на
 * этой записи держатся транспонирование, упрощение, линтер и бэкап разметки.
 *
 * Поэтому редактор и таблица живут в немецкой записи, а перевод идёт на
 * границе — при мерже в файлы (`songs:merge`) и при загрузке в редактор
 * бандла с аккордами из файлов. Решение пользователя: переписывать сданные
 * помощниками песни не пришлось ни одной.
 */
import { parseChord } from './transpose.js'

const CHORD_RE = /^([A-H])([#b]?)([^/]*)(?:\/([A-H])([#b]?))?$/
const MARKUP_RE = /\{((?:\d+(?:,\d+)*:)?)(_?)([^}]*)\}/g

/**
 * Немецкая нота → английская. `B` и `Bb` — си-бемоль (`Bb` — уступка тому,
 * кто набрал по-английски), `H` — си, `B#` по-немецки — тоже си.
 */
function noteToEnglish(letter, accidental) {
  if (letter === 'H') return `B${accidental}`
  if (letter === 'B') return accidental === '#' ? 'B' : 'Bb'
  return letter + accidental
}

/** Английская нота → немецкая: си — `H`, си-бемоль — `B`. */
function noteToGerman(letter, accidental) {
  if (letter !== 'B') return letter + accidental
  return accidental === 'b' ? 'B' : `H${accidental}`
}

function convert(chord, note) {
  const m = CHORD_RE.exec(String(chord))
  if (!m) return chord
  const [, root, rootAcc, suffix, bass, bassAcc = ''] = m
  return note(root, rootAcc) + suffix + (bass ? `/${note(bass, bassAcc)}` : '')
}

/** `H7` → `B7`, `B` → `Bb`, `G/H` → `G/B`; нераспознанное (`N.C.`) — как есть. */
export const chordToEnglish = (chord) => convert(chord, noteToEnglish)

/** `B7` → `H7`, `Bb` → `B`, `G/B` → `G/H`; `A#` остаётся `A#`. */
export const chordToGerman = (chord) => {
  // В английской записи `H` не бывает: такой аккорд уже немецкий
  if (/^H|\/H/.test(String(chord))) return chord
  return convert(chord, noteToGerman)
}

const mapMarkup = (text, fn) => String(text ?? '').replace(
  MARKUP_RE,
  (whole, pass, inline, chord) => `{${pass}${inline}${fn(chord)}}`,
)

/** Все аккорды размеченного текста → английская запись. Пометки прохода и `_` сохраняются. */
export const textToEnglish = (text) => mapMarkup(text, chordToEnglish)

/** Все аккорды размеченного текста → немецкая запись. */
export const textToGerman = (text) => mapMarkup(text, chordToGerman)

/** Разбор аккорда в немецкой записи — в терминах `parseChord` (английские ноты). */
export const parseGermanChord = (chord) => parseChord(chordToEnglish(String(chord ?? '').trim()))
