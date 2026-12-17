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
 *   { kind: 'char', ch, src, cls, copy, pass } — символ; `src` — смещение в файле
 *   { kind: 'br', src }                     — перенос строки; `src` — конец строки
 *   { kind: 'cluster', at, pause, chords, copy, bare, pass, passCount } — аккорды одной позиции, по порядку
 *   { kind: 'repeat-toggle', id, count, expanded, text, collapsible, src, copy, pass } —
 *     закрывающий маркер повтора (`/2р.`), он же кнопка «развернуть»; у
 *     развёрнутого стоит после последней копии и сворачивает его, если у
 *     проходов нет своих аккордов (`collapsible`). `src` — смещение последнего
 *     символа маркера: клик правее кнопки даёт позицию сразу после повтора
 *   { kind: 'pass', n, count, copy }        — подпись копии развёрнутого повтора
 *   { kind: 'sep' }                         — пробел между копиями однострочного повтора
 *
 * Развёрнутый повтор (`expanded` — смещения начала повторов в файле) выводится
 * столько раз, сколько его поют, как в песеннике при пометках проходов:
 * маркеры скрыты, копии разделены переносом (фрагмент многострочный или
 * занимает строку целиком) или пробелом (часть строки). `copy` — ключ копии (символ встречается в каждой, и на экране его
 * ищут по паре src + copy), `pass` — номер прохода **ближайшего** повтора, если
 * эта копия его (номер прохода относится к ближайшему охватывающему повтору).
 * В копии прохода k видны общие аккорды и аккорды прохода k — без префикса
 * `k:` (`bare`), он и так ясен из копии.
 *
 * Скобки ремарок (`[…]`) не выводятся — приложение их тоже снимает.
 */
import { repeatStructure } from './repeats.js'
import { snapAnchor, anchorKind } from './chordEditModel.js'
import { partText } from './songFileParts.js'
import { passesOf } from './chordMarkup.js'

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
 * @param {{ expanded?: Set<number> }} [options] — какие повторы развернуть
 *   (смещение начала повтора в файле)
 */
