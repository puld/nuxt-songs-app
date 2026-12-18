/**
 * Аккорды следующих куплетов и припевов вычисляются из первого — и модуляция.
 *
 * Аккорды размечают в **первом** куплете (и первом припеве). Строка любого
 * следующего куплета, в которой нет ни одного `{…}`, получает аккорды той же
 * строки первого куплета — по слогам: аккорд встаёт на тот же по счёту слог.
 * Строка, где аккорды записаны, показывается как записана. Поправили первый
 * куплет — правка расходится по всем, кто его наследует (решение пользователя:
 * иначе каждую правку пришлось бы повторять руками в каждом куплете).
 *
 * **Модуляция** — пометка `{mod:+1}` в начале части: с этой части песня звучит
 * на столько полутонов выше (`-1` — ниже), чем звучала до неё. Пометки
 * **накапливаются**: `{mod:+1}` и следом ещё `{mod:+1}` — на тон выше начала.
 * Вычисленные аккорды сдвигаются на разницу между частью и её образцом;
 * записанные руками стоят как звучат.
 *
 * **Припев в новой тональности.** Припев обычно записан один раз — после
 * первого куплета, а поётся после каждого. Модуляция с куплета сдвигает
 * куплеты, но записанному раньше припеву показать новые аккорды негде.
 * Поэтому после первого куплета в новой тональности припев вычисляется
 * копией (`impliedChoruses`): аккорды первого припева, сдвинутые на
 * накопленную модуляцию. Копия — одна на каждую новую тональность, и только
 * если припев после этого куплета не записан в файле. Модуляцию «на
 * последний припев» отмечает пометка **в конце** последнего куплета
 * (`…слово{mod:+1}`): куплет звучит как прежде, а припев после него — выше
 * (решение пользователя). Пометка — в фигурных скобках, как
 * аккорд: всё в `{…}` — разметка поверх текста, и её так же снимают упаковка,
 * сверка текста в таблице и мерж.
 *
 * Слоги считаются по гласным. Если в строке слогов больше или меньше, чем в
 * образце (затакт, женская рифма), начало строки отсчитывается от начала, а
 * вторая половина — от конца: на разметке 580 песен из бэкапа так верно
 * встают 67% аккордов таких строк против 40% при счёте только от начала;
 * в строках с равным числом слогов — 95%. Такая строка помечается сомнительной
 * (`doubtful`) — редактор подсвечивает её для проверки.
 *
 * Аккорды проходов повтора (`{2:Dm}`) переносятся, только если повторы в строке
 * стоят так же, как в образце: иначе номер прохода указывал бы не туда.
 *
 * Нотация: `notation: 'de'` — аккорды в немецкой записи (редактор), `'en'` —
 * в английской (файлы песен, песенник). Нужна только для сдвига модуляцией.
 */
import { parseChordText, serialize } from './chordEditModel.js'
import { songFileParts } from './songFileParts.js'
import { transposeChord, preferSharp, parseChord } from './transpose.js'
import { chordToEnglish, chordToGerman } from './chordNotation.js'

