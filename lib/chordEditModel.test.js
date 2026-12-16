import { describe, it, expect } from 'vitest'
import { songCorpus } from '../test/helpers/songCorpus.js'
import {
  splitPass,
  parseChordText,
  serialize,
  stripChordMarkup,
  snapAnchor,
  anchorKind,
  chordsAt,
  insertChord,
  updateChord,
  removeChord,
  moveChord,
  normalizePasses,
} from './chordEditModel'

/** Строфа → модель → изменение → строфа: тесты читаются по разметке, а не по массивам. */
const edit = (text, fn) => serialize(fn(parseChordText(text)))

describe('parseChordText / serialize', () => {
  it('отделяет текст от аккордов и привязывает их к смещению', () => {
    const model = parseChordText('{C}Бо{G/B}же!')
    expect(model.plain).toBe('Боже!')
    expect(model.chords).toEqual([
      { id: 0, at: 0, text: 'C', passes: null, inline: false },
      { id: 1, at: 2, text: 'G/B', passes: null, inline: false },
    ])
  })

  it('кластер {C}{G} — два аккорда на одном смещении, по порядку', () => {
    const model = parseChordText('слово{C}{G} дальше')
    expect(model.plain).toBe('слово дальше')
    expect(chordsAt(model, 5).map((c) => c.text)).toEqual(['C', 'G'])
  })

  it('разбирает пометку прохода и инлайн', () => {
    const { chords } = parseChordText('/{1,3:F}да {2:_G}нет /3р.')
    expect(chords[0]).toMatchObject({ text: 'F', passes: '1,3', inline: false })
    expect(chords[1]).toMatchObject({ text: 'G', passes: '2', inline: true })
  })

  it('непарная скобка остаётся текстом', () => {
    expect(parseChordText('текст { без пары')).toEqual({ plain: 'текст { без пары', chords: [] })
  })

  it('пустой ввод', () => {
    expect(parseChordText('')).toEqual({ plain: '', chords: [] })
    expect(parseChordText(undefined)).toEqual({ plain: '', chords: [] })
  })

  it('stripChordMarkup оставляет маркеры повторов', () => {
    expect(stripChordMarkup('/{G}Твою лю{1:C}бовь /2р.')).toBe('/Твою любовь /2р.')
  })

  it('корпус тестов размечен: аккорды сборника из бэкапа на месте', () => {
    const marked = songCorpus().filter(({ text }) => parseChordText(text).chords.length)
    expect(marked.length).toBeGreaterThan(500)
  })

  it('разбор и сборка тождественны на всём сборнике', () => {
    const broken = []
    for (const { name: file, text } of songCorpus()) {
      if (serialize(parseChordText(text)) !== text) broken.push(file)
    }
    expect(broken).toEqual([])
  })
})

describe('snapAnchor / anchorKind', () => {
  const plain = 'а /Слава /2р. б'
  //             0123456789012345

  it('клик по открывающему слешу уводит аккорд за него — на первый слог повтора', () => {
    expect(snapAnchor(plain, 2)).toBe(3)
  })

  it('// — за оба слеша', () => {
    expect(snapAnchor('//О Иисус /2р. /2р.', 0)).toBe(2)
    expect(snapAnchor('//О Иисус /2р. /2р.', 1)).toBe(2)
  })

  it('внутри закрывающего маркера — перед ним', () => {
    expect(snapAnchor(plain, 10)).toBe(9)
    expect(snapAnchor(plain, 12)).toBe(9)
  })

  it('обычная позиция не меняется, выход за края прижимается', () => {
    expect(snapAnchor(plain, 5)).toBe(5)
    expect(snapAnchor(plain, -3)).toBe(0)
    expect(snapAnchor(plain, 99)).toBe(plain.length)
  })

  it('слог — перед буквой, пауза — перед пробелом, переносом и концом', () => {
    expect(anchorKind('слово дальше', 0)).toBe('syllable')
    expect(anchorKind('слово дальше', 6)).toBe('syllable')
    expect(anchorKind('слово дальше', 5)).toBe('pause')
    expect(anchorKind('строка\nвторая', 6)).toBe('pause')
    expect(anchorKind('слово', 5)).toBe('pause')
  })

  it('ремарка [поют все] — не место для аккорда, конец строки перед ней — пауза', () => {
    const text = 'мой. /2р.\n[поют все]'
    //            0123456789 0123456789
    const open = text.indexOf('[')
    const close = text.indexOf(']')
    expect(anchorKind(text, open - 1)).toBe('pause')
    for (let at = open; at <= close + 1; at++) expect(anchorKind(text, at)).toBe('invalid')
  })

  it('ремарка посреди строки: текст вокруг неё доступен', () => {
    const text = 'раз [тихо] два'
    expect(anchorKind(text, 0)).toBe('syllable')
    expect(anchorKind(text, 3)).toBe('pause')
    expect(anchorKind(text, 6)).toBe('invalid')
    expect(anchorKind(text, 11)).toBe('syllable')
  })

  it('перед закрывающим маркером — пауза, внутри маркеров — нельзя', () => {
    expect(anchorKind(plain, 9)).toBe('pause')
    expect(anchorKind(plain, 10)).toBe('invalid')
    expect(anchorKind(plain, 2)).toBe('invalid')
    expect(anchorKind(plain, 3)).toBe('syllable')
  })
})

