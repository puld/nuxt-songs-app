import { describe, it, expect } from 'vitest'
import { chordToEnglish, chordToGerman, textToEnglish, textToGerman, parseGermanChord } from './chordNotation.js'

describe('chordToEnglish — немецкая запись → файл песни', () => {
  it('B — си-бемоль, H — си', () => {
    expect(chordToEnglish('B')).toBe('Bb')
    expect(chordToEnglish('H')).toBe('B')
    expect(chordToEnglish('Hm')).toBe('Bm')
    expect(chordToEnglish('H7')).toBe('B7')
    expect(chordToEnglish('Bm')).toBe('Bbm')
  })

  it('бас переводится так же, как корень', () => {
    expect(chordToEnglish('G/H')).toBe('G/B')
    expect(chordToEnglish('Gm/B')).toBe('Gm/Bb')
    expect(chordToEnglish('B/F')).toBe('Bb/F')
  })

  it('Bb (набрано по-английски) остаётся си-бемолем, B# по-немецки — си', () => {
    expect(chordToEnglish('Bb')).toBe('Bb')
    expect(chordToEnglish('B#')).toBe('B')
    expect(chordToEnglish('Hb')).toBe('Bb')
  })

  it('остальные ноты и суффиксы не трогает', () => {
    for (const c of ['C', 'A#', 'D#m', 'Am7(b5)', 'Ebmaj7', 'F#7/C#', 'Gsus4']) {
      expect(chordToEnglish(c)).toBe(c)
    }
  })

  it('нераспознанное — как есть', () => {
    expect(chordToEnglish('N.C.')).toBe('N.C.')
    expect(chordToEnglish('')).toBe('')
  })
})

describe('chordToGerman — файл песни → немецкая запись', () => {
  it('B — H, Bb — B, басы тоже', () => {
    expect(chordToGerman('B')).toBe('H')
    expect(chordToGerman('Bb')).toBe('B')
    expect(chordToGerman('Bbm7')).toBe('Bm7')
    expect(chordToGerman('G/B')).toBe('G/H')
    expect(chordToGerman('Eb/Bb')).toBe('Eb/B')
  })

  it('A# и прочие ноты не меняются', () => {
    for (const c of ['A#', 'C', 'F#m', 'Ab']) expect(chordToGerman(c)).toBe(c)
  })

  it('уже немецкий аккорд с H повторно не переводится', () => {
    expect(chordToGerman('H7')).toBe('H7')
    expect(chordToGerman('G/H')).toBe('G/H')
  })

  it('туда и обратно — то же самое', () => {
    for (const c of ['B', 'H', 'Hm', 'G/H', 'B7', 'A#', 'Cm']) {
      expect(chordToGerman(chordToEnglish(c))).toBe(c)
    }
    for (const c of ['B', 'Bb', 'Bbm', 'G/B', 'F#']) {
      expect(chordToEnglish(chordToGerman(c))).toBe(c)
    }
  })
})

describe('перевод размеченного текста', () => {
  it('пометка прохода и инлайн сохраняются, текст не трогается', () => {
    expect(textToEnglish('По лес{Am}ам и по{B}лям {2:_H7}Бог'))
      .toBe('По лес{Am}ам и по{Bb}лям {2:_B7}Бог')
    expect(textToGerman('По лес{Am}ам и по{Bb}лям {1,3:B7}Бог'))
      .toBe('По лес{Am}ам и по{B}лям {1,3:H7}Бог')
  })

  it('буквы B и H в словах не задеваются', () => {
    expect(textToEnglish('Bethlehem {H}')).toBe('Bethlehem {B}')
  })

  it('пустой текст', () => {
    expect(textToEnglish('')).toBe('')
    expect(textToGerman(undefined)).toBe('')
  })
})

describe('parseGermanChord', () => {
  it('H разбирается как си, B — как си-бемоль', () => {
    expect(parseGermanChord('H7')).toMatchObject({ root: 'B', suffix: '7' })
    expect(parseGermanChord('Bm')).toMatchObject({ root: 'Bb', suffix: 'm' })
  })

  it('не аккорд — null', () => {
    expect(parseGermanChord('N.C.')).toBeNull()
    expect(parseGermanChord('Х')).toBeNull()
  })
})
