/**
 * Тема редактора: «как в системе», светлая, тёмная.
 *
 * Включается тем же классом `dark` на <html>, что и в песеннике: переменные
 * цветов (`--bg`, `--text`, `--chord-color` …) приходят из общего
 * assets/css/main.css, и лист выглядит так же, как в приложении.
 */
import { ref } from 'vue'

export const THEMES = ['system', 'light', 'dark']
export const THEME_KEY = 'chordEditorTheme'
export const THEME_LABELS = { system: 'как в системе', light: 'светлая', dark: 'тёмная' }
export const THEME_ICONS = { system: '◐', light: '☀', dark: '☾' }

/** Значение из localStorage может быть чем угодно — неизвестное значит «как в системе». */
export function normalizeTheme(value) {
  return THEMES.includes(value) ? value : 'system'
}

/** Тёмная ли тема сейчас — по выбору пользователя и настройке системы. */
export function isDarkTheme(pref, systemDark) {
  return pref === 'dark' || (pref === 'system' && Boolean(systemDark))
}

/** Следующая по кругу: как в системе → светлая → тёмная → как в системе. */
export function nextTheme(pref) {
  return THEMES[(THEMES.indexOf(normalizeTheme(pref)) + 1) % THEMES.length]
}

/** Выбор пользователя — реактивно, для кнопки. */
export const themePref = ref('system')

let media = null

function apply() {
  const dark = isDarkTheme(themePref.value, media?.matches)
  document.documentElement.classList.toggle('dark', dark)
}

/**
 * Вызывается до монтирования приложения — чтобы страница не мигнула светлой.
 * «Как в системе» следит за настройкой ОС на лету.
 */
export function initTheme() {
  try {
    themePref.value = normalizeTheme(localStorage.getItem(THEME_KEY))
  } catch {
    themePref.value = 'system'
  }
  media = window.matchMedia?.('(prefers-color-scheme: dark)') ?? null
  media?.addEventListener?.('change', apply)
  apply()
}

export function setTheme(pref) {
  themePref.value = normalizeTheme(pref)
  try {
    localStorage.setItem(THEME_KEY, themePref.value)
  } catch {
    // Хранилище недоступно (приватный режим) — тема действует до перезагрузки
  }
  apply()
}
