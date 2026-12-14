import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { partView, nearestBoundary, passRepeatIds } from './chordEditView'
import { parseChordText } from './chordEditModel'
import { songFileParts } from './songFileParts'

const SONGS_DIR = join(__dirname, '..', 'songs-data', 'songs')

/** Первая часть первого варианта файла. */
function view(file) {
  const model = parseChordText(file)
  const part = songFileParts(model.plain).variants[0].parts[0]
  return { model, ...partView(model.plain, model.chords, part) }
}

/** Токены в строку: `|` — граница строки, `[C G]` — кластер, `[_C G]` — кластер в паузе. */
const show = (tokens) => tokens.map((t) => {
  if (t.kind === 'char') return t.ch
  if (t.kind === 'br') return '|'
  if (t.kind === 'repeat-toggle') return `${t.expanded ? '«' : '»'}${t.text}`
  if (t.kind === 'pass') return `<${t.n}>`
  if (t.kind === 'sep') return '·'
  return `[${t.pause ? '_' : ''}${t.chords.map((c) => c.text).join(' ')}]`
}).join('')

describe('partView', () => {
  it('символы знают своё смещение в файле', () => {
    const { model, tokens } = view('#1 А\n\n1. Бо{C}же\n  Слы\n')
    const chars = tokens.filter((t) => t.kind === 'char')
    for (const t of chars) expect(model.plain[t.src]).toBe(t.ch)
    expect(show(tokens)).toBe('Бо[C]же|Слы')
  })

  it('кластер на слоге и в паузе, пауза в конце строки и части', () => {
    const { tokens } = view('#1 А\n\n1. {C}{G}да{Am} нет{F}\nещё{D}')
    expect(show(tokens)).toBe('[C G]да[_Am] нет[_F]|ещё[_D]')
  })

  it('классы повтора и маркеров — как разметка приложения', () => {
    const { tokens } = view('#1 А\n\n1. а /б /в /2р. /3р.')
    const cls = Object.fromEntries(tokens.filter((t) => t.kind === 'char' && t.ch.trim()).map((t) => [t.ch + t.src, t.cls]))
    const byChar = (ch) => tokens.find((t) => t.ch === ch).cls
    expect(byChar('а')).toBe('')
    expect(byChar('б')).toBe('repeat')
    expect(byChar('в')).toBe('repeat repeat-depth-1')
    expect(tokens.find((t) => t.ch === '/').cls).toBe('repeat-marker')
    // Закрывающие маркеры — кнопки разворота, а не символы
    expect(tokens.filter((t) => t.kind === 'repeat-toggle').map((t) => t.text)).toEqual(['/2р.', '/3р.'])
    // «/1р.» развернуть нечего — остаётся символами маркера
    expect(view('#1 А\n\n1. /а/1р.').tokens.find((t) => t.ch === 'р').cls).toBe('repeat-marker')
    expect(Object.keys(cls).length).toBeGreaterThan(0)
  })

  it('аккорд перед закрывающим маркером — пауза', () => {
    const { tokens } = view('#1 А\n\n1. /да{Am}/2р.')
    expect(tokens.find((t) => t.kind === 'cluster').pause).toBe(true)
  })

  it('ремарка: скобки сняты, текст с классом', () => {
    const { tokens } = view('#1 А\n\n1. да [тихо] нет')
    expect(show(tokens)).toBe('да тихо нет')
    expect(tokens.find((t) => t.ch === 'т').cls).toBe('stage-direction')
  })

  it('snap и kind работают в файловых смещениях', () => {
    const file = '#1 А\n\n1. а /бв /2р.'
    const { model, snap, kind } = view(file)
    const slash = model.plain.indexOf('/')
    expect(snap(slash)).toBe(slash + 1)
    expect(kind(slash + 1)).toBe('syllable')
    expect(kind(model.plain.indexOf(' /2'))).toBe('pause')
    expect(kind(model.plain.indexOf('2р'))).toBe('invalid')
  })

  it('весь сборник: каждый аккорд выводится ровно один раз', () => {
    const broken = []
    for (const file of readdirSync(SONGS_DIR).filter((f) => f.endsWith('.txt'))) {
      const model = parseChordText(readFileSync(join(SONGS_DIR, file), 'utf8'))
      const song = songFileParts(model.plain)
      const shown = song.variants.flatMap((v) => v.parts.flatMap((p) => partView(model.plain, model.chords, p).tokens))
        .filter((t) => t.kind === 'cluster').flatMap((t) => t.chords.map((c) => c.id))
      if (shown.length !== model.chords.length || new Set(shown).size !== shown.length) broken.push(file)
    }
    expect(broken).toEqual([])
  })
})

