import { describe, it, expect } from 'vitest'
import { parseChordText, serialize, updateChord, removeChord, insertChord } from './chordEditModel.js'
import {
  inheritLine, resolveBody, effectiveModel, compactModel, setPartMod, modOf, shiftChord, modulationLabel, MOD_MIN, MOD_MAX,
} from './chordInherit.js'

const line = (text) => parseChordText(text)
const put = (source, target, opts) => serialize({ plain: target, chords: inheritLine(line(source), target, opts).chords })

describe('inheritLine — аккорды строки-образца на другую строку по слогам', () => {
  it('аккорд на слоге — на тот же по счёту слог', () => {
    expect(put('{C}мама {G}папа', 'люди вечно')).toBe('{C}люди {G}вечно')
  })

  it('внутри слова — к гласной уходит последняя согласная, как под нотами', () => {
    expect(put('ма{C}ма', 'рука')).toBe('ру{C}ка')
    expect(put('Бо{G}же', 'Мира')).toBe('Ми{G}ра')
    expect(put('ма{C}ма', 'сердца')).toBe('серд{C}ца')
    expect(put('ма{C}ма', 'больше')).toBe('боль{C}ше')
    expect(put('ма{C}ма', 'мойка')).toBe('мой{C}ка')
  })

  it('предлог без гласной поётся со следующим слогом', () => {
    expect(put('{F}шать {G}сло', 'с да ми')).toBe('{F}с да {G}ми')
    expect(put('{C}мама', 'в бедности')).toBe('{C}в бедности')
  })

  it('пауза после слова остаётся паузой', () => {
    expect(put('мама{C} папа', 'люди вечно')).toBe('люди{C} вечно')
  })

  it('кластер и строчный аккорд сохраняются', () => {
    expect(put('сло{C}{D}во {_E}да', 'мама па')).toBe('ма{C}{D}ма {_E}па')
  })

  it('слогов больше — начало от начала, вторая половина от конца; строка сомнительная', () => {
    const r = inheritLine(line('{A}раз два {D}три четы{E}ре'), 'и раз два три четыре')
    expect(serialize({ plain: 'и раз два три четыре', chords: r.chords })).toBe('{A}и раз {D}два три четы{E}ре')
    expect(r.doubtful).toBe(true)
  })

  it('равное число слогов — не сомнительная', () => {
    expect(inheritLine(line('{C}мама'), 'папа').doubtful).toBe(false)
  })

  it('знак перед словом не мешает слогу: /Целая', () => {
    expect(put('/{E}Целая ночь /2р.', '/Тихая ночь /2р.')).toBe('/{E}Тихая ночь /2р.')
  })

  it('аккорды проходов — только при тех же повторах в строке', () => {
    const src = line('/Раз {2:Dm}два /2р.')
    expect(inheritLine(src, '/Три четыре /2р.').skipped).toBe(false)
    const r = inheritLine(src, 'Три четыре')
    expect(r.skipped).toBe(true)
    expect(r.chords).toEqual([])
  })

  it('сдвиг модуляцией — с выбором знаков; нераспознанное как есть', () => {
    expect(put('{C}мама {N.C.}папа', 'люди вечно', { shift: 2 })).toBe('{D}люди {N.C.}вечно')
  })
})

describe('shiftChord', () => {
  it('немецкая запись: B +1 → H, H +1 → C', () => {
    expect(shiftChord('B', 1, { notation: 'de' })).toBe('H')
    expect(shiftChord('Hm', 1, { notation: 'de' })).toBe('Cm')
  })
  it('без сдвига — как есть', () => {
    expect(shiftChord('Am', 0)).toBe('Am')
  })
})

describe('modOf', () => {
  it('пометка модуляции', () => {
    expect(modOf('mod:+1')).toBe(1)
    expect(modOf('mod:-2')).toBe(-2)
    expect(modOf('Am')).toBeNull()
    expect(modOf('mod:1')).toBeNull()
  })
})

