import { describe, it, expect } from 'vitest'
import { songChordsByFrequency, diatonicChords } from './chordSuggest'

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

describe('diatonicChords', () => {
  it('до мажор', () => {
    expect(diatonicChords('C')).toEqual(['C', 'Dm', 'Em', 'F', 'G', 'G7', 'Am'])
  })

  it('ля минор — с гармонической доминантой', () => {
    expect(diatonicChords('Am')).toEqual(['Am', 'C', 'Dm', 'Em', 'E', 'E7', 'F', 'G'])
  })

  it('бемольная тональность в написании сетки', () => {
    // Диезами, как в сетке: на гитаре диез проще
    expect(diatonicChords('Bb')).toEqual(['A#', 'Cm', 'Dm', 'D#', 'F', 'F7', 'Gm'])
  })

  it('maj7 — мажор, а не минор', () => {
    expect(diatonicChords('Fmaj7')[0]).toBe('F')
  })

  it('с басом и суффиксом — по корню', () => {
    expect(diatonicChords('G7/B')[0]).toBe('G')
  })

  it('неразобранное и пустое — пусто', () => {
    expect(diatonicChords('N.C.')).toEqual([])
    expect(diatonicChords(undefined)).toEqual([])
  })
})
