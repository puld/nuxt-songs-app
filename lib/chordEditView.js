/**
 * Представление части песни для редактора аккордов: плоский список токенов.
 *
 * Приложение рисует строфу HTML-строкой (`processRepeats` → `renderChords`),
 * а редактору нужен каждый символ отдельно — со смещением в файле, чтобы клик
 * между буквами превращался в позицию аккорда. Классы символов повторяют
 * разметку приложения (`repeat`, `repeat-depth-N`, `repeat-marker`,
 * `stage-direction`), а стили берутся те же (`assets/css/song-sheet.css`) —
 * поэтому вёрстка листа в редакторе совпадает с песенником.
 *
 * Токены:
 *   { kind: 'char', ch, src, cls }        — символ; `src` — смещение в файле
 *   { kind: 'br', src }                     — перенос строки; `src` — конец строки
 *   { kind: 'cluster', at, pause, chords }  — аккорды одной позиции, по порядку
 *
 * Скобки ремарок (`[…]`) не выводятся — приложение их тоже снимает.
 */
import { repeatStructure } from './repeats.js'
import { snapAnchor, anchorKind } from './chordEditModel.js'
import { partText } from './songFileParts.js'

const REMARK_RE = /\[([^\]]*)\]/g

/** Класс символа внутри `depth` повторов — как вложенные span'ы приложения. */
function repeatClass(depth) {
  if (!depth) return ''
  return depth > 1 ? `repeat repeat-depth-${Math.min(depth - 1, 3)}` : 'repeat'
}

/**
 * @param {string} plain — текст файла без аккордов
 * @param {Array} chords — аккорды модели (упорядочены по `at`)
 * @param {{ lines: Array<{ start: number, end: number }> }} part
 */
export function partView(plain, chords, part) {
  const text = partText(plain, part)

  // Индекс в склеенном тексте части → смещение в файле. Перенос строки
  // соответствует концу предыдущей строки: аккорд там — пауза в конце строки
  const toFile = new Array(text.length + 1)
  let j = 0
  part.lines.forEach((line, i) => {
    for (let f = line.start; f < line.end; f++) toFile[j++] = f
    toFile[j++] = line.end
    if (i === part.lines.length - 1) j--
  })
  if (!part.lines.length) toFile[0] = 0
  const fromFile = new Map()
  toFile.forEach((f, i) => fromFile.set(f, i))

  const structure = repeatStructure(text)
  const markerAt = new Array(text.length).fill(false)
  const closeStart = new Set()
  for (const m of structure.markers) {
    for (let i = m.start; i < m.end; i++) markerAt[i] = true
    if (m.type === 'close') closeStart.add(m.start)
  }
  const depth = new Array(text.length).fill(0)
  for (const r of structure.repeats) {
    for (let i = r.openEnd; i < r.closeStart; i++) depth[i]++
  }
  const remark = new Array(text.length).fill(0) // 1 — текст ремарки, 2 — скобка
  for (const m of text.matchAll(REMARK_RE)) {
    remark[m.index] = 2
    remark[m.index + m[0].length - 1] = 2
    for (let i = m.index + 1; i < m.index + m[0].length - 1; i++) remark[i] = 1
  }

  const byAt = new Map()
  for (const chord of chords) {
    if (!fromFile.has(chord.at)) continue
    if (!byAt.has(chord.at)) byAt.set(chord.at, [])
    byAt.get(chord.at).push(chord)
  }

  const isPause = (i) => i === text.length || /\s/.test(text[i]) || closeStart.has(i)

  const tokens = []
  for (let i = 0; i <= text.length; i++) {
    const at = toFile[i]
    const cluster = byAt.get(at)
    if (cluster) tokens.push({ kind: 'cluster', at, pause: isPause(i), chords: cluster })
    if (i === text.length) break

    if (text[i] === '\n') {
      tokens.push({ kind: 'br', src: at })
      continue
    }
    if (remark[i] === 2) continue
    const cls = markerAt[i]
      ? 'repeat-marker'
      : [repeatClass(depth[i]), remark[i] ? 'stage-direction' : ''].filter(Boolean).join(' ')
    tokens.push({ kind: 'char', ch: text[i], src: at, cls })
  }

  /** Допустимая позиция для смещения в файле — по правилам модели, в координатах части. */
  const snap = (fileAt) => {
    const i = fromFile.get(fileAt)
    if (i === undefined) return fileAt
    return toFile[snapAnchor(text, i, structure)]
  }
  /** `syllable` / `pause` / `invalid` — для подсветки позиции. */
  const kind = (fileAt) => {
    const i = fromFile.get(fileAt)
    return i === undefined ? 'invalid' : anchorKind(text, i, structure)
  }

  return { tokens, snap, kind, hasChords: byAt.size > 0 }
}

/** Буквы, чьи верхние края расходятся меньше чем на столько, — одна строка экрана. */
const LINE_TOLERANCE = 2

/**
 * Граница между буквами по координате курсора — когда под курсором не буква:
 * строка аккордов над текстом, просвет между словами, чужая надпись аккорда.
 *
 * Строка аккордов относится к строке текста **под** ней, поэтому выбирается
 * первая строка, чей низ не выше курсора; курсор ниже последней строки —
 * последняя. В строке — ближайшая по горизонтали буква; левее её середины —
 * граница перед ней, правее — после.
 *
 * @param {Array<{ src: number, left: number, right: number, top: number, bottom: number }>} boxes
 *   прямоугольники букв части на экране (нулевой ширины отброшены вызывающим)
 * @returns {{ src: number, after: boolean } | null}
 */
export function nearestBoundary(boxes, x, y) {
  if (!boxes.length) return null
  const lines = []
  for (const b of [...boxes].sort((a, c) => a.top - c.top || a.left - c.left)) {
    const line = lines[lines.length - 1]
    if (line && Math.abs(line.top - b.top) <= LINE_TOLERANCE) {
      line.boxes.push(b)
      line.bottom = Math.max(line.bottom, b.bottom)
    } else {
      lines.push({ top: b.top, bottom: b.bottom, boxes: [b] })
    }
  }
  const line = lines.find((l) => l.bottom >= y) || lines[lines.length - 1]
  let best = null
  let bestDist = Infinity
  for (const b of line.boxes) {
    const dist = x < b.left ? b.left - x : x > b.right ? x - b.right : 0
    if (dist < bestDist) {
      best = b
      bestDist = dist
    }
  }
  return { src: best.src, after: x > (best.left + best.right) / 2 }
}
