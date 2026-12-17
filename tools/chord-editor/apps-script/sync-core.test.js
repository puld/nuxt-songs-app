import { describe, it, expect, beforeEach } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { syncHandle, syncStripChords, syncNewHelper, syncIsExecUrl, syncHelperLink, syncRevokeHelper, syncFreeSong } = require('./sync-core.js')

const NOW = '2026-12-14T12:00:00.000Z'
const TEXT = '#3 Боже\n\n1. Боже! Слышать'

let db
const call = (key, action, extra = {}) => syncHandle(db, { key, action, ...extra }, NOW)
const row = (name = '0003.txt') => db.songs.find((s) => s.name === name)

beforeEach(() => {
  db = {
    helpers: [
      { key: 'k-anna', name: 'Анна', role: 'helper' },
      { key: 'k-ivan', name: 'Иван', role: 'helper' },
      { key: 'k-admin', name: 'Леонид', role: 'admin' },
    ],
    songs: [{ name: '0003.txt', status: 'free', assignee: '', rev: 1, updatedAt: '', text: TEXT }],
    meta: {},
  }
})

describe('доступ', () => {
  it('неизвестный или пустой ключ — отказ', () => {
    expect(call('чужой', 'list').response).toMatchObject({ ok: false, code: 'auth' })
    expect(call('', 'list').response).toMatchObject({ ok: false, code: 'auth' })
  })

  it('whoami', () => {
    expect(call('k-anna', 'whoami').response).toEqual({ ok: true, name: 'Анна', role: 'helper' })
  })

  it('seed и export — только админу', () => {
    expect(call('k-anna', 'seed', { songs: [] }).response.code).toBe('forbidden')
    expect(call('k-anna', 'export').response.code).toBe('forbidden')
  })

  it('неизвестное действие', () => {
    expect(call('k-anna', 'drop').response.code).toBe('bad-action')
  })
})

describe('list', () => {
  it('ключ исполнителя не раскрывается, только имя и признак «моя»', () => {
    call('k-anna', 'claim', { name: '0003.txt' })
    const [song] = call('k-ivan', 'list').response.songs
    expect(song).toMatchObject({ status: 'claimed', assignee: 'Анна', mine: false })
    expect(JSON.stringify(song)).not.toContain('k-anna')
    expect(call('k-anna', 'list').response.songs[0].mine).toBe(true)
  })

  it('text: false — без текстов (лёгкое обновление статусов)', () => {
    expect(call('k-anna', 'list', { text: false }).response.songs[0].text).toBeUndefined()
    expect(call('k-anna', 'list').response.songs[0].text).toBe(TEXT)
  })
})

describe('claim / release', () => {
  it('свободную берёт любой, версия растёт', () => {
    const { response, changed } = call('k-anna', 'claim', { name: '0003.txt' })
    expect(response.ok).toBe(true)
    expect(response.song).toMatchObject({ status: 'claimed', mine: true, rev: 2, text: TEXT })
    expect(changed).toEqual(['0003.txt'])
  })

  it('взятую другим — нельзя, с именем того, кто взял', () => {
    call('k-anna', 'claim', { name: '0003.txt' })
    expect(call('k-ivan', 'claim', { name: '0003.txt' }).response).toMatchObject({ ok: false, code: 'taken', error: expect.stringContaining('Анна') })
  })

  it('повторный claim своей — без изменений', () => {
    call('k-anna', 'claim', { name: '0003.txt' })
    const { response, changed } = call('k-anna', 'claim', { name: '0003.txt' })
    expect(response.ok).toBe(true)
    expect(changed).toEqual([])
    expect(row().rev).toBe(2)
  })

  it('release — только владелец или админ', () => {
    call('k-anna', 'claim', { name: '0003.txt' })
    expect(call('k-ivan', 'release', { name: '0003.txt' }).response.code).toBe('forbidden')
    expect(call('k-admin', 'release', { name: '0003.txt' }).response.ok).toBe(true)
    expect(row()).toMatchObject({ status: 'free', assignee: '' })
  })

  it('нет такой песни', () => {
    expect(call('k-anna', 'claim', { name: '9999.txt' }).response.code).toBe('not-found')
  })
})

