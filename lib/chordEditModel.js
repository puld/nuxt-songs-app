/**
 * Модель строфы для редактора аккордов (`tools/chord-editor/`).
 *
 * Строфа раскладывается на **текст без аккордов** (`plain`) и список аккордов,
 * привязанных к смещению в нём (`at`): аккорд стоит перед символом `plain[at]`.
 * Маркеры повторов остаются в `plain` — это часть текста песни, а не разметка
 * аккордов. Все операции редактора (поставить, поправить, удалить, перенести)
 * меняют только список аккордов, поэтому текст песни редактор испортить не
 * может по построению — именно это потом сверяет мерж.
 *
 * Несколько аккордов на одном смещении — **кластер**: `{C}{G}` — сначала C,
 * потом G. Порядок кластера — порядок в массиве `chords`; массив всегда
 * упорядочен по `at`, внутри одного `at` — по времени звучания.
 *
 * Два вида позиции (`anchorKind`):
 *   - `syllable` — перед буквой: аккорд звучит на этом слоге;
 *   - `pause` — перед пробелом, переносом строки, концом текста или
 *     закрывающим маркером повтора: аккорд звучит в паузе после слова
 *     (`слово{C}{G} следующее`).
 *
 * Внутрь маркера повтора (`/`, `/2р.`) аккорд не встаёт — `snapAnchor`
 * сдвигает такую позицию к границе маркера.
 *
 * Гарантия: `serialize(parseChordText(s)) === s` для любой строки — разбор
 * ничего не нормализует, иначе одно открытие песни в редакторе давало бы дифф.
 */
import { repeatStructure } from './repeats.js'

/** `{2:_G}` → пометка прохода, признак инлайна, обозначение. Как в `chordMarkup.js`. */
const CHORD_RE = /^\{(?:(\d+(?:,\d+)*):)?(_)?([^}]*)\}$/

/**
 * Разбирает строку строфы с аккордами.
 *
 * Аккорд — от `{` до ближайшей `}`, как атом в `tokenize` из `lib/repeats.js`.
 * Непарная `{` остаётся текстом.
 *
 * Пометка прохода хранится строкой (`'1,3'`), а не массивом чисел: `{02:F}`
 * при пересборке из чисел превратился бы в `{2:F}`, и разбор перестал бы
 * быть тождественным.
 *
 * @param {string} text
 * @returns {{ plain: string, chords: Array<{ id: number, at: number, text: string,
 *   passes: string|null, inline: boolean }> }}
 */
export function parseChordText(text) {
  const source = text || ''
  const chords = []
  let plain = ''
  let pos = 0

  while (pos < source.length) {
    const open = source.indexOf('{', pos)
    if (open === -1) {
      plain += source.slice(pos)
      break
    }
    const close = source.indexOf('}', open)
    if (close === -1) {
      plain += source.slice(pos)
      break
    }
    plain += source.slice(pos, open)
    const m = source.slice(open, close + 1).match(CHORD_RE)
    chords.push({
      id: chords.length,
      at: plain.length,
      text: m[3],
      passes: m[1] ?? null,
      inline: Boolean(m[2]),
    })
    pos = close + 1
  }

  return { plain, chords }
}

/** Аккорд обратно в разметку. */
export function chordToken({ text, passes, inline }) {
  return `{${passes ? `${passes}:` : ''}${inline ? '_' : ''}${text}}`
}

/** Модель обратно в строку строфы. */
export function serialize({ plain, chords }) {
  let out = ''
  let pos = 0
  for (const chord of chords) {
    out += plain.slice(pos, chord.at) + chordToken(chord)
    pos = chord.at
  }
  return out + plain.slice(pos)
}

/** Текст строфы без аккордов — то, что редактор менять не вправе. */
export function stripChordMarkup(text) {
  return parseChordText(text).plain
}

/**
 * Приводит позицию к допустимой: внутри маркера аккорд не встаёт.
 *
 * Открывающий маркер (вместе с соседним `//`) — позиция уходит **за** него:
 * аккорд на первом слоге повтора принадлежит повтору, `/{G}Твою`, а не
 * `{G}/Твою`. Закрывающий — **перед** ним: аккорд в паузе в конце повтора.
 * Позиция ровно на границе маркера не трогается, кроме начала открывающего:
 * клик по самому `/` означает слог за ним.
 */