describe('resolveBody — песенник', () => {
  const body = [
    { type: 'verse', n: 1, content: '{C}Мама {G}мыла\nра{F}му' },
    { type: 'chorus', n: 1, content: '{Am}Слава' },
    { type: 'verse', n: 2, content: 'Папа пилит\nдоску' },
    { type: 'verse', n: 3, content: '{mod:+2}Люди вечно\n{E}сами' },
  ]

  it('пустые строки следующих куплетов получают аккорды первого', () => {
    const out = resolveBody(body)
    expect(out[2].content).toBe('{C}Папа {G}пилит\nдос{F}ку')
  })

  it('модуляция сдвигает вычисленные, записанные — как есть, пометка снята', () => {
    const out = resolveBody(body)
    expect(out[3].content).toBe('{D}Люди {A}вечно\n{E}сами')
    expect(out[3].mod).toBe(2)
    expect(out[3].offset).toBe(2)
  })

  it('пометки накапливаются', () => {
    const out = resolveBody([
      { type: 'verse', content: '{C}Раз' },
      { type: 'verse', content: '{mod:+1}Два' },
      { type: 'verse', content: '{mod:+1}Три' },
    ])
    expect(out.map((p) => p.offset)).toEqual([0, 1, 2])
    expect(out[2].content).toBe('{D}Три')
  })

  it('припев наследует от первого припева, а после модуляции — выше', () => {
    const out = resolveBody([...body, { type: 'chorus', content: 'Небо' }])
    // Припев после куплета с {mod:+2} звучит на тон выше первого
    expect(out[4].content).toBe('{Bm}Небо')
    expect(resolveBody(body.slice(0, 3).concat({ type: 'chorus', content: 'Небо' }))[3].content).toBe('{Am}Небо')
  })

  it('без аккордов в образце — ничего не меняется', () => {
    const plain = [{ type: 'verse', content: 'Раз' }, { type: 'verse', content: 'Два' }]
    expect(resolveBody(plain).map((p) => p.content)).toEqual(['Раз', 'Два'])
  })
})

