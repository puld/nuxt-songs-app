/**
 * Аккорды следующих куплетов вычисляются из первого, модуляция {mod:±N}
 * (lib/chordInherit.js). Проверка — по файлу «Сохранить файл»: что записано
 * в текст, а что осталось вычислением.
 */
import { test, expect } from '@playwright/test'
import { openBundle, openSong, savedFile, popup, chordInput, charBox, leftHalf, click, center } from './lib/user.js'

const SONG = [
  '#1 Модуляция',
  '',
  '1. {C}Мама {G}мыла',
  'ра{F}му',
  '',
  '2. Папа пилит',
  'доску',
  '',
  '3. Люди вечно',
  'сами',
  '',
  '4. Ой люди вечно',
  'сами',
].join('\n')
const BUNDLE = `#@bundle v=1 base=e2e songs-version=1 chords=stripped notation=de\n#@song 0001.txt\n${SONG}\n`

const verse = (page, n) => page.locator('main .song-part.verse').nth(n - 1)
const labels = (part) => part.locator('.chord-label').allTextContents()
const songOf = (file) => file.slice(file.indexOf('#1 Модуляция')).replace(/\n+$/, '')

test.beforeEach(async ({ page }) => {
  await openBundle(page, BUNDLE)
  await openSong(page, 'Модуляция')
})

test('следующие куплеты показывают аккорды первого — бледно, в файл не пишутся', async ({ page }) => {
  expect(await labels(verse(page, 2))).toEqual(['C', 'G', 'F'])
  await expect(verse(page, 2).locator('.chord-label.inherited')).toHaveCount(3)
  await expect(verse(page, 1).locator('.chord-label.inherited')).toHaveCount(0)
  expect(songOf(await savedFile(page))).toBe(SONG)
})

test('правка первого куплета расходится по следующим, файл их не трогает', async ({ page }) => {
  await click(page, await center(verse(page, 1).locator('.chord-label', { hasText: 'G' })))
  await chordInput(page).fill('Em')
  await page.keyboard.press('Escape')
  expect(await labels(verse(page, 2))).toEqual(['C', 'Em', 'F'])
  expect(songOf(await savedFile(page))).toBe(SONG.replace('{G}мыла', '{Em}мыла'))
})

test('правка вычисленного аккорда записывает только его строку', async ({ page }) => {
  await click(page, await center(verse(page, 2).locator('.chord-label', { hasText: 'G' })))
  await chordInput(page).fill('D')
  await page.keyboard.press('Escape')
  const file = songOf(await savedFile(page))
  expect(file).toContain('2. {C}Папа {D}пилит\nдоску')
  // Третий куплет по-прежнему следует за первым
  expect(file).toContain('3. Люди вечно\nсами')
  expect(await labels(verse(page, 3))).toEqual(['C', 'G', 'F'])
})

const addMod = (page) => page.getByRole('button', { name: 'Добавить модуляцию' })
/** Кнопка «+ модуляция» над куплетом n (у первого её нет — n ≥ 2). */
const addModAbove = (page, n) => page.locator('main .modulation-add').nth(n - 2).getByRole('button')

test('модуляция кнопкой над частью: пометка в файле, аккорды выше, строка над куплетом', async ({ page }) => {
  await addModAbove(page, 3).click()
  await page.getByRole('button', { name: 'Модуляция выше' }).click()
  await expect(page.locator('main .modulation-note')).toHaveText('+2 → D')
  // Строка стоит перед третьим куплетом, а не внутри него: текст не сдвинут
  await expect(page.locator('main .modulation-line + .song-part .part-label')).toHaveText('3.')

  expect(await labels(verse(page, 3))).toEqual(['D', 'A', 'G'])
  // Следующий куплет — тоже на тон выше: модуляция действует дальше
  expect(await labels(verse(page, 4))).toEqual(['D', 'A', 'G'])
  const file = songOf(await savedFile(page))
  expect(file).toContain('3. {mod:+2}Люди вечно\nсами')
  expect(file).not.toContain('{D}')
})

test('над первым куплетом кнопки модуляции нет', async ({ page }) => {
  await expect(addMod(page)).toHaveCount(3)
  await expect(page.locator('main .modulation-add + .song-part .part-label')).toHaveText(['2.', '3.', '4.'])
})

test('«−» с +1 — ноль: пометки в файле нет, строка остаётся; дальше −1; «✕» убирает', async ({ page }) => {
  await addModAbove(page, 2).click()
  const value = page.locator('main .mod-value')
  const remove = page.getByRole('button', { name: 'Убрать модуляцию' })
  await expect(value).toHaveText('+1 → D♭')
  // С +1 «−» даёт ноль — модуляции нет, но кнопки на месте: можно идти в −1
  await page.getByRole('button', { name: 'Модуляция ниже' }).click()
  await expect(value).toHaveText('0')
  await expect(remove).toBeHidden()
  // «Сохранить файл» здесь не жмём: нажатие мимо строки гасит ноль (проверка
  // файла при нуле — в тесте про нажатие мимо строки)
  await page.getByRole('button', { name: 'Модуляция ниже' }).click()
  await expect(value).toHaveText('−1 → H')
  expect(songOf(await savedFile(page))).toContain('2. {mod:-1}Папа')
  await remove.click()
  await expect(page.locator('main .modulation-line')).toHaveCount(0)
  expect(songOf(await savedFile(page))).toBe(SONG)
})