describe('partView — развёрнутый повтор', () => {
  /** Вид части с развёрнутыми повторами — по номерам повторов в порядке начала. */
  function expandedView(file, which = 'all') {
    const model = parseChordText(file)
    const part = songFileParts(model.plain).variants[0].parts[0]
    // По порядку начала повтора: кнопки стоят у закрывающих маркеров, и
    // внутренний повтор закрывается раньше внешнего
    const ids = partView(model.plain, model.chords, part).tokens.filter((t) => t.kind === 'repeat-toggle').map((t) => t.id).sort((a, b) => a - b)
    const expanded = new Set(which === 'all' ? ids : which.map((i) => ids[i]))
    return { model, ...partView(model.plain, model.chords, part, { expanded }) }
  }

  it('свёрнутый повтор — закрывающий маркер и есть кнопка «развернуть»', () => {
    const { tokens } = view('#1 А\n\n1. а /б в/2р. г')
    expect(show(tokens)).toBe('а /б в»/2р. г')
  })

  it('однострочный: копии через пробел, маркеры скрыты, у копии свои аккорды', () => {
    const { tokens } = expandedView('#1 А\n\n1. а /{G}б {2:Dm}в/2р. г')
    expect(show(tokens)).toBe('а <1>[G]б в·<2>[G]б [Dm]в«/2р. г')
    const dm = tokens.find((t) => t.kind === 'cluster' && t.chords[0].text === 'Dm')
    expect(dm).toMatchObject({ bare: true })
    // У символов копии — её проход и ключ; ключи копий разные
    const b = tokens.filter((t) => t.kind === 'char' && t.ch === 'б')
    expect(b.map((t) => t.pass)).toEqual([1, 2])
    expect(new Set(b.map((t) => t.copy)).size).toBe(2)
    // Вне повтора прохода нет
    expect(tokens.find((t) => t.ch === 'г')).toMatchObject({ pass: null, copy: '' })
  })

  it('повтор на всю строку — копии с новой строки, хоть он и однострочный', () => {
    const { tokens } = expandedView('#1 А\n\n1. раз\n/{G}два /2р.\nтри')
    expect(show(tokens)).toBe('раз|<1>[G]два |<2>[G]два «/2р.|три')
  })

  it('свернуть можно, только если у проходов нет своих аккордов', () => {
    const common = expandedView('#1 А\n\n1. /{G}а/2р.').tokens.find((t) => t.kind === 'repeat-toggle')
    expect(common).toMatchObject({ expanded: true, collapsible: true })
    const own = expandedView('#1 А\n\n1. /{2:G}а/2р.').tokens.find((t) => t.kind === 'repeat-toggle')
    expect(own).toMatchObject({ expanded: true, collapsible: false })
    // Пометка во вложенном повторе — его, а не внешнего: внешний свернуть можно
    const nested = expandedView('#1 А\n\n1. /а /{2:G}б /3р. в/2р.', [0]).tokens.filter((t) => t.kind === 'repeat-toggle' && t.expanded)
    expect(nested).toHaveLength(1)
    expect(nested[0].collapsible).toBe(true)
  })

  it('многострочный: копии через перенос строки', () => {
    const { tokens } = expandedView('#1 А\n\n1. /а\nб /3р.')
    expect(show(tokens)).toBe('<1>а|б |<2>а|б |<3>а|б «/3р.')
    const seps = tokens.filter((t) => t.kind === 'br' && t.src === null)
    expect(seps).toHaveLength(2)
  })

  it('пометка вне копии своего прохода не показывается; общий — в каждой', () => {
    const { tokens } = expandedView('#1 А\n\n1. /{C}а {1:F}б/2р.')
    const clusters = tokens.filter((t) => t.kind === 'cluster').map((t) => t.chords.map((c) => c.text).join(' '))
    expect(clusters).toEqual(['C', 'F', 'C'])
  })

  it('вложенный повтор внутри развёрнутого: проход его не касается, пометки — с префиксом', () => {
    const { tokens } = expandedView('#1 А\n\n1. /а /{2:G}б /3р. в/2р.', [0])
    const inner = tokens.filter((t) => t.kind === 'char' && t.ch === 'б')
    expect(inner.map((t) => t.pass)).toEqual([null, null])
    expect(tokens.filter((t) => t.kind === 'cluster').every((t) => t.bare === false)).toBe(true)
    expect(tokens.filter((t) => t.kind === 'char' && t.ch === 'а').map((t) => t.pass)).toEqual([1, 2])
  })

  it('повтор «1р.» не разворачивается — кнопки нет', () => {
    const { tokens } = view('#1 А\n\n1. /а/1р.')
    expect(tokens.some((t) => t.kind === 'repeat-toggle')).toBe(false)
  })

  it('passRepeatIds: раскрыть при открытии те, где есть свои пометки проходов', () => {
    const model = parseChordText('#1 А\n\n1. /{2:G}а/2р. /б/2р. /в /{2:C}г /2р. /2р.')
    const part = songFileParts(model.plain).variants[0].parts[0]
    const toggles = partView(model.plain, model.chords, part).tokens.filter((t) => t.kind === 'repeat-toggle').map((t) => t.id).sort((a, b) => a - b)
    // Повторы по началу: /а/, /б/, внешний /в…/, внутренний /г/ — пометки только у первого и внутреннего
    const ids = passRepeatIds(model.plain, model.chords, part)
    expect(ids.sort((x, y) => x - y)).toEqual([toggles[0], toggles[3]].sort((x, y) => x - y))
  })

  it('весь сборник: при всех развёрнутых повторах каждый аккорд виден хотя бы в одной копии', () => {
    const lost = []
    for (const file of readdirSync(SONGS_DIR).filter((f) => f.endsWith('.txt'))) {
      const model = parseChordText(readFileSync(join(SONGS_DIR, file), 'utf8'))
      const song = songFileParts(model.plain)
      for (const part of song.variants.flatMap((v) => v.parts)) {
        const ids = partView(model.plain, model.chords, part).tokens.filter((t) => t.kind === 'repeat-toggle').map((t) => t.id)
        const view = partView(model.plain, model.chords, part, { expanded: new Set(ids) })
        const shown = new Set(view.tokens.filter((t) => t.kind === 'cluster').flatMap((t) => t.chords.map((c) => c.id)))
        const own = partView(model.plain, model.chords, part).tokens.filter((t) => t.kind === 'cluster').flatMap((t) => t.chords.map((c) => c.id))
        if (own.some((id) => !shown.has(id))) lost.push(file)
      }
    }
    expect(lost).toEqual([])
  })
})