describe('submit', () => {
  const marked = '#3 Боже\n\n1. {C}Бо{G}же! Слышать'

  it('сдача своей взятой песни с верной версией', () => {
    const rev = call('k-anna', 'claim', { name: '0003.txt' }).response.song.rev
    const { response, changed } = call('k-anna', 'submit', { name: '0003.txt', rev, text: marked })
    expect(response).toMatchObject({ ok: true, song: { status: 'submitted', rev: rev + 1 } })
    expect(row().text).toBe(marked)
    expect(changed).toEqual(['0003.txt'])
  })

  it('устаревшая версия — конфликт, текст не тронут', () => {
    call('k-anna', 'claim', { name: '0003.txt' })
    expect(call('k-anna', 'submit', { name: '0003.txt', rev: 1, text: marked }).response.code).toBe('conflict')
    expect(row().text).toBe(TEXT)
  })

  it('текст длиннее ячейки таблицы — отказ', () => {
    const rev = call('k-anna', 'claim', { name: '0003.txt' }).response.song.rev
    const long = TEXT + '{C}'.repeat(20000)
    expect(call('k-anna', 'submit', { name: '0003.txt', rev, text: long }).response.code).toBe('too-long')
  })

  it('изменён текст, а не только аккорды — отказ', () => {
    const rev = call('k-anna', 'claim', { name: '0003.txt' }).response.song.rev
    const broken = '#3 Боже\n\n1. {C}Боже! Слушать'
    expect(call('k-anna', 'submit', { name: '0003.txt', rev, text: broken }).response.code).toBe('text-changed')
  })

  it('чужую или не взятую — нельзя', () => {
    expect(call('k-anna', 'submit', { name: '0003.txt', rev: 1, text: marked }).response.code).toBe('forbidden')
    const rev = call('k-anna', 'claim', { name: '0003.txt' }).response.song.rev
    expect(call('k-ivan', 'submit', { name: '0003.txt', rev, text: marked }).response.code).toBe('forbidden')
  })

  it('сданную может снова взять автор', () => {
    const rev = call('k-anna', 'claim', { name: '0003.txt' }).response.song.rev
    call('k-anna', 'submit', { name: '0003.txt', rev, text: marked })
    const again = call('k-anna', 'claim', { name: '0003.txt' }).response
    expect(again).toMatchObject({ ok: true, song: { status: 'claimed', text: marked } })
  })

  it('сданную чужую может взять на исправление другой помощник — с аккордами автора', () => {
    const rev = call('k-anna', 'claim', { name: '0003.txt' }).response.song.rev
    call('k-anna', 'submit', { name: '0003.txt', rev, text: marked })
    const fix = call('k-ivan', 'claim', { name: '0003.txt' }).response
    expect(fix).toMatchObject({ ok: true, song: { status: 'claimed', assignee: 'Иван', mine: true, text: marked } })
    // Теперь песня у Ивана: Анна её не перехватит, пока он правит
    expect(call('k-anna', 'claim', { name: '0003.txt' }).response).toMatchObject({ ok: false, code: 'taken', error: expect.stringContaining('Иван') })
  })
})

