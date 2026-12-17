/**
 * Редактор по личной ссылке (?sync=…&key=…): запросы к таблице перехватывает
 * Playwright и отвечает настоящей логикой сервера (apps-script/sync-core.js),
 * как мок-сервер, — без Google и без отдельного процесса.
 */
import { test, expect } from '@playwright/test'
import syncCore from '../../tools/chord-editor/apps-script/sync-core.js'
import { charBox, rightHalf } from './lib/user.js'

const { syncHandle } = syncCore

const SYNC_URL = 'http://sync.test/exec'

function makeDb() {
  return {
    songs: [{
      name: '0001.txt', status: 'free', assignee: '', rev: 1, updatedAt: '',
      text: '#1 Сдача\n\n1. {C}Благословенья\nС неба польются',
    }],
    helpers: [{ key: 'k-anna', name: 'Анна', role: 'helper' }],
    meta: {},
  }
}

async function openAs(page, key) {
  const db = makeDb()
  await page.route(`${SYNC_URL}**`, async (route) => {
    const req = JSON.parse(route.request().postData() || '{}')
    const { response } = syncHandle(db, req, new Date().toISOString())
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(response) })
  })
  await page.goto(`/chord-editor.html?sync=${encodeURIComponent(SYNC_URL)}&key=${key}#song=0001.txt`)
  await expect(page.getByText('Вы: Анна')).toBeVisible()
  return db
}

test('после сдачи на листе не остаётся каретки наведения', async ({ page }) => {
  await openAs(page, 'k-anna')
  await page.getByRole('button', { name: 'Взять в работу' }).click()
  await expect(page.locator('header .status')).toHaveText('У вас в работе')

  // Каретка паузы — мышь после последней буквы слова
  const last = rightHalf(await charBox(page, 'Благословенья', 12))
  await page.mouse.move(last.x, last.y)
  await expect(page.locator('.caret')).toHaveCount(1)

  // Сдача без ухода мыши с листа: события ухода нет, каретку снимает сам
  // переход в «только просмотр»
  await page.getByRole('button', { name: 'Готово — отправить' }).evaluate((b) => b.click())
  await expect(page.locator('header .status')).toHaveText('Сдана вами')
  // Сразу, а не «когда-нибудь»: позже каретку может снять случайное событие
  // указателя от сдвига листа (появилась плашка «Только просмотр») — у
  // пользователя его не было, и каретка оставалась насовсем
  expect(await page.locator('.caret').count()).toBe(0)
})
