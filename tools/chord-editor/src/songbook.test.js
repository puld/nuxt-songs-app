import { describe, it, expect, vi } from 'vitest'
import { chordMarks, songbookIndex, inSongbook, songbookUrlFromUrl, loadSongbookIndex, SONGBOOK_URL } from './songbook.js'

const song = (n, ...contents) => ({ n, title: `Песня ${n}`, variants: [{ label: '', body: contents.map((content, id) => ({ type: 'verse', id, n: id + 1, content })) }] })

describe('chordMarks', () => {
  it('собирает разметку по порядку, текст отбрасывает', () => {
    expect(chordMarks('{C}Бла{G}го\n{mod:+2}сло{2:Dm}вен{_Am}')).toBe('{C}{G}{mod:+2}{2:Dm}{_Am}')
  })
  it('без разметки — пустая строка', () => {
    expect(chordMarks('просто текст')).toBe('')
    expect(chordMarks(undefined)).toBe('')
  })
})

describe('songbookIndex', () => {
  it('склеивает разметку всех частей и вариантов, песни без аккордов пропускает', () => {
    const json = {
      songs: [
        song(5, '{C}раз', '{G}два'),
        { n: 6, variants: [{ body: [{ content: '{Am}а' }] }, { body: [{ content: '{E}б' }] }] },
        song(7, 'без аккордов'),
      ],
    }
    const index = songbookIndex(json)
    expect(index.get(5)).toBe('{C}{G}')
    expect(index.get(6)).toBe('{Am}{E}')
    expect(index.has(7)).toBe(false)
  })
  it('старая форма песни — body без вариантов', () => {
    expect(songbookIndex({ songs: [{ n: 1, body: [{ content: '{D}x' }] }] }).get(1)).toBe('{D}')
  })
})

describe('inSongbook', () => {
  const index = songbookIndex({ songs: [song(5, '{Bb}О {B7}Спа{2:F#m}си{mod:+1}тель', 'Те{_Eb}кст')] })
  const sheet = '#5 О Спаситель\n\n1. {B}О {H7}Спа{2:F#m}си{mod:+1}тель\n2. Те{_Eb}кст'

  it('совпали аккорды — в песеннике; немецкая нотация таблицы переводится', () => {
    expect(inSongbook(index, 5, sheet)).toBe(true)
  })
  it('текст правили в репозитории — всё равно в песеннике', () => {
    expect(inSongbook(index, 5, sheet.replace('Те', 'Тот'))).toBe(true)
  })
  it('аккорды поправили после выгрузки — ждёт выгрузки', () => {
    expect(inSongbook(index, 5, sheet.replace('{H7}', '{H}'))).toBe(false)
  })
  it('в песеннике песни с аккордами нет — ждёт выгрузки', () => {
    expect(inSongbook(index, 9, '#9 x\n\n1. {C}a')).toBe(false)
  })
  it('сданный текст без аккордов не считается выгруженным', () => {
    expect(inSongbook(new Map([[3, '']]), 3, '#3 x\n\n1. a')).toBe(false)
  })
  it('песенник не загружен — null, а не «ждёт выгрузки»', () => {
    expect(inSongbook(null, 5, sheet)).toBe(null)
  })
})

describe('адрес и загрузка песенника', () => {
  it('по умолчанию — опубликованный песенник, ?songbook= переопределяет', () => {
    expect(songbookUrlFromUrl('?key=a')).toBe(SONGBOOK_URL)
    expect(songbookUrlFromUrl('?key=a&songbook=http%3A%2F%2Fx%2Fs.json')).toBe('http://x/s.json')
  })
  it('загружает и строит индекс, запрос ревалидируется', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({ songs: [song(1, '{C}a')] }) }))
    const index = await loadSongbookIndex('u', fetchImpl)
    expect(index.get(1)).toBe('{C}')
    expect(fetchImpl).toHaveBeenCalledWith('u', { cache: 'no-cache' })
  })
  it('ошибка сети или HTTP — null, без исключения', async () => {
    expect(await loadSongbookIndex('u', async () => { throw new Error('offline') })).toBe(null)
    expect(await loadSongbookIndex('u', async () => ({ ok: false }))).toBe(null)
  })
})