export function partView(plain, chords, part, { expanded = new Set() } = {}) {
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
  const remarkEnd = new Map() // «[» → «]»
  for (const m of text.matchAll(REMARK_RE)) remarkEnd.set(m.index, m.index + m[0].length - 1)

  const byAt = new Map()
  for (const chord of chords) {
    if (!fromFile.has(chord.at)) continue
    if (!byAt.has(chord.at)) byAt.set(chord.at, [])
    byAt.get(chord.at).push(chord)
  }

  const isPause = (i) => i === text.length || /\s/.test(text[i]) || closeStart.has(i)

  /** Ближайший повтор, внутри которого позиция `i` (включая паузу перед закрывающим маркером). */
  const nearest = (i) => {
    let best = null
    for (const r of structure.repeats) {
      if (i >= r.openEnd && i <= r.closeStart && (!best || r.closeStart - r.openEnd < best.closeStart - best.openEnd)) best = r
    }
    return best
  }
  const repeatId = (r) => toFile[r.openStart]
  const isOpen = (r) => r.count >= 2 && expanded.has(repeatId(r))

  const tokens = []

  /** Кнопка-маркер повтора: `src`, `copy`, `pass` — как у символа на месте конца маркера. */
  const toggleToken = (r, copies, copyKey, extra) => {
    const after = nearest(r.closeEnd)
    return {
      kind: 'repeat-toggle',
      id: repeatId(r),
      count: r.count,
      text: text.slice(r.closeStart, r.closeEnd),
      src: toFile[r.closeEnd - 1],
      copy: copyKey,
      pass: after ? copies.get(after) ?? null : null,
      ...extra,
    }
  }

  /**
   * Символы и аккорды [from, to): аккорд на `to` тоже выводится — это пауза
   * перед концом диапазона. `copies` — повтор → номер прохода копии, внутри
   * которой идёт вывод.
   */
  const emit = (from, to, copies, copyKey) => {
    for (let i = from; i <= to; i++) {
      const at = toFile[i]
      const cluster = byAt.get(at)
      const own = nearest(i)
      const pass = own ? copies.get(own) ?? null : null
      if (cluster) {
        const shown = pass
          ? cluster.filter((c) => {
            const list = passesOf(c.passes)
            return !list || list.includes(pass)
          })
          : cluster
        // pass / passCount — проход копии и число проходов её повтора: правка
        // общего аккорда в копии касается только этого прохода (splitPass)
        if (shown.length) tokens.push({ kind: 'cluster', at, pause: isPause(i), chords: shown, copy: copyKey, bare: Boolean(pass), pass, passCount: pass ? own.count : null })
      }
      if (i === to) break

      // Повторы, открывающиеся здесь: развёрнутый — копиями, свёрнутый — кнопкой
      const starting = structure.repeats
        .filter((r) => r.openStart === i && r.closeEnd <= to)
        .sort((a, b) => b.closeEnd - a.closeEnd)
      const open = starting.find(isOpen)
      if (open) {
        const id = repeatId(open)
        // Копии с новой строки — если фрагмент многострочный или занимает
        // строку целиком: «/И в полном послушании /2р.» одной строкой из двух
        // копий читается хуже, чем двумя строками
        const lineStart = text.lastIndexOf('\n', open.openStart - 1) + 1
        const lineEnd = text.indexOf('\n', open.closeEnd)
        const wholeLine = !text.slice(lineStart, open.openStart).trim()
          && !text.slice(open.closeEnd, lineEnd === -1 ? text.length : lineEnd).trim()
        const multiline = wholeLine || text.slice(open.openEnd, open.closeStart).includes('\n')
        for (let n = 1; n <= open.count; n++) {
          const key = `${copyKey}${id}:${n}/`
          tokens.push({ kind: 'pass', n, count: open.count, copy: key })
          emit(open.openEnd, open.closeStart, new Map(copies).set(open, n), key)
          if (n < open.count) tokens.push(multiline ? { kind: 'br', src: null } : { kind: 'sep' })
        }
        // Свернуть можно, только если у проходов нет своих аккордов: иначе
        // свёрнутый повтор спрятал бы разную гармонию копий
        let own = false
        for (let k = open.openEnd; k <= open.closeStart && !own; k++) {
          if (nearest(k) === open && (byAt.get(toFile[k]) || []).some((c) => c.passes)) own = true
        }
        tokens.push(toggleToken(open, copies, copyKey, { expanded: true, collapsible: !own }))
        i = open.closeEnd - 1
        continue
      }

      // Закрывающий маркер повтора, который можно развернуть, — кнопкой
      const closing = closeStart.has(i) && structure.repeats.find((r) => r.closeStart === i && r.count >= 2)
      if (closing) {
        tokens.push(toggleToken(closing, copies, copyKey, { expanded: false, collapsible: true }))
        i = closing.closeEnd - 1
        continue
      }

      if (text[i] === '\n') {
        tokens.push({ kind: 'br', src: at })
        continue
      }
      // Ремарка — одним токеном: плашка на экране ложится на неё целиком,
      // а не на каждую букву. Аккорда на ремарке не бывает (anchorKind)
      if (remarkEnd.has(i)) {
        const end = remarkEnd.get(i)
        tokens.push({ kind: 'remark', text: text.slice(i + 1, end), src: at })
        i = end
        continue
      }
      const cls = markerAt[i] ? 'repeat-marker' : repeatClass(depth[i])
      tokens.push({ kind: 'char', ch: text[i], src: at, cls, copy: copyKey, pass })
    }
  }
  emit(0, text.length, new Map(), '')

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

/**
 * Повторы части, которые стоит развернуть при открытии песни: в них уже есть
 * аккорды с пометкой прохода, принадлежащие им самим (а не вложенному повтору).
 *
 * @returns {number[]} смещения начала повторов в файле
 */
export function passRepeatIds(plain, chords, part) {
  const text = partText(plain, part)
  const toFile = []
  part.lines.forEach((line, i) => {
    for (let f = line.start; f < line.end; f++) toFile.push(f)
    if (i < part.lines.length - 1) toFile.push(line.end)
  })
  toFile.push(part.lines.length ? part.lines[part.lines.length - 1].end : 0)
  const fromFile = new Map(toFile.map((f, i) => [f, i]))
  const structure = repeatStructure(text)
  const ids = new Set()
  for (const c of chords) {
    if (!c.passes || !fromFile.has(c.at)) continue
    const i = fromFile.get(c.at)
    let best = null
    for (const r of structure.repeats) {
      if (i >= r.openEnd && i <= r.closeStart && (!best || r.closeStart - r.openEnd < best.closeStart - best.openEnd)) best = r
    }
    if (best && best.count >= 2) ids.add(toFile[best.openStart])
  }
  return [...ids]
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
 * @param {Array<{ src: number, left: number, right: number, top: number, bottom: number, copy?: string, pass?: number|null }>} boxes
 *   прямоугольники букв части на экране (нулевой ширины отброшены вызывающим)
 * @returns {{ src: number, after: boolean, copy?: string, pass?: number|null } | null}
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
  const hit = { src: best.src, after: x > (best.left + best.right) / 2 }
  // Копия развёрнутого повтора: символ с тем же src есть в каждой
  if (best.copy !== undefined) Object.assign(hit, { copy: best.copy, pass: best.pass })
  return hit
}