describe('редактор: effectiveModel и compactModel', () => {
  const FILE = '#1 Песня\n\n1. {C}Мама {G}мыла\nра{F}му\n\n2. Папа пилит\nдоску\n'

  it('вычисленные аккорды видны, нетронутые не пишутся в файл', () => {
    const base = parseChordText(FILE)
    const eff = effectiveModel(base)
    expect(eff.model.chords.filter((c) => c.inherited).map((c) => c.text)).toEqual(['C', 'G', 'F'])
    expect(serialize(compactModel(eff.model, eff.inherited))).toBe(FILE)
  })

  it('правка первого куплета расходится: второй по-прежнему наследует', () => {
    const base = parseChordText(FILE)
    const eff = effectiveModel(base)
    const g = eff.model.chords.find((c) => c.text === 'G' && !c.inherited)
    const out = serialize(compactModel(updateChord(eff.model, g.id, { text: 'Em' }), eff.inherited))
    expect(out).toBe(FILE.replace('{G}мыла', '{Em}мыла'))
    expect(serialize(effectiveModel(parseChordText(out)).model)).toContain('{C}Папа {Em}пилит')
  })

  it('правка вычисленного аккорда записывает строку целиком', () => {
    const eff = effectiveModel(parseChordText(FILE))
    const g = eff.model.chords.find((c) => c.text === 'G' && c.inherited)
    const out = serialize(compactModel(updateChord(eff.model, g.id, { text: 'D' }), eff.inherited))
    expect(out).toContain('2. {C}Папа {D}пилит\nдоску')
  })

  it('удаление вычисленного — строка записывается без него', () => {
    const eff = effectiveModel(parseChordText(FILE))
    const g = eff.model.chords.find((c) => c.text === 'G' && c.inherited)
    expect(serialize(compactModel(removeChord(eff.model, g.id), eff.inherited))).toContain('2. {C}Папа пилит\nдоску')
  })

  it('свой аккорд в наследующей строке — записывается только эта строка, вместе с вычисленными', () => {
    const eff = effectiveModel(parseChordText(FILE))
    const at = eff.model.plain.indexOf('доску') + 3
    const { model } = insertChord(eff.model, at, { text: 'Am' })
    expect(serialize(compactModel(model, eff.inherited))).toContain('2. Папа пилит\nдос{F}{Am}ку')
  })

  it('записанная строка, совпавшая с вычисленной, снимается', () => {
    const file = FILE.replace('2. Папа пилит', '2. {C}Папа {G}пилит')
    const eff = effectiveModel(parseChordText(file))
    expect(serialize(compactModel(eff.model, eff.inherited))).toBe(FILE)
  })

  it('id аккордов — места в списке, и запись строки их не меняет', () => {
    const eff = effectiveModel(parseChordText(FILE))
    expect(eff.model.chords.map((c) => c.id)).toEqual([0, 1, 2, 3, 4, 5])
    const g = eff.model.chords.find((c) => c.text === 'G' && c.inherited)
    const out = serialize(compactModel(updateChord(eff.model, g.id, { text: 'D' }), eff.inherited))
    const after = effectiveModel(parseChordText(out)).model.chords
    expect(after[g.id]).toMatchObject({ text: 'D', at: g.at })
    expect(after[g.id].inherited).toBeUndefined()
  })

  it('сомнительные строки и модуляция частей', () => {
    const file = '#1 П\n\n1. {C}Мама\n\n2. {mod:+1}Папа мой\n'
    const eff = effectiveModel(parseChordText(file))
    expect(eff.doubtful).toHaveLength(1)
    expect(eff.mods.map((m) => m.mod)).toEqual([0, 1])
    // C на полтона выше — Db: знаки по конвенции новой тональности
    expect(eff.model.chords.find((c) => c.inherited).text).toBe('Db')
  })

  it('setPartMod ставит, меняет и снимает пометку', () => {
    const m = parseChordText(FILE)
    const at = m.plain.indexOf('Папа')
    const on = setPartMod(m, at, 1)
    expect(serialize(on)).toContain('2. {mod:+1}Папа')
    expect(serialize(setPartMod(on, at, -2))).toContain('2. {mod:-2}Папа')
    expect(serialize(setPartMod(on, at, 0))).toBe(FILE)
  })
})

