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
/** Опубликованный песенник (songs.json) — тоже подменяется: в тестах сети нет. */
const SONGBOOK_URL = 'http://sync.test/songs.json'

const row = (name, text, status = 'free', assignee = '') => ({ name, status, assignee, rev: 1, updatedAt: '', text })

function makeDb(songs) {
  return {
    songs: songs || [row('0001.txt', '#1 Сдача\n\n1. {C}Благословенья\nС неба польются')],
    helpers: [{ key: 'k-anna', name: 'Анна', role: 'helper' }],
    meta: {},
  }
}

/** songbook — тело songs.json; null — песенник не отвечает (404). */
async function openAs(page, key, { songs, songbook = { songs: [] } } = {}) {
  const db = makeDb(songs)
  await page.route(`${SYNC_URL}**`, async (route) => {
    const req = JSON.parse(route.request().postData() || '{}')
    const { response } = syncHandle(db, req, new Date().toISOString())
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(response) })
  })
  await page.route(SONGBOOK_URL, (route) => (songbook
    ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(songbook) })
    : route.fulfill({ status: 404, body: '' })))
  await page.goto(`/chord-editor.html?sync=${encodeURIComponent(SYNC_URL)}&key=${key}&songbook=${encodeURIComponent(SONGBOOK_URL)}#song=0001.txt`)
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
  await expect(page.locator('header .status')).toHaveText('Сдана вами · ждёт выгрузки')
  // Сразу, а не «когда-нибудь»: позже каретку может снять случайное событие
  // указателя от сдвига листа (появилась плашка «Только просмотр») — у
  // пользователя его не было, и каретка оставалась насовсем
  expect(await page.locator('.caret').count()).toBe(0)
})

/** Песня песенника в форме songs.json: варианты → части с текстом. */
const bookSong = (n, ...contents) => ({ n, title: `#${n}`, variants: [{ label: '', body: contents.map((content, id) => ({ type: 'verse', id, n: id + 1, content })) }] })

const SUBMITTED = [
  // Таблица — немецкая нотация: B здесь си-бемоль, в песеннике это Bb
  row('0001.txt', '#1 Выгружена\n\n1. {B}Благословенья\n2. {F}С неба', 'submitted', 'k-anna'),
  row('0002.txt', '#2 Поправлена после выгрузки\n\n1. {Am}Свет {E}и', 'submitted', 'k-anna'),
  row('0003.txt', '#3 Свободная\n\n1. Текст'),
]
const SONGBOOK = { songs: [bookSong(1, '{Bb}Благословенья', '{F}С неба'), bookSong(2, '{Am}Свет {E7}и')] }

test('сданная песня, чьи аккорды уже в песеннике, помечена книжкой; поправленная — ждёт выгрузки', async ({ page }) => {
  await openAs(page, 'k-anna', { songs: SUBMITTED, songbook: SONGBOOK })
  const item = (n) => page.locator('.songs li').filter({ has: page.locator('.num', { hasText: new RegExp(`^${n}$`) }) })

  await expect(item(1).locator('.mark.published')).toBeVisible()
  await expect(item(2).locator('.mark.published')).toHaveCount(0)
  await expect(item(2).locator('.mark.done')).toHaveText('✓')
  await expect(item(2).locator('.mark.done')).toHaveAttribute('title', /ждёт выгрузки/)
  await expect(page.locator('.progress')).toContainText('в песеннике: 1')
  await expect(page.locator('header .status')).toHaveText('Сдана вами · в песеннике')

  // Фильтр — только то, что пора забирать
  await page.getByRole('button', { name: 'Ждут выгрузки' }).click()
  await expect(page.locator('.songs li .num')).toHaveText(['2'])
})

test('песенник не загрузился — меток «в песеннике» нет, работа не мешает', async ({ page }) => {
  await openAs(page, 'k-anna', { songs: SUBMITTED, songbook: null })
  await expect(page.locator('.songs li')).toHaveCount(3)
  await expect(page.locator('.mark.published')).toHaveCount(0)
  await expect(page.locator('.mark.done')).toHaveText(['✓', '✓'])
  await expect(page.locator('.progress')).not.toContainText('в песеннике')
  await expect(page.locator('header .status')).toHaveText('Сдана вами')
  await page.getByRole('button', { name: 'Ждут выгрузки' }).click()
  await expect(page.locator('.songs li')).toHaveCount(0)
})