describe('seed / export', () => {
  it('seed добавляет только новые песни с корректным именем', () => {
    const { response, changed } = call('k-admin', 'seed', {
      songs: [
        { name: '0003.txt', text: 'другой' },
        { name: '0004.txt', text: '#4 Песня' },
        { name: 'мусор', text: 'x' },
      ],
    })
    expect(response).toEqual({ ok: true, added: 1, total: 2, base: undefined })
    expect(changed).toEqual(['0004.txt'])
    expect(row().text).toBe(TEXT)
    expect(row('0004.txt')).toMatchObject({ status: 'free', rev: 1 })
  })

  it('коммит заливки записывается первой заливкой и не сдвигается', () => {
    const first = call('k-admin', 'seed', { base: 'abc1234', songs: [] })
    expect(first.metaChanged).toBe(true)
    const second = call('k-admin', 'seed', { base: 'def5678', songs: [] })
    expect(second.metaChanged).toBe(false)
    expect(call('k-admin', 'export').response.base).toBe('abc1234')
  })

  it('export отдаёт только сданные, с текстом и именем автора', () => {
    const rev = call('k-anna', 'claim', { name: '0003.txt' }).response.song.rev
    expect(call('k-admin', 'export').response.songs).toEqual([])
    call('k-anna', 'submit', { name: '0003.txt', rev, text: '#3 Боже\n\n1. {D}Боже! Слышать' })
    const [song] = call('k-admin', 'export').response.songs
    expect(song).toMatchObject({ name: '0003.txt', assignee: 'Анна', text: '#3 Боже\n\n1. {D}Боже! Слышать' })
  })
})

it('syncStripChords — как ANY_RE приложения', () => {
  expect(syncStripChords('/{2:_G}да{C/E} /2р.')).toBe('/да /2р.')
})

describe('меню «Помощники»', () => {
  const KEY = 'a'.repeat(64)

  it('новый помощник: имя чистится, роль helper', () => {
    const r = syncNewHelper(db.helpers, '  Пётр   Иванов ', KEY)
    expect(r).toEqual({ ok: true, helper: { key: KEY, name: 'Пётр Иванов', role: 'helper', active: true } })
  })

  it('пустое имя — отказ', () => {
    expect(syncNewHelper(db.helpers, '   ', KEY)).toMatchObject({ ok: false, code: 'empty-name' })
  })

  it('повтор имени без учёта регистра и пробелов — отказ: в списке песен двух «Анн» не различить', () => {
    expect(syncNewHelper(db.helpers, ' анна ', KEY)).toMatchObject({ ok: false, code: 'duplicate-name' })
  })

  it('короткий или повторный ключ — отказ', () => {
    expect(syncNewHelper(db.helpers, 'Пётр', 'short')).toMatchObject({ ok: false, code: 'weak-key' })
    const helpers = [...db.helpers, { key: KEY, name: 'Ольга', role: 'helper' }]
    expect(syncNewHelper(helpers, 'Пётр', KEY)).toMatchObject({ ok: false, code: 'duplicate-key' })
  })

  it('адрес веб-приложения распознаётся только в виде …/exec', () => {
    expect(syncIsExecUrl('https://script.google.com/macros/s/AKfy_c-1/exec')).toBe(true)
    expect(syncIsExecUrl(' https://script.google.com/macros/s/AKfy_c-1/exec ')).toBe(true)
    expect(syncIsExecUrl('https://script.google.com/macros/s/AKfy/dev')).toBe(false)
    expect(syncIsExecUrl('https://script.google.com/home/projects/1x/edit')).toBe(false)
    expect(syncIsExecUrl('')).toBe(false)
  })

  it('ссылка: адрес редактора без своих параметров + закодированные sync и key', () => {
    const link = syncHelperLink('https://puld.github.io/songs-chord-editor/?old=1#x', 'https://script.google.com/macros/s/AB/exec', KEY)
    expect(link).toBe('https://puld.github.io/songs-chord-editor/?sync=' + encodeURIComponent('https://script.google.com/macros/s/AB/exec') + '&key=' + KEY)
    const params = new URL(link).searchParams
    expect(params.get('sync')).toBe('https://script.google.com/macros/s/AB/exec')
    expect(params.get('key')).toBe(KEY)
  })

  it('отзыв освобождает взятые песни, сданные не трогает, помощник удаляется', () => {
    db.songs.push({ name: '0005.txt', status: 'free', assignee: '', rev: 1, updatedAt: '', text: 'x' })
    call('k-anna', 'claim', { name: '0003.txt' })
    call('k-anna', 'claim', { name: '0005.txt' })
    call('k-anna', 'submit', { name: '0005.txt', rev: row('0005.txt').rev, text: 'x' })
    const revBefore = row('0003.txt').rev

    const r = syncRevokeHelper(db, 'k-anna', NOW)
    expect(r).toEqual({ ok: true, name: 'Анна', freed: ['0003.txt'] })
    expect(row('0003.txt')).toMatchObject({ status: 'free', assignee: '', rev: revBefore + 1 })
    expect(row('0005.txt')).toMatchObject({ status: 'submitted', assignee: 'k-anna' })
    expect(db.helpers.map((h) => h.name)).toEqual(['Иван', 'Леонид'])
    expect(call('k-anna', 'list').response).toMatchObject({ ok: false, code: 'auth' })
  })

  it('отзыв неизвестного ключа — отказ, ничего не меняется', () => {
    expect(syncRevokeHelper(db, 'нет', NOW)).toMatchObject({ ok: false, code: 'not-found' })
    expect(db.helpers).toHaveLength(3)
  })
})

