import { describe, it, expect } from 'vitest'
import { parseViewHash, viewHash } from './viewState.js'

describe('viewHash — что видно на экране, в адрес', () => {
  it('умолчания не пишутся: пустой поиск, фильтр «Все», нет песни — пустой хеш', () => {
    expect(viewHash({ song: null, filter: 'all', query: '' })).toBe('')
    expect(viewHash({ song: null, filter: 'all', query: '   ' })).toBe('')
  })

  it('песня, фильтр и поиск', () => {
    expect(viewHash({ song: '0005.txt', filter: 'mine', query: 'спаситель' }))
      .toBe('#song=0005.txt&filter=mine&q=%D1%81%D0%BF%D0%B0%D1%81%D0%B8%D1%82%D0%B5%D0%BB%D1%8C')
  })

  it('поиск с пробелами и & не ломает разбор', () => {
    const hash = viewHash({ song: null, filter: 'all', query: 'а & б' })
    expect(parseViewHash(hash, ['all']).query).toBe('а & б')
  })
})

describe('parseViewHash — адрес в состояние', () => {
  const FILTERS = ['all', 'free', 'mine', 'submitted']

  it('обратна viewHash', () => {
    const view = { song: '0005.txt', filter: 'mine', query: 'спаситель' }
    expect(parseViewHash(viewHash(view), FILTERS)).toEqual(view)
  })

  it('пустой или чужой хеш — умолчания', () => {
    expect(parseViewHash('', FILTERS)).toEqual({ song: null, filter: 'all', query: '' })
    expect(parseViewHash('#', FILTERS)).toEqual({ song: null, filter: 'all', query: '' })
    expect(parseViewHash('#что-то-своё', FILTERS)).toEqual({ song: null, filter: 'all', query: '' })
  })

  it('фильтр другого режима (из файла в таблицу) — «Все»', () => {
    expect(parseViewHash('#filter=edited', FILTERS).filter).toBe('all')
  })

  it('имя песни — только как в бандле: NNNN.txt', () => {
    expect(parseViewHash('#song=0012.txt', FILTERS).song).toBe('0012.txt')
    expect(parseViewHash('#song=../etc', FILTERS).song).toBeNull()
    expect(parseViewHash('#song=12', FILTERS).song).toBeNull()
  })
})
