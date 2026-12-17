/**
 * Подсказки для ввода аккорда в редакторе: что уже звучит в песне и какие
 * аккорды принадлежат её тональности.
 *
 * Песню обычно держат четыре-шесть аккордов, и они повторяются из куплета в
 * куплет — поэтому «уже в этой песне» экономит больше кликов, чем любая сетка.
 */
import { pitchOf } from './transpose.js'
import { parseChordText } from './chordEditModel.js'
import { parseGermanChord } from './chordNotation.js'

/**
 * Колонки сетки всплывашки — в немецкой записи, как думают помощники (см.
 * `lib/chordNotation.js`): `B` — си-бемоль, `H` — си. Над кнопками подписана
 * нота. Си-бемоль — две колонки под одной подписью: `A#` (диезом, как
 * остальные чёрные клавиши — на гитаре диез взять проще) и `B` (гитарное «A с
 * баррэ на первом ладу»). По этим же именам подсвечиваются аккорды тональности.
 * `black` — чёрная клавиша фортепиано: подписи раскрашены как клавиатура.
 */
export const GRID_COLUMNS = [
  { note: 'до', roots: ['C'] },
  { note: 'до♯', black: true, roots: ['C#'] },
  { note: 'ре', roots: ['D'] },
  { note: 'ре♯', black: true, roots: ['D#'] },
  { note: 'ми', roots: ['E'] },
  { note: 'фа', roots: ['F'] },
  { note: 'фа♯', black: true, roots: ['F#'] },
  { note: 'соль', roots: ['G'] },
  { note: 'соль♯', black: true, roots: ['G#'] },
  { note: 'ля', roots: ['A'] },
  { note: 'си♭', black: true, roots: ['A#', 'B'] },
  { note: 'си', roots: ['H'] },
]

/** Кнопки сетки слева направо — 13 штук: си-бемоль дважды. */
export const GRID_ROOTS = GRID_COLUMNS.flatMap((c) => c.roots)

/**
 * Аккорды песни по убыванию частоты, при равенстве — по первому появлению.
 * Пометка прохода и инлайн значения не имеют: подсказывается обозначение.
 */
export function songChordsByFrequency(text) {
  const counts = new Map()
  for (const { text: chord } of parseChordText(text).chords) {
    const name = chord.trim()
    // Пометка модуляции ({mod:+1}) — разметка в скобках, но не аккорд
    if (name && !/^mod:/.test(name)) counts.set(name, (counts.get(name) || 0) + 1)
  }
  return [...counts.entries()]
    .map(([name, count], order) => ({ name, count, order }))
    .sort((a, b) => b.count - a.count || a.order - b.order)
    .map((c) => c.name)
}

const MAJOR = [[0, ''], [2, 'm'], [4, 'm'], [5, ''], [7, ''], [7, '7'], [9, 'm']]
const MINOR = [[0, 'm'], [3, ''], [5, 'm'], [7, 'm'], [7, ''], [7, '7'], [8, ''], [10, '']]

/**
 * Аккорды тональности в написании сетки. Тональность — по первому аккорду
 * песни (как и `songKey`): минорный суффикс даёт минор, остальное — мажор.
 * Доминанта даётся и трезвучием, и септаккордом, в миноре — ещё и
 * гармоническая (мажорная) доминанта: обе встречаются в сборнике.
 *
 * Си-бемоль попадает в список обоими написаниями сетки (`A#` и `B`): иначе
 * одна из двух его кнопок осталась бы без подсветки.
 *
 * @param {string} firstChord — первый аккорд песни, в немецкой записи
 * @returns {string[]} пусто, если аккорда нет или он не разобран
 */
export function diatonicChords(firstChord) {
  const chord = parseGermanChord(firstChord)
  if (!chord) return []
  const tonic = pitchOf(chord.root)
  const minor = /^m(?!aj)/.test(chord.suffix)
  return (minor ? MINOR : MAJOR).flatMap(([step, suffix]) =>
    GRID_COLUMNS[(tonic + step) % 12].roots.map((root) => root + suffix))
}