describe('припев в новой тональности — копии', () => {
  const chorus = { type: 'chorus', n: 1, content: '{Am}Слава {E}Тебе' }
  const v = (n, content) => ({ type: 'verse', n, content })

  it('без флага choruses копий нет — песенник просит их только при аккордах', () => {
    const body = [v(1, '{C}Раз'), chorus, v(2, '{mod:+2}Два'), v(3, 'Три')]
    expect(resolveBody(body)).toHaveLength(4)
  })

  it('модуляция с куплета: копия припева после него, одна на тональность', () => {
    const body = [v(1, '{C}Раз'), chorus, v(2, '{mod:+2}Два'), v(3, 'Три')]
    const out = resolveBody(body, { choruses: true })
    expect(out.map((p) => p.type + (p.implied ? '*' : ''))).toEqual(['verse', 'chorus', 'verse', 'chorus*', 'verse'])
    expect(out[3]).toMatchObject({ content: '{Bm}Слава {F#}Тебе', offset: 2, mod: 0, n: 1 })
  })

  it('вторая модуляция — ещё одна копия; накопленный сдвиг', () => {
    const body = [v(1, '{C}Раз'), chorus, v(2, '{mod:+1}Два'), v(3, '{mod:+1}Три')]
    const out = resolveBody(body, { choruses: true })
    expect(out.filter((p) => p.implied).map((p) => p.content)).toEqual(['{Bbm}Слава {F}Тебе', '{Bm}Слава {F#}Тебе'])
  })

  it('пометка в конце последнего куплета: куплет как был, припев после него выше', () => {
    const body = [v(1, '{C}Раз'), chorus, v(2, 'Два'), v(3, 'Три{mod:+1}')]
    const out = resolveBody(body, { choruses: true })
    expect(out[3]).toMatchObject({ content: '{C}Три', offset: 0, mod: 0 })
    expect(out[4]).toMatchObject({ implied: true, mod: 1, offset: 1, content: '{Bbm}Слава {F}Тебе' })
  })

  it('однострочный куплет: пометка в конце — не модуляция самого куплета', () => {
    const r = resolveBody([v(1, '{C}Раз'), chorus, v(2, 'Два{mod:+2}')], { choruses: true })
    expect(r[2]).toMatchObject({ offset: 0, mod: 0 })
    expect(r[3]).toMatchObject({ implied: true, mod: 2 })
  })

  it('припев записан после куплета — копии нет, модуляция у записанного', () => {
    const body = [v(1, '{C}Раз'), chorus, v(2, '{mod:+2}Два'), { type: 'chorus', n: 1, content: 'Слава Тебе' }]
    const out = resolveBody(body, { choruses: true })
    expect(out).toHaveLength(4)
    expect(out[3].content).toBe('{Bm}Слава {F#}Тебе')
  })

  it('та же тональность или припев без аккордов — копии нет', () => {
    expect(resolveBody([v(1, '{C}Раз'), chorus, v(2, 'Два')], { choruses: true })).toHaveLength(3)
    const bare = { type: 'chorus', content: 'Слава' }
    expect(resolveBody([v(1, '{C}Раз'), bare, v(2, '{mod:+1}Два')], { choruses: true })).toHaveLength(3)
  })

  it('редактор: копии и пометка в конце — в effectiveModel', () => {
    const file = '#1 П\n\n1. {C}Раз\n\nПрипев:\n{Am}Слава\n\n2. Два{mod:+1}\n'
    const eff = effectiveModel(parseChordText(file))
    expect(eff.choruses).toEqual([expect.objectContaining({ variant: 0, after: 2, source: 1, mod: 1, offset: 1 })])
    expect(eff.choruses[0].lines[0].chords.map((c) => c.text)).toEqual(['Bm'])
    expect(eff.mods.at(-1)).toMatchObject({ last: true, mod: 0, endMod: 1 })
  })

  it('setPartMod({ end }) ставит пометку после аккордов в конце строки', () => {
    const file = '#1 П\n\n1. {C}Раз\n\n2. Два{G}\n'
    const m = parseChordText(file)
    const at = m.plain.indexOf('Два') + 3
    const on = setPartMod(m, at, 2, { end: true })
    expect(serialize(on)).toContain('2. Два{G}{mod:+2}')
    expect(serialize(setPartMod(on, at, 0, { end: true }))).toBe(file)
  })
})

describe('modulationLabel', () => {
  it('интервал и новая тональность', () => {
    expect(modulationLabel(1, 'Db')).toBe('+1 → D♭')
    expect(modulationLabel(2, 'F#m')).toBe('+2 → F♯m')
    expect(modulationLabel(-1, 'H')).toBe('−1 → H')
    expect(modulationLabel(5)).toBe('+5')
  })

  it('весь диапазон −5…+6 печатается как есть, без свёртки в ноль', () => {
    expect(MOD_MIN).toBe(-5)
    expect(MOD_MAX).toBe(6)
    for (let n = MOD_MIN; n <= MOD_MAX; n++) {
      if (!n) continue
      expect(modulationLabel(n, 'C')).toBe(`${n > 0 ? '+' : '−'}${Math.abs(n)} → C`)
    }
    expect(modulationLabel(0)).toBe('0')
  })
})
