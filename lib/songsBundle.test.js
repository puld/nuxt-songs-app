import { describe, it, expect } from 'vitest'
import { songCorpus } from '../test/helpers/songCorpus.js'
import {
  BUNDLE_VERSION,
  serializeBundle,
  packBundle,
  parseBundle,
  bundleNotation,
  stripFileChords,
  sameText,
  alignOffsets,
  transferChords,
  planSongMerge,
  withEolOf,
} from './songsBundle'

const SONG_3 = '#3 Боже\n\n1. {C}Бо{G/B}же! {Am}Слы{F}шать\nТы позволил\n\n@meta\nmeter: x\n@end'
const SONG_3_PLAIN = '#3 Боже\n\n1. Боже! Слышать\nТы позволил\n\n@meta\nmeter: x\n@end'

describe('serializeBundle / parseBundle', () => {
  it('шапка и песни переживают сборку и разбор', () => {
    const raw = serializeBundle(
      [{ name: '0003.txt', text: SONG_3 }, { name: '0010.txt', text: '#10 Десять\n\n1. да\n' }],
      { base: 'abc1234', songsVersion: 3, chords: 'stripped' }
    )
    expect(raw.startsWith(`#@bundle v=${BUNDLE_VERSION} base=abc1234 songs-version=3 chords=stripped\n#@song 0003.txt\n#3 Боже`)).toBe(true)

    const parsed = parseBundle(raw)
    expect(parsed.ok).toBe(true)
    expect(parsed.header).toEqual({ version: 1, base: 'abc1234', songsVersion: 3, chords: 'stripped', notation: null, dirty: false })
    expect(parsed.songs).toEqual([
      { name: '0003.txt', text: SONG_3 },
      { name: '0010.txt', text: '#10 Десять\n\n1. да' },
    ])
  })

  it('пустые строки внутри песни сохраняются, хвостовые — нет', () => {
    const raw = serializeBundle([{ name: '0001.txt', text: '#1 А\n\n\n1. б\n\n\n' }])
    expect(parseBundle(raw).songs[0].text).toBe('#1 А\n\n\n1. б')
  })

  it('CRLF (файл прошёл через Windows) читается', () => {
    const raw = serializeBundle([{ name: '0001.txt', text: '#1 А\n\n1. б' }]).replace(/\n/g, '\r\n')
    expect(parseBundle(raw).songs[0].text).toBe('#1 А\n\n1. б')
  })

  it('dirty попадает в шапку', () => {
    const parsed = parseBundle(serializeBundle([], { dirty: true }))
    expect(parsed.header.dirty).toBe(true)
  })

  it.each([
    ['не бандл', '#1 Песня\n\n1. да', /нет строки #@bundle/],
    ['нет версии', '#@bundle base=x\n', /нет версии/],
    ['формат новее', '#@bundle v=99\n', /более новой версией/],
    ['кривое имя', '#@bundle v=1\n#@song 3.txt\n#3 А', /неверное имя/],
    ['дубликат', '#@bundle v=1\n#@song 0003.txt\n#3 А\n#@song 0003.txt\n#3 А', /дважды/],
    ['текст до песни', '#@bundle v=1\nмусор\n#@song 0003.txt\n#3 А', /до первой строки/],
    ['номер не тот', '#@bundle v=1\n#@song 0003.txt\n#4 А', /не совпадает с номером/],
  ])('ошибка: %s', (_, raw, message) => {
    const parsed = parseBundle(raw)
    expect(parsed.ok).toBe(false)
    expect(parsed.error).toMatch(message)
  })

  it('packBundle снимает аккорды и помечает это в шапке', () => {
    const parsed = parseBundle(packBundle([{ name: '0003.txt', text: SONG_3 }], { base: 'x' }))
    expect(parsed.header.chords).toBe('stripped')
    expect(parsed.songs[0].text).toBe(SONG_3_PLAIN)
  })

  it('packBundle с stripChords: false оставляет разметку', () => {
    const parsed = parseBundle(packBundle([{ name: '0003.txt', text: SONG_3 }], { stripChords: false }))
    expect(parsed.header.chords).toBe('kept')
    expect(parsed.songs[0].text).toBe(SONG_3)
  })

  it('весь сборник: упаковка и разбор возвращают каждую песню (до хвостового перевода строки)', () => {
    const songs = songCorpus()
    const parsed = parseBundle(packBundle(songs, { stripChords: false }))
    expect(parsed.ok).toBe(true)
    expect(parsed.songs.length).toBe(songs.length)
    const broken = parsed.songs.filter((s, i) => !sameText(s.text, songs[i].text)).map((s) => s.name)
    expect(broken).toEqual([])
  })
})

describe('alignOffsets', () => {
  it('одинаковые строки — тождество', () => {
    expect(alignOffsets('абв', 'абв')).toEqual([0, 1, 2, 3])
  })

  it('вставка в середине сдвигает хвост', () => {
    // «далком» → «далёком»: «к» переехала с 3 на 4
    const map = alignOffsets('далком', 'далёком')
    expect(map).toEqual([0, 1, 2, 4, 5, 6, 7])
  })

  it('заменённый символ не сопоставлен', () => {
    expect(alignOffsets('кот', 'кит')).toEqual([0, -1, 2, 3])
  })

  it('удаление', () => {
    expect(alignOffsets('скорейЦаря', 'скорей Царя')[6]).toBe(7)
  })

  it('пустые строки', () => {
    expect(alignOffsets('', 'абв')).toEqual([3])
    expect(alignOffsets('аб', '')).toEqual([-1, -1, 0])
  })
})

describe('transferChords', () => {
  it('аккорды переезжают вместе со своими словами', () => {
    const moved = transferChords('в {Am}далёком {E7}краю', 'в далёком родном краю')
    expect(moved).toEqual({ ok: true, text: 'в {Am}далёком родном {E7}краю' })
  })

  it('кластер в паузе и аккорд в конце текста', () => {
    const moved = transferChords('да{C}{G} нет{Am}', 'ну да нет')
    expect(moved).toEqual({ ok: true, text: 'ну да{C}{G} нет{Am}' })
  })

  it('правка внутри слова с аккордом — не угадываем слог', () => {
    const moved = transferChords('в {Am}дал{E7}ком', 'в далёком')
    expect(moved.ok).toBe(false)
    expect(moved.lost).toHaveLength(2)
  })

  it('уцелевшая буква в изменённом слове не считается: «детей» → «чадей»', () => {
    const moved = transferChords('сердца {Em}детей', 'сердца чадей')
    expect(moved.ok).toBe(false)
    expect(moved.lost[0]).toMatch(/\{Em\} у «сердца детей»/)
  })

  it('пауза: слово перед ней изменилось — конфликт', () => {
    expect(transferChords('да{C} нет', 'дай нет').ok).toBe(false)
    expect(transferChords('слово да{C}', 'слово дай').ok).toBe(false)
  })

  it('правка в соседнем слове аккорд не задевает', () => {
    expect(transferChords('{C}кот спит', 'кот спал')).toEqual({ ok: true, text: '{C}кот спал' })
  })
})

describe('planSongMerge', () => {
  const plain = '#3 Боже\n\n1. Боже! Слышать'
  const marked = '#3 Боже\n\n1. {C}Бо{G}же! {Am}Слышать'

  it('песни нет в репозитории', () => {
    expect(planSongMerge({ incoming: marked, current: undefined })).toMatchObject({ action: 'conflict' })
  })

  it('помощник не размечал — пропуск, старые аккорды остаются', () => {
    expect(planSongMerge({ incoming: plain, current: '#3 Боже\n\n1. {D}Боже! Слышать\n' }))
      .toMatchObject({ action: 'skip' })
  })

  it('совпадает с репозиторием — без записи', () => {
    expect(planSongMerge({ incoming: marked, current: `${marked}\n` })).toMatchObject({ action: 'same' })
  })

  it('текст тот же — аккорды помощника заменяют старые целиком', () => {
    const result = planSongMerge({ incoming: marked, current: '#3 Боже\n\n1. {D}Боже! {E}Слышать\n' })
    expect(result).toEqual({ action: 'replace', reason: 'аккорды помощника', text: marked })
  })

  it('текст правился после выгрузки — аккорды переносятся', () => {
    const result = planSongMerge({
      incoming: marked,
      current: '#3 Боже!\n\n1. Боже! Слышать\n',
      base: '#3 Боже\n\n1. {X}Боже! Слышать\n',
    })
    expect(result).toMatchObject({ action: 'realign', text: '#3 Боже!\n\n1. {C}Бо{G}же! {Am}Слышать' })
  })

  it('текст правился, а исходного коммита нет — конфликт', () => {
    expect(planSongMerge({ incoming: marked, current: '#3 Боже!\n\n1. Боже! Слышать' }))
      .toMatchObject({ action: 'conflict', reason: expect.stringMatching(/не с чем сверить/) })
  })

  it('помощник испортил текст — конфликт', () => {
    const result = planSongMerge({
      incoming: '#3 Боже\n\n1. {C}Боже! Слушать',
      current: '#3 Боже!\n\n1. Боже! Слышать',
      base: plain,
    })
    expect(result).toMatchObject({ action: 'conflict', reason: expect.stringMatching(/изменён/) })
  })

  it('аккорд на правленом месте — конфликт с адресом', () => {
    const result = planSongMerge({
      incoming: '#3 Боже\n\n1. Боже! Сл{F}ышать',
      current: '#3 Боже\n\n1. Боже! Слушать',
      base: plain,
    })
    expect(result.action).toBe('conflict')
    expect(result.reason).toMatch(/\{F\}/)
  })
})

describe('stripFileChords / sameText / withEolOf', () => {
  it('stripFileChords', () => {
    expect(stripFileChords(SONG_3)).toBe(SONG_3_PLAIN)
  })

  it('sameText не различает хвостовые переводы строк', () => {
    expect(sameText('а\n', 'а')).toBe(true)
    expect(sameText('а\nб', 'а')).toBe(false)
  })

  it('withEolOf повторяет конец файла-образца', () => {
    expect(withEolOf('а', 'б\n')).toBe('а\n')
    expect(withEolOf('а', 'б')).toBe('а')
  })
})

describe('bundleNotation — в какой записи аккорды бандла', () => {
  it('поле notation переживает запись и чтение', () => {
    const parsed = parseBundle(serializeBundle([], { chords: 'stripped', notation: 'de' }))
    expect(parsed.header.notation).toBe('de')
    expect(bundleNotation(parsed.header)).toBe('de')
  })

  it('без поля: разметка из файлов (kept) — английская, остальное — немецкая', () => {
    expect(bundleNotation({ chords: 'kept' })).toBe('en')
    expect(bundleNotation({ chords: 'sheet' })).toBe('de')
    expect(bundleNotation({ chords: 'stripped' })).toBe('de')
    expect(bundleNotation({})).toBe('de')
  })

  it('явное поле главнее происхождения', () => {
    expect(bundleNotation({ chords: 'kept', notation: 'de' })).toBe('de')
    expect(bundleNotation({ chords: 'sheet', notation: 'en' })).toBe('en')
  })
})
