/**
 * Подсказки для ввода аккорда в редакторе: что уже звучит в песне и какие
 * аккорды принадлежат её тональности.
 *
 * Песню обычно держат четыре-шесть аккордов, и они повторяются из куплета в
 * куплет — поэтому «уже в этой песне» экономит больше кликов, чем любая сетка.
 */
import { parseChord, pitchOf } from './transpose.js'
import { parseChordText } from './chordEditModel.js'

/**
 * Имена ступеней сетки всплывашки — диезами: на гитаре диез взять проще, чем
 * бемоль (решение пользователя). По ним же подсвечиваются аккорды тональности,
 * поэтому сетка и подсветка не расходятся.
 */
export const GRID_ROOTS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

/**
 * Аккорды песни по убыванию частоты, при равенстве — по первому появлению.
 * Пометка прохода и инлайн значения не имеют: подсказывается обозначение.
 */
export function songChordsByFrequency(text) {
  const counts = new Map()
  for (const { text: chord } of parseChordText(text).chords) {
    const name = chord.trim()
    if (name) counts.set(name, (counts.get(name) || 0) + 1)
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
 * @param {string} firstChord — первый аккорд песни
 * @returns {string[]} пусто, если аккорда нет или он не разобран
 */
export function diatonicChords(firstChord) {
  const chord = parseChord(firstChord)
  if (!chord) return []
  const tonic = pitchOf(chord.root)
  const minor = /^m(?!aj)/.test(chord.suffix)
  return (minor ? MINOR : MAJOR).map(([step, suffix]) => GRID_ROOTS[(tonic + step) % 12] + suffix)
}