describe('операции', () => {
  it('insertChord ставит аккорд и возвращает его id', () => {
    const { model, id } = insertChord(parseChordText('{C}Боже'), 2, { text: 'Am' })
    expect(serialize(model)).toBe('{C}Бо{Am}же')
    expect(model.chords.find((c) => c.id === id).text).toBe('Am')
  })

  it('в занятую позицию — в конец кластера', () => {
    expect(edit('слово{C} да', (m) => insertChord(m, 5, { text: 'G' }).model)).toBe('слово{C}{G} да')
  })

  it('«ещё аккорд после» — сразу за указанным, даже в середине кластера', () => {
    expect(edit('{C}{F}да', (m) => insertChord(m, 0, { text: 'G' }, { after: 0 }).model))
      .toBe('{C}{G}{F}да')
  })

  it('инлайн и пометка прохода записываются в разметку', () => {
    expect(edit('/да /2р.', (m) => insertChord(m, 1, { text: 'G', passes: '2', inline: true }).model))
      .toBe('/{2:_G}да /2р.')
  })

  it('id новых аккордов не повторяются после удаления', () => {
    let model = parseChordText('{C}а{G}б')
    model = removeChord(model, 0)
    const { id } = insertChord(model, 0, { text: 'F' })
    expect(id).toBe(2)
  })

  it('updateChord меняет обозначение, но не позицию', () => {
    expect(edit('{C}Боже', (m) => updateChord(m, 0, { text: 'Cm', at: 3 }))).toBe('{Cm}Боже')
  })

  it('removeChord', () => {
    expect(edit('слово{C}{G} да', (m) => removeChord(m, 0))).toBe('слово{G} да')
  })

  it('moveChord — в конец кластера на новом месте', () => {
    expect(edit('{C}Бо{G}же', (m) => moveChord(m, 0, 2))).toBe('Бо{G}{C}же')
    expect(edit('{C}Боже да', (m) => moveChord(m, 0, 4))).toBe('Боже{C} да')
  })

  it('moveChord на то же место — без изменений', () => {
    const model = parseChordText('{C}{G}да')
    expect(moveChord(model, 0, 0)).toBe(model)
  })

  it('пометка прохода снимается, когда аккорд уходит из своего повтора', () => {
    expect(edit('/{2:Dm}да /2р. нет', (m) => moveChord(m, 0, 9))).toBe('/да /2р. {Dm}нет')
  })

  it('внутри того же повтора пометка остаётся', () => {
    expect(edit('/{2:Dm}да нет /2р.', (m) => moveChord(m, 0, 4))).toBe('/да {2:Dm}нет /2р.')
  })

  it('операции не трогают текст', () => {
    const before = parseChordText('/{G}Твою лю{1:C}бовь /2р.')
    let model = insertChord(before, 5, { text: 'D' }).model
    model = moveChord(model, 0, 9)
    model = removeChord(model, 1)
    expect(model.plain).toBe(before.plain)
  })
})