export function snapAnchor(plain, at, structure = repeatStructure(plain)) {
  const pos = Math.max(0, Math.min(at, plain.length))
  for (const marker of structure.markers) {
    if (marker.type === 'open' && pos >= marker.start && pos < marker.end) {
      return snapAnchor(plain, marker.end, structure)
    }
    if (marker.type === 'close' && pos > marker.start && pos < marker.end) {
      return marker.start
    }
  }
  return pos
}

/**
 * Вид позиции: `syllable`, `pause` или `invalid` (внутри маркера повтора).
 * Редактор подсвечивает их по-разному — пауза и слог стоят на экране почти в
 * одной точке, и без подсветки их не различить.
 */
export function anchorKind(plain, at, structure = repeatStructure(plain)) {
  if (at < 0 || at > plain.length) return 'invalid'
  for (const marker of structure.markers) {
    if (at > marker.start && at < marker.end) return 'invalid'
    if (marker.type === 'open' && at === marker.start) return 'invalid'
    if (marker.type === 'close' && at === marker.start) return 'pause'
  }
  // Ремарка [поют все] — указание исполнителю, а не слова: аккорд над ней
  // означал бы, что её поют. Сразу за «]» — тоже ремарка: аккорд встал бы
  // в её строке
  for (const m of plain.matchAll(/\[[^\]]*\]/g)) {
    if (at >= m.index && at <= m.index + m[0].length) return 'invalid'
  }
  if (at === plain.length) return 'pause'
  return /\s/.test(plain[at]) ? 'pause' : 'syllable'
}

/**
 * Ближайший охватывающий повтор позиции — тот, к которому относится номер
 * прохода. Позиция сразу за открывающим и сразу перед закрывающим маркером —
 * внутри повтора.
 */
export function enclosingRepeat(at, structure) {
  let best = null
  for (const r of structure.repeats) {
    if (at >= r.openEnd && at <= r.closeStart) {
      if (!best || r.closeStart - r.openEnd < best.closeStart - best.openEnd) best = r
    }
  }
  return best
}

/** Аккорды кластера на позиции — в порядке звучания. */
export function chordsAt(model, at) {
  return model.chords.filter((c) => c.at === at)
}

function nextId(chords) {
  return chords.reduce((max, c) => Math.max(max, c.id), -1) + 1
}

/** Индекс, куда встаёт аккорд, добавляемый в конец кластера на `at`. */
function insertIndex(chords, at) {
  let i = 0
  while (i < chords.length && chords[i].at <= at) i++
  return i
}

/**
 * Ставит аккорд. По умолчанию — в конец кластера на этой позиции; с `after`
 * — сразу за указанным аккордом того же кластера («ещё аккорд после»).
 *
 * @returns {{ model, id: number }} новая модель и id поставленного аккорда
 */
export function insertChord(model, at, { text, passes = null, inline = false }, { after } = {}) {
  const id = nextId(model.chords)
  const chord = { id, at, text, passes, inline }
  const chords = [...model.chords]

  const afterIndex = after === undefined ? -1 : chords.findIndex((c) => c.id === after)
  if (afterIndex !== -1) {
    chord.at = chords[afterIndex].at
    chords.splice(afterIndex + 1, 0, chord)
  } else {
    chords.splice(insertIndex(chords, at), 0, chord)
  }
  return { model: { ...model, chords }, id }
}

/** Меняет обозначение, пометку прохода или инлайн у аккорда. */
export function updateChord(model, id, patch) {
  return {
    ...model,
    chords: model.chords.map((c) => (c.id === id ? { ...c, ...patch, id, at: c.at } : c)),
  }
}

/**
 * Отделяет проход от общего аккорда повтора: общий аккорд остаётся для прочих
 * проходов (`{1,3:G}`), а в кластере сразу за ним встаёт его копия только для
 * прохода `pass` (`{2:G}`). Так правка, перенос или удаление в одной копии
 * развёрнутого повтора не трогают остальные — это аккорды разных проходов.
 * Совпавшее обратно сведёт `normalizePasses`.
 *
 * Аккорд уже с пометкой прохода или повтор меньше двух проходов — без изменений.
 *
 * @returns {{ model, id: number }} новая модель и id аккорда прохода `pass`
 */
