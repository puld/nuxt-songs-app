import { describe, it, expect } from 'vitest'
import { staleReason, staleDraftNotice } from './draftNotice.js'

const song = (over = {}) => ({ name: '0055.txt', number: 55, title: 'Свет', status: 'claimed', mine: true, assignee: 'Анна', rev: 3, ...over })

describe('staleReason — почему правка черновика не подставлена', () => {
  it('своя взятая песня той же версии — подставляется', () => {
    expect(staleReason(song(), { rev: 3 })).toBe('')
  })
  it('песни нет в таблице', () => {
    expect(staleReason(undefined, { rev: 3 })).toBe('её больше нет в таблице')
  })
  it('песню вернули в свободные', () => {
    expect(staleReason(song({ status: 'free', mine: false }), { rev: 3 })).toBe('песню вернули в свободные')
  })
  it('песня сдана', () => {
    expect(staleReason(song({ status: 'submitted' }), { rev: 3 })).toBe('песня уже сдана')
  })
  it('песню взял другой помощник — названо кто', () => {
    expect(staleReason(song({ mine: false, assignee: 'Иван' }), { rev: 3 })).toBe('песню размечает Иван')
  })
  it('своя, но версия строки другая — песню изменили', () => {
    expect(staleReason(song({ rev: 5 }), { rev: 3 })).toBe('песню изменили в таблице')
  })
})

describe('staleDraftNotice — текст предупреждения', () => {
  it('нечего сказать — пустая строка', () => {
    expect(staleDraftNotice([])).toBe('')
  })
  it('одна песня — номер, название, причина и что делать', () => {
    const text = staleDraftNotice([{ name: '0055.txt', song: song(), reason: 'песню вернули в свободные' }])
    expect(text).toContain('песни 55 «Свет»')
    expect(text).toContain('песню вернули в свободные')
    expect(text).toContain('возьмите её в работу')
  })
  it('несколько песен — каждая со своей причиной; песню без записи в таблице называет по файлу', () => {
    const text = staleDraftNotice([
      { name: '0055.txt', song: song(), reason: 'песню вернули в свободные' },
      { name: '0099.txt', reason: 'её больше нет в таблице' },
    ])
    expect(text).toContain('2 песен')
    expect(text).toContain('55 «Свет» — песню вернули в свободные')
    expect(text).toContain('0099.txt — её больше нет в таблице')
  })
})