describe('вернуть песню в свободные', () => {
  const submitAnna = () => {
    call('k-anna', 'claim', { name: '0003.txt' })
    call('k-anna', 'submit', { name: '0003.txt', rev: row().rev, text: TEXT.replace('Боже!', '{Am}Боже!') })
  }

  it('сданная: статус и исполнитель сброшены, аккорды сняты по просьбе, rev вырос', () => {
    submitAnna()
    const rev = row().rev
    expect(syncFreeSong(db, '0003.txt', true, NOW)).toEqual({ ok: true, changed: true, was: 'submitted', stripped: true })
    expect(row()).toMatchObject({ status: 'free', assignee: '', text: TEXT, rev: rev + 1, updatedAt: NOW })
    expect(call('k-admin', 'export').response.songs).toEqual([])
  })

  it('без снятия аккордов текст остаётся', () => {
    submitAnna()
    expect(syncFreeSong(db, '0003.txt', false, NOW)).toMatchObject({ changed: true, stripped: false })
    expect(row().text).toContain('{Am}')
  })

  it('взятая в работу: сдача после сброса отклоняется по rev', () => {
    call('k-anna', 'claim', { name: '0003.txt' })
    const rev = row().rev
    syncFreeSong(db, '0003.txt', false, NOW)
    expect(call('k-anna', 'submit', { name: '0003.txt', rev, text: TEXT }).response).toMatchObject({ ok: false })
  })

  it('уже свободная без аккордов — ничего не меняется', () => {
    const before = { ...row() }
    expect(syncFreeSong(db, '0003.txt', true, NOW)).toMatchObject({ ok: true, changed: false })
    expect(row()).toEqual(before)
  })

  it('нет такой песни — отказ', () => {
    expect(syncFreeSong(db, '9999.txt', true, NOW)).toMatchObject({ ok: false, code: 'not-found' })
  })
})

describe('выключенный ключ (галочка active)', () => {
  it('любое действие — отказ disabled, песни остаются за помощником', () => {
    call('k-anna', 'claim', { name: '0003.txt' })
    db.helpers[0].active = false
    for (const action of ['whoami', 'list', 'release', 'submit']) {
      expect(call('k-anna', action, { name: '0003.txt', rev: row().rev, text: TEXT }).response).toMatchObject({ ok: false, code: 'disabled' })
    }
    expect(row()).toMatchObject({ status: 'claimed', assignee: 'k-anna' })
    expect(call('k-ivan', 'list').response.songs[0]).toMatchObject({ assignee: 'Анна', mine: false })
  })

  it('включение возвращает доступ как было', () => {
    call('k-anna', 'claim', { name: '0003.txt' })
    db.helpers[0].active = false
    db.helpers[0].active = true
    expect(call('k-anna', 'submit', { name: '0003.txt', rev: row().rev, text: TEXT }).response).toMatchObject({ ok: true })
  })

  it('пустая галочка (строка из старого листа) не выключает', () => {
    delete db.helpers[0].active
    expect(call('k-anna', 'whoami').response).toMatchObject({ ok: true, name: 'Анна' })
  })

  it('выключенный админ тоже не проходит', () => {
    db.helpers[2].active = false
    expect(call('k-admin', 'export').response).toMatchObject({ ok: false, code: 'disabled' })
  })
})