export function splitPass(model, id, pass, count) {
  const i = model.chords.findIndex((c) => c.id === id)
  const chord = model.chords[i]
  if (!chord || chord.passes || !(count >= 2) || !(pass >= 1 && pass <= count)) return { model, id }
  const others = Array.from({ length: count }, (_, k) => k + 1).filter((k) => k !== pass).join(',')
  const own = { ...chord, id: nextId(model.chords), passes: String(pass) }
  const chords = [...model.chords]
  chords.splice(i, 1, { ...chord, passes: others }, own)
  return { model: { ...model, chords }, id: own.id }
}

export function removeChord(model, id) {
  return { ...model, chords: model.chords.filter((c) => c.id !== id) }
}

/**
 * Переносит аккорд на другую позицию — в конец кластера там.
 *
 * Пометка прохода снимается, если аккорд покинул свой повтор: номер прохода
 * относится к охватывающему повтору, и за его пределами он либо бессмыслен,
 * либо указывал бы на чужой повтор с другим числом проходов.
 */
export function moveChord(model, id, at, structure = repeatStructure(model.plain)) {
  const chord = model.chords.find((c) => c.id === id)
  if (!chord || chord.at === at) return model

  const rest = model.chords.filter((c) => c.id !== id)
  const moved = { ...chord, at }
  if (chord.passes && enclosingRepeat(chord.at, structure) !== enclosingRepeat(at, structure)) {
    moved.passes = null
  }
  rest.splice(insertIndex(rest, at), 0, moved)
  return { ...model, chords: rest }
}

function passList(passes) {
  return passes.split(',').map(Number)
}

/**
 * Сводит пометки проходов к минимальной записи — так, как её требует формат
 * (`{1,2:F}` внутри `/…/2р.` линтер считает ошибкой).
 *
 * В редакторе проход ставится кликом в развёрнутую копию повтора, и пометку
 * получает каждый аккорд. Здесь лишнее снимается:
 *   - пометка, перечисляющая все проходы повтора, означает «во всех» — снимается;
 *   - кластер, звучащий во всех проходах одинаково, становится непомеченным:
 *     `{1:C}{2:C}` в `/…/2р.` — это просто `{C}`.
 *
 * Аккорд с пометкой вне повтора не трогается: молча снять номер значило бы
 * сменить «только во втором» на «везде». Такое ловит линтер.
 */
export function normalizePasses(model, structure = repeatStructure(model.plain)) {
  const out = []
  let i = 0
  while (i < model.chords.length) {
    const at = model.chords[i].at
    let j = i
    while (j < model.chords.length && model.chords[j].at === at) j++
    out.push(...normalizeCluster(model.chords.slice(i, j), enclosingRepeat(at, structure)))
    i = j
  }
  return { ...model, chords: out }
}

function normalizeCluster(cluster, repeat) {
  if (!repeat || !cluster.some((c) => c.passes)) return cluster
  const count = repeat.count
  // Номер вне повтора (`{3:F}` в `/…/2р.`) не попал бы ни в один проход, и
  // сведение молча выбросило бы аккорд. Это ошибка данных — её показывает
  // линтер, а редактор её не трогает
  const outOfRange = cluster.some(
    (c) => c.passes && passList(c.passes).some((p) => p < 1 || p > count)
  )
  if (outOfRange) return cluster

  const covered = cluster.map((c) => {
    if (!c.passes) return c
    const list = passList(c.passes)
    const all = Array.from({ length: count }, (_, k) => k + 1).every((p) => list.includes(p))
    return all ? { ...c, passes: null } : c
  })

  const key = (c) => `${c.inline ? '_' : ''}${c.text}`
  const sequence = (pass) => covered
    .filter((c) => !c.passes || passList(c.passes).includes(pass))
    .map(key)
    .join('\u0000')

  const first = sequence(1)
  for (let pass = 2; pass <= count; pass++) {
    if (sequence(pass) !== first) return covered
  }
  return covered
    .filter((c) => !c.passes || passList(c.passes).includes(1))
    .map((c) => (c.passes ? { ...c, passes: null } : c))
}
