import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { partView, nearestBoundary } from './chordEditView'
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
    expect(byChar('р')).toBe('repeat-marker')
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