const VOWEL = /[аеёиоуыэюяАЕЁИОУЫЭЮЯ]/
const LETTER = /[A-Za-zА-Яа-яЁё]/
const MOD_RE = /^mod:([+-]\d{1,2})$/
/** Закрывающий маркер повтора `/2р.` сразу за позицией. */
const CLOSER_RE = /^\s*\/\s*\d+\s*р\./
/** Знаки перед буквой, которые не мешают аккорду стоять на слоге: `/Целая`, `«Бог`. */
const LEAD_RE = /^[/«"'(„“—-]*/

/** Пометка модуляции в начале строки (до первой буквы) — модуляция части. */
const startMarkOf = (line) => line?.chords.find((c) => isModChord(c) && c.at <= line.plain.length - line.plain.trimStart().length)
/** Пометка в конце последней строки — модуляция того, что поётся после части. */
const endMarkOf = (line, start) => line?.chords.find((c) => isModChord(c) && c !== start && c.at >= line.plain.trimEnd().length)

/** Сдвиг модуляции из текста пометки (`mod:+1` → 1); не пометка — `null`. */
export function modOf(text) {
  const m = MOD_RE.exec(String(text ?? ''))
  return m ? Number(m[1]) : null
}

export const isModChord = (chord) => modOf(chord?.text) !== null

/**
 * Диапазон одной модуляции: −5…+6 — каждая из двенадцати тональностей ровно
 * по разу (+7 — та же тональность, что −5). Шестёрка у плюса: модулируют в
 * песнях почти всегда вверх (решение пользователя). Вторая модуляция
 * прибавляется к первой, итог считается по кругу.
 */
export const MOD_MIN = -5
export const MOD_MAX = 6

/** Пометка модуляции в разметке: `{mod:+1}`, `{mod:-2}`. */
export const modToken = (n) => `{mod:${n > 0 ? '+' : ''}${n}}`

function vowelsOf(plain) {
  const out = []
  for (let i = 0; i < plain.length; i++) if (VOWEL.test(plain[i])) out.push(i)
  return out
}

/** Где стоит аккорд: `k` — сколько гласных до него, `syl` — на слоге (иначе в паузе). */
function anchorOf(plain, at, vowels) {
  const k = vowels.filter((v) => v < at).length
  const rest = plain.slice(at)
  if (CLOSER_RE.test(rest)) return { k, syl: false }
  const lead = rest.match(LEAD_RE)[0].length
  return { k, syl: LETTER.test(rest[lead] || '') }
}

/**
 * Начало слога с гласной `v`. Внутри слова к гласной уходит одна последняя
 * согласная группы — так делят слова под нотами сборника («серд-ца»,
 * «люб-ви», «от-вер-жен»), и на разметке из партитур это правило совпадает
 * чаще школьного «до-ску»; `ь`, `ъ` и `й` остаются в своём слоге. Первый слог
 * слова забирает стоящий перед ним предлог без гласной: «с да-ра-ми» поётся
 * «{F}с да», а не «с {F}да».
 */
function syllableStart(plain, v, vowels) {
  let ws = v
  while (ws > 0 && LETTER.test(plain[ws - 1])) ws--
  const prev = vowels.filter((x) => x >= ws && x < v).pop()
  if (prev === undefined) return withPreposition(plain, ws)
  if (v - prev - 1 === 0) return v
  return /[ьъйЬЪЙ]/.test(plain[v - 1]) ? v : v - 1
}

/** Начало слова `ws` — или начало предлога без гласной перед ним («с», «в», «к»). */
function withPreposition(plain, ws) {
  let e = ws
  while (e > 0 && plain[e - 1] === ' ') e--
  if (e === ws) return ws
  let b = e
  while (b > 0 && LETTER.test(plain[b - 1])) b--
  const word = plain.slice(b, e)
  if (!word || VOWEL.test(word) || word.length > 2) return ws
  return b
}

/** Конец слова, в котором стоит символ `i`. */
function wordEnd(plain, i) {
  let e = i
  while (e < plain.length && LETTER.test(plain[e])) e++
  return e
}

/** Номер слога в целевой строке: начало — от начала, вторая половина — от конца. */
function mapIndex(k, n1, n2) {
  if (n1 === n2) return k
  return k < n1 / 2 ? k : k + (n2 - n1)
}

/** Подпись повторов строки — для проверки, что проходы переносить можно. */
const repeatSignature = (plain) => (plain.match(/\/\s*\d+\s*р\.|\//g) || []).join(' ')

/**
 * Сдвиг обозначения на модуляцию. Нераспознанное — как есть.
 */
export function shiftChord(text, shift, { sharp = false, notation = 'en' } = {}) {
  if (!shift) return text
  const de = notation === 'de'
  const moved = transposeChord(de ? chordToEnglish(text) : text, shift, sharp)
  return de ? chordToGerman(moved) : moved
}

/**
 * Аккорды строки-образца → на строку `target`.
 *
 * @param {{ plain: string, chords: Array<{at,text,passes,inline}> }} source — строка образца, без пометки модуляции
 * @param {string} target — текст целевой строки без аккордов
 * @returns {{ chords: Array, doubtful: boolean, skipped: boolean }}
 */
export function inheritLine(source, target, { shift = 0, sharp = false, notation = 'en' } = {}) {
  const sv = vowelsOf(source.plain)
  const tv = vowelsOf(target)
  const doubtful = sv.length !== tv.length
  if (source.chords.some((c) => c.passes) && repeatSignature(source.plain) !== repeatSignature(target)) {
    return { chords: [], doubtful: true, skipped: true }
  }
  if (!tv.length) return { chords: [], doubtful: true, skipped: true }

  const placed = source.chords.map((chord, order) => {
    const { k, syl } = anchorOf(source.plain, chord.at, sv)
    let at
    const t = mapIndex(k, sv.length, tv.length)
    if (syl && t < tv.length) {
      at = syllableStart(target, tv[Math.max(0, t)], tv)
    } else if (syl || t >= 1) {
      // Пауза после слова со слогом t-1; слог за концом строки — тоже сюда
      const v = tv[Math.min(Math.max(t, 1), tv.length) - 1]
      at = wordEnd(target, v)
    } else {
      at = 0
    }
    return {
      order,
      at,
      text: shiftChord(chord.text, shift, { sharp, notation }),
      passes: chord.passes ?? null,
      inline: Boolean(chord.inline),
    }
  })
  placed.sort((a, b) => a.at - b.at || a.order - b.order)
  return { chords: placed.map(({ order, ...c }) => c), doubtful, skipped: false }
}

/** Первый разбираемый аккорд строк — по нему выбираются диезы или бемоли сдвига. */
function firstParsed(lines, notation) {
  for (const line of lines) {
    for (const c of line.chords) {
      const en = notation === 'de' ? chordToEnglish(c.text) : c.text
      if (parseChord(en)) return en
    }
  }
  return null
}

/**
 * Разбор частей одного варианта.
 *
 * @param {Array<{ type: 'verse'|'chorus', lines: Array<{ plain: string, chords: Array }> }>} parts
 *   строки с аккордами в координатах строки; пометка модуляции — среди аккордов первой строки
 * @param {{ notation?: 'en'|'de', expectAll?: boolean }} options
 *   `expectAll` — посчитать вычисленные аккорды и для строк, где свои записаны (`expected`)
 * @returns {Array<{ mod: number, offset: number, endMod: number, endOffset: number, source: number, lines: Array<{
 *   state: 'own'|'inherited'|'none'|'source', chords: Array, doubtful: boolean, expected?: Array|null }> }>}
 *   `mod`/`offset` — пометка в начале части и тональность части;
 *   `endMod`/`endOffset` — пометка в конце части и тональность после неё
 */
export function resolveParts(parts, { notation = 'en', expectAll = false } = {}) {
  let offset = 0
  const info = parts.map((part) => {
    const start = startMarkOf(part.lines[0])
    const end = endMarkOf(part.lines[part.lines.length - 1], start)
    const mod = start ? modOf(start.text) : 0
    offset += mod
    const partOffset = offset
    const endMod = end ? modOf(end.text) : 0
    offset += endMod
    return { mod, offset: partOffset, endMod, endOffset: offset }
  })
  const own = (line) => line.chords.filter((c) => !isModChord(c))
  const sourceOf = {
    verse: parts.findIndex((p) => p.type === 'verse'),
    chorus: parts.findIndex((p) => p.type === 'chorus'),
  }

  return parts.map((part, i) => {
    const src = sourceOf[part.type] ?? -1
    const shift = src === -1 ? 0 : info[i].offset - info[src].offset
    const srcLines = src === -1 ? [] : parts[src].lines.map((l) => ({ plain: l.plain, chords: own(l) }))
    const first = shift ? firstParsed(srcLines, notation) : null
    const sharp = first ? preferSharp(`{${first}}`, shift) : false

    const lines = part.lines.map((line, j) => {
      const mine = own(line)
      if (src === -1 || src === i) return { state: src === i ? 'source' : (mine.length ? 'own' : 'none'), chords: mine, doubtful: false }
      const s = srcLines[j]
      const result = s && s.chords.length ? inheritLine(s, line.plain, { shift, sharp, notation }) : null
      const expected = result && !result.skipped ? result.chords : null
      if (mine.length) {
        return { state: 'own', chords: mine, doubtful: false, ...(expectAll ? { expected } : {}) }
      }
      if (!result) return { state: 'none', chords: [], doubtful: false, ...(expectAll ? { expected: null } : {}) }
      return {
        state: result.skipped ? 'none' : 'inherited',
        chords: result.chords,
        doubtful: result.doubtful,
        ...(expectAll ? { expected } : {}),
      }
    })
    return { ...info[i], source: src, lines }
  })
}

/**
 * Копии припева в новой тональности: после какого куплета вставить и с
 * какими аккордами. Припев поётся после каждого куплета, за которым в файле
 * нет своего припева; копия нужна, только когда тональность такого «подразу-
 * меваемого» припева отличается от последнего показанного припева. Аккорды —
 * записанные в первом припеве, на тех же местах, сдвинутые на разницу
 * тональностей.
 *
 * @param parts — как у `resolveParts`
 * @param resolved — результат `resolveParts(parts)`
 * @returns {Array<{ after: number, offset: number, mod: number,
 *   lines: Array<{ plain: string, chords: Array }> }>}
 *   `mod` — пометка в конце куплета, если копия из-за неё (строка «Модуляция» над копией)
 */
export function impliedChoruses(parts, resolved, { notation = 'en' } = {}) {
  const src = parts.findIndex((p) => p.type === 'chorus')
  if (src === -1) return []
  const own = (line) => line.chords.filter((c) => !isModChord(c))
  const srcLines = parts[src].lines.map((l) => ({ plain: l.plain, chords: own(l) }))
  if (!srcLines.some((l) => l.chords.length)) return []

  const out = []
  let key = resolved[src].offset
  parts.forEach((part, i) => {
    if (part.type === 'chorus') {
      key = resolved[i].offset
      return
    }
    if (part.type !== 'verse' || i < src || parts[i + 1]?.type === 'chorus') return
    const offset = resolved[i].endOffset
    if (offset === key) return
    key = offset
    const shift = offset - resolved[src].offset
    const first = firstParsed(srcLines, notation)
    const sharp = first ? preferSharp(`{${first}}`, shift) : false
    out.push({
      after: i,
      offset,
      mod: resolved[i].endMod,
      lines: srcLines.map((l) => ({
        plain: l.plain,
        chords: l.chords.map((c) => ({ ...c, text: shiftChord(c.text, shift, { sharp, notation }) })),
      })),
    })
  })
  return out
}

/**
 * Подпись модуляции для плашки: `+1 → D♭`, `−2 → E` — сдвиг цифрами со знаком
 * (решение пользователя: стрелки и «полтона» читались хуже). Своё
 * форматирование, а не `formatTranspose` панели тональности: та знает только
 * −6…+5 и остальное печатала нулём. Без тональности (в части нет аккордов) —
 * только сдвиг. Знаки в названии — типографские.
 */
export function modulationLabel(mod, key = '') {
  const n = Math.trunc(Number(mod)) || 0
  const shift = n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0'
  const name = String(key).replace(/#/g, '♯').replace(/(?<=^[A-H])b/, '♭')
  return `${shift}${name ? ` → ${name}` : ''}`
}

// ---------------------------------------------------------------------------
// Песенник: части варианта из songs.json
// ---------------------------------------------------------------------------

/**
 * Части варианта с вычисленными аккордами и без пометок модуляции.
 *
 * `choruses` — вставить копии припева в новой тональности (`impliedChoruses`).
 * Песенник просит их только при показанных аккордах: без аккордов копия —
 * повтор текста, который в сборнике напечатан один раз.
 *
 * @param {Array<{ type, content }>} body
 * @returns {Array<{ type, content, mod: number, offset: number, implied?: true }>}
 *   те же части (копии объектов); копия припева помечена `implied`, `mod` у неё —
 *   пометка в конце предыдущего куплета
 */
export function resolveBody(body, { notation = 'en', choruses = false } = {}) {
  const parts = (body || []).map((p) => ({
    type: p.type,
    lines: String(p.content || '').split('\n').map((line) => parseChordText(line)),
  }))
  const resolved = resolveParts(parts, { notation })
  const result = (body || []).map((p, i) => {
    const r = resolved[i]
    const content = parts[i].lines.map((line, j) => serialize({
      plain: line.plain,
      chords: r.lines[j].state === 'inherited' ? r.lines[j].chords : line.chords.filter((c) => !isModChord(c)),
    })).join('\n')
    return { ...p, content, mod: r.mod, offset: r.offset }
  })
  if (!choruses) return result
  const chorus = (body || []).find((p) => p.type === 'chorus')
  const copies = impliedChoruses(parts, resolved, { notation })
  for (const copy of copies.reverse()) {
    result.splice(copy.after + 1, 0, {
      ...chorus,
      content: copy.lines.map(serialize).join('\n'),
      mod: copy.mod,
      offset: copy.offset,
      implied: true,
    })
  }
  return result
}

// ---------------------------------------------------------------------------
// Редактор: модель всего файла (lib/chordEditModel.js)
// ---------------------------------------------------------------------------

/** Части файла с аккордами в координатах строки: `{ variant, part, lines: [{ start, end, plain, chords }] }`. */
function fileParts(model) {
  const parsed = songFileParts(model.plain)
  if (!parsed) return []
  return parsed.variants.map((variant) => variant.parts.map((part) => ({
    type: part.type,
    lines: part.lines.map(({ start, end }) => ({
      start,
      end,
      plain: model.plain.slice(start, end),
      chords: model.chords
        .filter((c) => c.at >= start && c.at <= end)
        .map((c) => ({ ...c, at: c.at - start })),
    })),
  })))
}

/**
 * Модель файла с вычисленными аккордами — то, с чем работает лист редактора.
 * Вычисленные помечены `inherited: true`; сомнительные строки и пометки
 * модуляции частей — отдельными списками.
 *
 * id всех аккордов — их место в списке, как после `parseChordText`: на этом
 * держится всплывашка редактора, которая после каждой правки находит свой
 * аккорд по номеру. Запись вычисленной строки в текст порядок не меняет —
 * номер аккорда остаётся тем же.
 *
 * @returns {{ model, inherited: Map<number, object>, doubtful: Array<{start,end}>,
 *   mods: Array<{ start, end, mod, offset, endMod, endOffset, index, last }>,
 *   choruses: Array<{ variant, after, source, offset, mod, lines }> }}
 *   `choruses` — копии припева в новой тональности (`impliedChoruses`), по вариантам
 */
export function effectiveModel(model, { notation = 'de' } = {}) {
  const extra = []
  const doubtful = []
  const mods = []
  const choruses = []
  for (const [v, parts] of fileParts(model).entries()) {
    const resolved = resolveParts(parts, { notation })
    for (const copy of impliedChoruses(parts, resolved, { notation })) {
      choruses.push({ ...copy, variant: v, source: parts.findIndex((p) => p.type === 'chorus') })
    }
    parts.forEach((part, i) => {
      if (part.lines[0]) {
        const last = part.lines[part.lines.length - 1]
        mods.push({
          start: part.lines[0].start,
          end: last.end,
          mod: resolved[i].mod,
          offset: resolved[i].offset,
          endMod: resolved[i].endMod,
          endOffset: resolved[i].endOffset,
          index: i,
          last: i === parts.length - 1,
        })
      }
      part.lines.forEach((line, j) => {
        const r = resolved[i].lines[j]
        if (r.state !== 'inherited') return
        if (r.doubtful) doubtful.push({ start: line.start, end: line.end })
        for (const c of r.chords) extra.push({ ...c, at: c.at + line.start, inherited: true })
      })
    })
  }
  const merged = [...model.chords]
  for (const c of extra) {
    let i = 0
    while (i < merged.length && merged[i].at <= c.at) i++
    merged.splice(i, 0, c)
  }
  const chords = merged.map((c, i) => ({ ...c, id: i }))
  const inherited = new Map(chords.filter((c) => c.inherited).map((c) => [c.id, c]))
  return { model: { ...model, chords }, inherited, doubtful, mods, choruses }
}

const sameChord = (a, b) => a.at === b.at && a.text === b.text
  && (a.passes ?? null) === (b.passes ?? null) && Boolean(a.inline) === Boolean(b.inline)

/**
 * Обратно в файл: строка, где остались только нетронутые вычисленные аккорды,
 * снова наследует (аккорды не пишутся); строка, где их поправили, двигали или
 * добавили свой, записывается целиком. Записанная строка, совпавшая с тем,
 * что дало бы наследование, тоже снимается: на экране ничего не меняется, а
 * правка первого куплета дойдёт и до неё.
 *
 * @param {object} next — модель после правки (из `effectiveModel` + операции)
 * @param {Map<number, object>} inherited — вычисленные аккорды до правки
 */
export function compactModel(next, inherited, { notation = 'de' } = {}) {
  const drop = new Set()
  for (const parts of fileParts(next)) {
    const resolved = resolveParts(parts, { notation, expectAll: true })
    parts.forEach((part, i) => {
      part.lines.forEach((line, j) => {
        const r = resolved[i].lines[j]
        const mine = line.chords.filter((c) => !isModChord(c))
        if (!mine.length || r.state === 'source') return
        const untouched = mine.every((c) => {
          const was = inherited.get(c.id)
          return was && sameChord({ ...c, at: c.at + line.start }, was)
        }) && mine.length === countInherited(inherited, line)
        const asExpected = r.expected && r.expected.length === mine.length
          && r.expected.every((e, k) => sameChord(e, mine[k]))
        if (untouched || asExpected) for (const c of mine) drop.add(c.id)
      })
    })
  }
  const chords = next.chords
    .filter((c) => !drop.has(c.id))
    .map(({ inherited: _flag, ...c }) => c)
  return { ...next, chords }
}

function countInherited(inherited, line) {
  let n = 0
  for (const c of inherited.values()) if (c.at >= line.start && c.at <= line.end) n++
  return n
}

/**
 * Ставит, меняет или снимает пометку модуляции части. `at` — начало первой
 * строки части в файле; `value` 0 — снять. `end` — пометка в конце части
 * (`at` — конец её последней строки): встаёт после аккордов на этом месте,
 * чтобы в тексте читалось «аккорд, потом модуляция».
 */
export function setPartMod(model, at, value, { end = false } = {}) {
  const rest = model.chords.filter((c) => !(c.at === at && isModChord(c)))
  if (!value) return { ...model, chords: rest }
  const id = rest.reduce((max, c) => Math.max(max, c.id), -1) + 1
  let i = 0
  while (i < rest.length && (end ? rest[i].at <= at : rest[i].at < at)) i++
  rest.splice(i, 0, { id, at, text: `mod:${value > 0 ? '+' : ''}${value}`, passes: null, inline: false })
  return { ...model, chords: rest }
}
