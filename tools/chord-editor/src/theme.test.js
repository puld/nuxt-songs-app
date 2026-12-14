import { describe, it, expect, beforeEach } from 'vitest'
import { normalizeTheme, isDarkTheme, nextTheme, initTheme, setTheme, themePref, THEME_KEY } from './theme.js'

describe('тема редактора — чистые функции', () => {
  it('неизвестное значение — «как в системе»', () => {
    expect(normalizeTheme('dark')).toBe('dark')
    expect(normalizeTheme('purple')).toBe('system')
    expect(normalizeTheme(null)).toBe('system')
  })

  it('тёмная: явно выбрана или «как в системе» при тёмной системе', () => {
    expect(isDarkTheme('dark', false)).toBe(true)
    expect(isDarkTheme('light', true)).toBe(false)
    expect(isDarkTheme('system', true)).toBe(true)
    expect(isDarkTheme('system', false)).toBe(false)
  })

  it('по кругу: система → светлая → тёмная → система', () => {
    expect(nextTheme('system')).toBe('light')
    expect(nextTheme('light')).toBe('dark')
    expect(nextTheme('dark')).toBe('system')
    expect(nextTheme('мусор')).toBe('light')
  })
})

describe('тема редактора — класс на <html> и хранение', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.classList.remove('dark')
  })

  it('выбор сохраняется и ставит класс dark', () => {
    initTheme()
    setTheme('dark')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
    setTheme('light')
    expect(document.documentElement.classList.contains('dark')).toBe(false)
  })

  it('сохранённый выбор читается при запуске', () => {
    localStorage.setItem(THEME_KEY, 'dark')
    initTheme()
    expect(themePref.value).toBe('dark')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })
})
