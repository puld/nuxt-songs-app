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
})
