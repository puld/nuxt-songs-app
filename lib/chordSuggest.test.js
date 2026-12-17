import { describe, it, expect } from 'vitest'
import { songChordsByFrequency, diatonicChords, GRID_COLUMNS, GRID_ROOTS } from './chordSuggest'

describe('songChordsByFrequency', () => {
  it('по частоте, при равенстве — по первому появлению', () => {
    expect(songChordsByFrequency('{G}а{C}б{G}в{D}г{C}д{G}')).toEqual(['G', 'C', 'D'])
  })

  it('пометка прохода и инлайн не различают аккорды', () => {
    expect(songChordsByFrequency('/{2:Dm}а{_Dm}б{Am} /2р.')).toEqual(['Dm', 'Am'])
  })

  it('без аккордов — пусто', () => {
    expect(songChordsByFrequency('текст')).toEqual([])
  })
})

describe('songChordsByFrequency и модуляция', () => {
  it('пометка модуляции в подсказки не попадает', () => {
    expect(songChordsByFrequency('{mod:+1}{G}а{C}б')).toEqual(['G', 'C'])
  })
})

describe('diatonicChords', () => {
  it('до мажор', () => {
    expect(diatonicChords('C')).toEqual(['C', 'Dm', 'Em', 'F', 'G', 'G7', 'Am'])
  })

  it('ля минор — с гармонической доминантой', () => {
    expect(diatonicChords('Am')).toEqual(['Am', 'C', 'Dm', 'Em', 'E', 'E7', 'F', 'G'])
  })

  it('первый аккорд — в немецкой записи: B — си-бемоль, H — си', () => {
    // Си-бемоль — обоими написаниями сетки, остальное диезами, как в сетке
    expect(diatonicChords('B')).toEqual(['A#', 'B', 'Cm', 'Dm', 'D#', 'F', 'F7', 'Gm'])
    expect(diatonicChords('Hm')).toEqual(['Hm', 'D', 'Em', 'F#m', 'F#', 'F#7', 'G', 'A'])
    expect(diatonicChords('E')).toEqual(['E', 'F#m', 'G#m', 'A', 'H', 'H7', 'C#m'])
  })

  it('си-бемоль в миноре подсвечивается обеими кнопками', () => {
    expect(diatonicChords('Dm')).toEqual(['Dm', 'F', 'Gm', 'Am', 'A', 'A7', 'A#', 'B', 'C'])
  })

  it('maj7 — мажор, а не минор', () => {
    expect(diatonicChords('Fmaj7')[0]).toBe('F')
  })

  it('с басом и суффиксом — по корню', () => {
    expect(diatonicChords('G7/H')[0]).toBe('G')
  })

  it('неразобранное и пустое — пусто', () => {
    expect(diatonicChords('N.C.')).toEqual([])
    expect(diatonicChords(undefined)).toEqual([])
  })
})

describe('сетка всплывашки', () => {
  it('немецкая запись: 13 кнопок, си-бемоль — A# и B под одной подписью', () => {
    expect(GRID_ROOTS).toEqual(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B', 'H'])
    expect(GRID_COLUMNS).toHaveLength(12)
    expect(GRID_COLUMNS.find((c) => c.roots.length === 2)).toEqual({ note: 'си♭', black: true, roots: ['A#', 'B'] })
  })

  it('чёрные клавиши — диезы и си-бемоль, как на фортепиано', () => {
    expect(GRID_COLUMNS.filter((c) => c.black).map((c) => c.note)).toEqual(['до♯', 'ре♯', 'фа♯', 'соль♯', 'си♭'])
  })
})
