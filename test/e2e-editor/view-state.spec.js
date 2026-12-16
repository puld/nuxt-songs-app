/**
 * Что видно на экране — открытая песня, фильтр и поиск в списке — переживает
 * перезагрузку страницы: состояние лежит во фрагменте адреса (#song=…).
 */
import { test, expect } from '@playwright/test'
import { openEditor, openSong } from './lib/user.js'

const search = (page) => page.getByPlaceholder('Номер или название')
const filterButton = (page, title) => page.locator('.filters button', { hasText: title })
const songTitle = (page) => page.locator('main h1')

/** Перезагрузка: черновик (с бандлом) пишется в IndexedDB асинхронно — даём ему лечь. */
async function reload(page) {
  await page.waitForTimeout(300)
  await page.reload()
  await expect(page.locator('aside li').first()).toBeAttached()
}

test.describe('ноутбук', () => {
  test.beforeEach(async ({ page }) => openEditor(page))

  test('фильтр, поиск и открытая песня остаются после перезагрузки', async ({ page }) => {
    await filterButton(page, 'С аккордами').click()
    await search(page).fill('3')
    await openSong(page, 'Проходы')
    await expect(page).toHaveURL(/#song=0003\.txt&filter=done&q=3$/)

    await reload(page)
    await expect(songTitle(page)).toContainText('Проходы')
    await expect(search(page)).toHaveValue('3')
    await expect(filterButton(page, 'С аккордами')).toHaveClass(/active/)
    await expect(page.locator('aside li')).toHaveCount(1)
  })

  test('песни из адреса нет в списке — открывается первая, как без адреса', async ({ page }) => {
    await openSong(page, 'Повторы')
    // Адрес подменяем без перехода — как если бы его так и открыли
    await page.evaluate(() => history.replaceState(null, '', '#song=0999.txt'))
    await reload(page)
    await expect(songTitle(page)).toContainText('Перенос')
  })

  test('вставил в адрес ссылку с другой песней — она и открывается', async ({ page }) => {
    await openSong(page, 'Повторы')
    await page.goto(page.url().replace(/#.*$/, '') + '#song=0003.txt')
    await expect(songTitle(page)).toContainText('Проходы')
    await expect(page).toHaveURL(/#song=0003\.txt$/)
  })

  test('набор в поиске не плодит шагов «назад»', async ({ page }) => {
    const before = await page.evaluate(() => history.length)
    await search(page).pressSequentially('Повт')
    await openSong(page, 'Повторы')
    expect(await page.evaluate(() => history.length)).toBe(before)
  })
})

test.describe('телефон', () => {
  test.use({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true })
  test.beforeEach(async ({ page }) => openEditor(page))

  test('после перезагрузки открыта та же песня, «← Песни» ведёт к списку', async ({ page }) => {
    await openSong(page, 'Повторы')
    await reload(page)
    await expect(songTitle(page)).toBeVisible()
    await expect(songTitle(page)).toContainText('Повторы')

    await page.getByRole('button', { name: '← Песни' }).click()
    await expect(page.locator('aside li').first()).toBeVisible()
    await expect(songTitle(page)).toBeHidden()
  })

  test('перезагрузка на списке оставляет список', async ({ page }) => {
    await openSong(page, 'Повторы')
    await page.getByRole('button', { name: '← Песни' }).click()
    await expect(page.locator('aside li').first()).toBeVisible()
    await reload(page)
    await expect(page.locator('aside li').first()).toBeVisible()
    await expect(songTitle(page)).toBeHidden()
    await expect(page.locator('aside li.active')).toContainText('Повторы')
  })

  test('ссылка с песней открывается сразу песней; «назад» — к списку, а не со страницы', async ({ page }) => {
    const url = page.url().replace(/#.*$/, '') + '#song=0002.txt'
    await page.waitForTimeout(300)
    await page.goto('about:blank')
    await page.goto(url)
    await expect(songTitle(page)).toContainText('Повторы')
    await page.goBack()
    await expect(page.locator('aside li').first()).toBeVisible()
    await expect(page).not.toHaveURL('about:blank')
  })
})