describe('normalizePasses', () => {
  const norm = (text) => edit(text, (m) => normalizePasses(m))

  it('одинаковые аккорды во всех проходах — без пометки', () => {
    expect(norm('/{1:C}да /2р.')).toBe('/{1:C}да /2р.')
    expect(norm('/{1:C}{2:C}да /2р.')).toBe('/{C}да /2р.')
  })

  it('пометка со всеми проходами — снимается', () => {
    expect(norm('/{1,2:F}да {2:G}нет /2р.')).toBe('/{F}да {2:G}нет /2р.')
  })

  it('разная гармония проходов остаётся помеченной', () => {
    const text = '/{1:C}{2:C7/E}Бли{1:C7}{2:F}зок /2р.'
    expect(norm(text)).toBe(text)
  })

  it('порядок в кластере значим: C→G и G→C — разные', () => {
    const text = '/{1:C}{1:G}{2:G}{2:C}да /2р.'
    expect(norm(text)).toBe(text)
  })

  it('непомеченный аккорд в кластере сохраняется при сведении', () => {
    expect(norm('/{F}{1:C}{2:C}да /2р.')).toBe('/{F}{C}да /2р.')
  })

  it('проход третьего повтора из трёх: двух копий мало для сведения', () => {
    const text = '/{1:C}{2:C}да /3р.'
    expect(norm(text)).toBe(text)
  })

  it('номер относится к ближайшему повтору', () => {
    expect(norm('/да /{1:C}{2:C}нет /2р. /3р.')).toBe('/да /{C}нет /2р. /3р.')
  })

  it('номер вне диапазона и пометка вне повтора не трогаются — их ловит линтер', () => {
    expect(norm('/{1:C}{3:C}да /2р.')).toBe('/{1:C}{3:C}да /2р.')
    expect(norm('{2:C}да')).toBe('{2:C}да')
  })

  it('уже записанные песни сборника нормализация не меняет', () => {
    const changed = []
    for (const { name: file, text } of songCorpus()) {
      if (!text.includes(':')) continue
      const body = text.split('\n\n').map((part) => edit(part, (m) => normalizePasses(m))).join('\n\n')
      if (body !== text) changed.push(file)
    }
    expect(changed).toEqual([])
  })
})

describe('splitPass — правка общего аккорда в одной копии повтора', () => {
  const TEXT = '#1 А\n\n1. /{G}раз два/3р.'

  it('общий остаётся прочим проходам, копия — только своему, сразу за ним', () => {
    const model = parseChordText(TEXT)
    const { model: next, id } = splitPass(model, model.chords[0].id, 2, 3)
    expect(serialize(next)).toBe('#1 А\n\n1. /{1,3:G}{2:G}раз два/3р.')
    expect(next.chords.find((c) => c.id === id)).toMatchObject({ passes: '2', text: 'G' })
  })

  it('перенос копии не трогает аккорд остальных проходов', () => {
    const model = parseChordText(TEXT)
    const { model: split, id } = splitPass(model, model.chords[0].id, 2, 3)
    const at = model.plain.indexOf('два')
    expect(serialize(moveChord(split, id, at))).toBe('#1 А\n\n1. /{1,3:G}раз {2:G}два/3р.')
  })

  it('обратно совпавшее сводится в общий', () => {
    const model = parseChordText(TEXT)
    const { model: split } = splitPass(model, model.chords[0].id, 2, 3)
    expect(serialize(normalizePasses(split))).toBe(TEXT)
  })

  it('удаление в одной копии — аккорд остаётся прочим проходам', () => {
    const model = parseChordText('#1 А\n\n1. /{G}раз/2р.')
    const { model: split, id } = splitPass(model, model.chords[0].id, 1, 2)
    expect(serialize(removeChord(split, id))).toBe('#1 А\n\n1. /{2:G}раз/2р.')
  })

  it('аккорд с пометкой или повтор в один проход — без изменений', () => {
    const marked = parseChordText('#1 А\n\n1. /{2:G}раз/2р.')
    expect(splitPass(marked, marked.chords[0].id, 1, 2).model).toBe(marked)
    const model = parseChordText(TEXT)
    expect(splitPass(model, model.chords[0].id, 2, 1).model).toBe(model)
    expect(splitPass(model, model.chords[0].id, 4, 3).model).toBe(model)
  })
})
