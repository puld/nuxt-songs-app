/**
 * Припев в новой тональности (lib/chordInherit.js, impliedChoruses): припев
 * записан один раз, а после куплета в новой тональности лист показывает его
 * копию со сдвинутыми аккордами — только для просмотра. Модуляция «на
 * последний припев» — пометка в конце последнего куплета.
 */
import { test, expect } from '@playwright/test'
import { openBundle, openSong, savedFile, center, click } from './lib/user.js'

const SONG = [
  '#1 Припев',
  '',
  '1. {C}Мама {G}мыла',
  'ра{F}му',
  '',
  'Припев:',
  '{Am}Слава {E}Тебе',
  '',
  '2. Папа пилит',
  'доску',
  '',
  '3. Люди вечно',
  'сами',
].join('\n')
const BUNDLE = `#@bundle v=1 base=e2e songs-version=1 chords=stripped notation=de\n#@song 0001.txt\n${SONG}\n`

const songOf = (file) => file.slice(file.indexOf('#1 Припев')).replace(/\n+$/, '')
const button = (page, name) => page.getByRole('button', { name, exact: true })
const copies = (page) => page.locator('main .chorus-copy')
/** Что идёт на листе по порядку: «1.», «Припев:», «Припев:*» (копия). */
const order = (page) => page.locator('main .song-sheet > .song-part').evaluateAll((els) => els
  .map((el) => el.querySelector('.part-label').textContent + (el.classList.contains('chorus-copy') ? '*' : '')))

test.beforeEach(async ({ page }) => {
  await openBundle(page, BUNDLE)
  await openSong(page, 'Припев')
})

test('пока тональность одна — копии припева нет, под последним куплетом «+ модуляция припева»', async ({ page }) => {
  await expect(copies(page)).toHaveCount(0)
  await expect(button(page, 'Добавить модуляцию припева')).toHaveCount(1)
  expect(await order(page)).toEqual(['1.', 'Припев:', '2.', '3.'])
})

test('модуляция припева: пометка в конце последнего куплета, копия припева выше на полтона', async ({ page }) => {
  await button(page, 'Добавить модуляцию припева').click()
  expect(await order(page)).toEqual(['1.', 'Припев:', '2.', '3.', 'Припев:*'])
  // Немецкая нотация: Am на полтона выше — B (си-бемоль) минор
  expect(await copies(page).locator('.chord-label').allTextContents()).toEqual(['Bm', 'F'])
  await expect(page.locator('main .end-mod .mod-value')).toHaveText(/^\+1/)
  // Сам куплет не сдвинут — вычисленные аккорды как у первого
  expect(await page.locator('main .song-part.verse').nth(2).locator('.chord-label').allTextContents()).toEqual(['C', 'G', 'F'])
  expect(songOf(await savedFile(page))).toBe(`${SONG}{mod:+1}`)

  await button(page, 'Модуляция припева выше').click()
  expect(await copies(page).locator('.chord-label').allTextContents()).toEqual(['Hm', 'F#'])
  expect(songOf(await savedFile(page))).toBe(`${SONG}{mod:+2}`)

  await button(page, 'Убрать модуляцию припева').click()
  await expect(copies(page)).toHaveCount(0)
  expect(songOf(await savedFile(page))).toBe(SONG)
})

test('модуляция с куплета: копия припева после него, дальше — без копий', async ({ page }) => {
  // «+ модуляция» над вторым куплетом — вторая из таких кнопок (первая — над припевом)
  await button(page, 'Добавить модуляцию').nth(1).click()
  await button(page, 'Модуляция выше').click()
  expect(await order(page)).toEqual(['1.', 'Припев:', '2.', 'Припев:*', '3.'])
  expect(await copies(page).locator('.chord-label').allTextContents()).toEqual(['Hm', 'F#'])
  // В файл копия не пишется — только пометка модуляции
  expect(songOf(await savedFile(page))).toBe(SONG.replace('2. Папа', '2. {mod:+2}Папа'))
})

test('модуляция самого припева сдвигает и дальнейшее — копия не нужна', async ({ page }) => {
  await button(page, 'Добавить модуляцию').first().click()
  expect(await order(page)).toEqual(['1.', 'Припев:', '2.', '3.'])
  expect(await page.locator('main .song-part.verse').nth(1).locator('.chord-label').allTextContents()).toEqual(['Db', 'Ab', 'F#'])
})

test('копия только для просмотра: нажатие на неё не ставит аккорд', async ({ page }) => {
  await button(page, 'Добавить модуляцию припева').click()
  await click(page, await center(copies(page).locator('.content')))
  await expect(page.locator('.popup')).toHaveCount(0)
  expect(songOf(await savedFile(page))).toBe(`${SONG}{mod:+1}`)
})
