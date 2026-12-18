import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { checkModulationMarks } = require('./modulation-marks.js')

const check = (text) => checkModulationMarks(text.split('\n'))

describe('checkModulationMarks', () => {
  it('пометка сразу после заголовка части — без ошибок', () => {
    expect(check('3. {mod:+1}{C}Восхвалите снова\nВы Христа')).toEqual([])
    expect(check('Припев: {mod:-2}Слава')).toEqual([])
  })

  it('диапазон −5…+6: каждая тональность по разу', () => {
    expect(check('3. {mod:+6}Восхвалите')).toEqual([])
    expect(check('3. {mod:-5}Восхвалите')).toEqual([])
  })

  it('без знака, ноль или слишком далеко — ошибка', () => {
    for (const bad of ['{mod:1}', '{mod:+0}', '{mod:+12}', '{mod:+7}', '{mod:-6}', '{mod:+11}', '{mod:-11}', '{mod: +1}', '{MOD:+1}']) {
      const errors = check(`3. ${bad}Восхвалите`)
      expect(errors).toHaveLength(1)
      expect(errors[0].message).toMatch(/со знаком/)
    }
  })

  it('не в начале части — ошибка с номером строки', () => {
    const errors = check('3. Восхвалите\nснова {mod:+1}Вы')
    expect(errors).toEqual([expect.objectContaining({ line: 2 })])
    expect(errors[0].message).toMatch(/не в начале части/)
    expect(check('3. Вос{mod:+1}хвалите')).toHaveLength(1)
  })

  it('аккорды пометкой не считаются', () => {
    expect(check('1. {C}Раз {modest}два')).toHaveLength(0)
  })

  it('в конце последнего куплета при припеве выше — без ошибок', () => {
    expect(check('#1 П\n\n1. {C}Раз\n\nПрипев:\n{Am}Слава\n\n2. Два\nтри{G}{mod:+1}\n')).toEqual([])
    // последний куплет варианта «(а)» — дальше начинается вариант «(б)»
    expect(check('(а)\n1. Раз\nПрипев: Слава\n2. Два{mod:+1}\n\n(б)\n1. Раз')).toEqual([])
  })

  it('в конце не последней части — ошибка', () => {
    const errors = check('1. Раз\nПрипев: Слава\n2. Два{mod:+1}\n\n3. Три')
    expect(errors).toEqual([expect.objectContaining({ line: 3 })])
    expect(errors[0].message).toMatch(/не последняя часть/)
  })

  it('в конце припева или без припева выше — ошибка', () => {
    expect(check('1. Раз\nПрипев: Слава{mod:+1}')[0].message).toMatch(/только после последнего куплета/)
    expect(check('1. Раз\n2. Два{mod:+1}')[0].message).toMatch(/припева выше нет/)
  })
})