test('модуляция в пределах −5…+6: на краях кнопка шага гаснет, подпись верная', async ({ page }) => {
  await addModAbove(page, 2).click()
  const value = page.locator('main .mod-value')
  const up = page.getByRole('button', { name: 'Модуляция выше' })
  const down = page.getByRole('button', { name: 'Модуляция ниже' })
  for (let i = 0; i < 5; i++) await up.click()
  await expect(value).toHaveText('+6 → F♯')
  await expect(up).toBeDisabled()
  expect(songOf(await savedFile(page))).toContain('2. {mod:+6}Папа')
  for (let i = 0; i < 11; i++) await down.click()
  await expect(value).toHaveText('−5 → G')
  await expect(down).toBeDisabled()
  expect(songOf(await savedFile(page))).toContain('2. {mod:-5}Папа')
})

test('ноль модуляции уходит при следующей правке песни', async ({ page }) => {
  await addModAbove(page, 2).click()
  await page.getByRole('button', { name: 'Модуляция ниже' }).click()
  await expect(page.locator('main .mod-value')).toHaveText('0')
  await click(page, leftHalf(await charBox(page, 'сами', 0, 0)))
  await chordInput(page).fill('Am')
  await expect(page.locator('main .modulation-line')).toHaveCount(0)
  // Пока окно аккорда открыто, «+ модуляция» скрыта — считаем после закрытия
  await page.keyboard.press('Escape')
  await expect(addMod(page)).toHaveCount(3)
})

test('ноль модуляции не возвращается, когда правку откатили (как потеря фокуса)', async ({ page }) => {
  await addModAbove(page, 2).click()
  await page.getByRole('button', { name: 'Модуляция ниже' }).click()
  await expect(page.locator('main .mod-value')).toHaveText('0')
  await click(page, leftHalf(await charBox(page, 'сами', 0, 0)))
  await chordInput(page).fill('Am')
  await page.getByRole('button', { name: 'Удалить' }).click()
  // Текст снова тот, что был при нуле, — строка всё равно не возвращается
  expect(songOf(await savedFile(page))).toBe(SONG)
  await expect(page.locator('main .modulation-line')).toHaveCount(0)
  await expect(addMod(page)).toHaveCount(3)
})

test('ноль модуляции гаснет от нажатия мимо строки, без правки', async ({ page }) => {
  await addModAbove(page, 2).click()
  await page.getByRole('button', { name: 'Модуляция ниже' }).click()
  await expect(page.locator('main .mod-value')).toHaveText('0')
  await page.locator('main .song-part .part-label').first().click()
  await expect(page.locator('main .modulation-line')).toHaveCount(0)
  // Ноль — модуляции нет: пометки в файле нет
  expect(songOf(await savedFile(page))).toBe(SONG)
})

test('пока открыт аккорд, «+ модуляция» над частью скрыта — и при наведении', async ({ page }) => {
  const add = addModAbove(page, 2)
  await verse(page, 2).hover()
  await expect(add).toHaveCSS('opacity', '0.8')
  await click(page, await center(verse(page, 2).locator('.chord-label').first()))
  await expect(popup(page)).toBeVisible()
  await verse(page, 2).hover()
  await expect(add).toBeHidden()
  await page.keyboard.press('Escape')
  await verse(page, 2).hover()
  await expect(add).toBeVisible()
})

test('строка с другим числом слогов подсвечена для проверки', async ({ page }) => {
  await expect(verse(page, 4).locator('.doubtful').first()).toBeVisible()
  await expect(verse(page, 3).locator('.doubtful')).toHaveCount(0)
})

test('модуляция при открытой всплывашке: окно закрывается, набранный аккорд на месте', async ({ page }) => {
  // «+ модуляция» при открытом окне скрыта, а строка уже поставленной модуляции — нет
  await addModAbove(page, 3).click()
  await click(page, leftHalf(await charBox(page, 'сами', 0, 0)))
  await chordInput(page).fill('Am')
  await page.getByRole('button', { name: 'Модуляция выше' }).click()
  await expect(popup(page)).toHaveCount(0)
  const file = songOf(await savedFile(page))
  expect(file).toContain('3. {mod:+2}Люди вечно\n')
  // Строку тронули при модуляции +1 — записана как звучала: вычисленный F стал
  // F#; следующий шаг модуляции записанные аккорды уже не сдвигает
  expect(file).toContain('{Am}са{F#}ми')
})