describe('nearestBoundary — позиция по координате, когда под курсором не буква', () => {
  // Две строки по три буквы шириной 10px: строка 1 — y 40..60, строка 2 — y 100..120
  const box = (src, i, top) => ({ src, left: i * 10, right: i * 10 + 10, top, bottom: top + 20 })
  const boxes = [box(0, 0, 40), box(1, 1, 40), box(2, 2, 40), box(4, 0, 100), box(5, 1, 100), box(6, 2, 100)]

  it('над строкой (строка аккордов) — эта строка, а не предыдущая', () => {
    expect(nearestBoundary(boxes, 12, 80)).toEqual({ src: 5, after: false })
    expect(nearestBoundary(boxes, 12, 5)).toEqual({ src: 1, after: false })
  })

  it('на самой строке — она же; правее середины буквы — граница после', () => {
    expect(nearestBoundary(boxes, 18, 50)).toEqual({ src: 1, after: true })
  })

  it('ниже последней строки — последняя строка', () => {
    expect(nearestBoundary(boxes, 2, 500)).toEqual({ src: 4, after: false })
  })

  it('за концом строки — последняя буква, граница после', () => {
    expect(nearestBoundary(boxes, 90, 110)).toEqual({ src: 6, after: true })
  })

  it('доли пикселя по вертикали не рвут строку', () => {
    const jitter = [box(0, 0, 40), { ...box(1, 1, 40), top: 41.5, bottom: 61.5 }]
    expect(nearestBoundary(jitter, 12, 20)).toEqual({ src: 1, after: false })
  })

  it('нет букв — null', () => {
    expect(nearestBoundary([], 0, 0)).toBeNull()
  })
})
