/**
 * Нотация аккордов в редакторе — немецкая: `B` — си-бемоль, `H` — си, как
 * думают помощники («A, с баррэ на 1-м ладу B, на 2-м H»). Файлы песен
 * английские, перевод на границе (см. lib/chordNotation.js).
 */
import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { openEditor, openSong, popup, chordInput, charBox, leftHalf, click, chord } from './lib/user.js'

/** Разметка, взятая из файлов песен как есть (chords=kept), — английская запись. */
const KEPT_BUNDLE = [
  '#@bundle v=1 base=e2e songs-version=1 chords=kept',
  '#@song 0001.txt',
  '#1 Фа мажор',
  '',
  '1. {F}Раз два {Bb}три {C7}четыре',
  'Пять шесть {G/B}семь',
  '',
].join('\n')

async function openBundle(page, text) {
  await page.goto('/chord-editor.html')
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByText('Открыть файл песен…').click(),
  ])
  await chooser.setFiles({ name: 'songs.txt', mimeType: 'text/plain', buffer: Buffer.from(text) })
  await expect(page.locator('aside li').first()).toBeVisible()
}

/** Файл «Сохранить файл» целиком — с шапкой. */
async function savedFile(page) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Сохранить файл/ }).click(),
  ])
  return readFileSync(await download.path(), 'utf8')
}

const cell = (page, name) => popup(page).locator('.grid .cell').getByText(name, { exact: true })

test.describe('сетка всплывашки — немецкая запись с подписями нот', () => {
  test.beforeEach(async ({ page }) => {
    await openEditor(page)
    await openSong(page, 'Перенос')
    await click(page, leftHalf(await charBox(page, 'Свет')))
    await expect(popup(page)).toBeVisible()
  })

  test('над колонками ноты; «си♭» одна на две колонки — A# и B, дальше H', async ({ page }) => {
    const notes = popup(page).locator('.note-name')
    await expect(notes).toHaveText(['до', 'до♯', 'ре', 'ре♯', 'ми', 'фа', 'фа♯', 'соль', 'соль♯', 'ля', 'си♭', 'си'])

    const flat = await notes.filter({ hasText: 'си♭' }).boundingBox()
    const aSharp = await cell(page, 'A#').boundingBox()
    const b = await cell(page, 'B').boundingBox()
    const h = await cell(page, 'H').boundingBox()
    // Подпись накрывает ровно две кнопки, «си» стоит над H
    expect(flat.x).toBeCloseTo(aSharp.x, 0)
    expect(flat.x + flat.width).toBeCloseTo(b.x + b.width, 0)
    const si = await notes.filter({ hasText: /^си$/ }).boundingBox()
    expect(si.x).toBeCloseTo(h.x, 0)
  })

  test('кнопка H ставит H, кнопка B — B', async ({ page }) => {
    await cell(page, 'Hm').click()
    await click(page, leftHalf(await charBox(page, 'Ты')))
    await cell(page, 'B7').click()
    const file = await savedFile(page)
    expect(file).toContain('{Hm}Свет')
    expect(file).toContain('{B7}Ты позволил')
  })

  test('набранный H7 — аккорд, а не опечатка', async ({ page }) => {
    await chordInput(page).fill('H7')
    await expect(popup(page).locator('.chord-input')).not.toHaveClass(/unknown/)
    await expect(popup(page).getByText('Не похоже на аккорд')).toHaveCount(0)
  })
})

test.describe('разметка из файлов песен открывается в немецкой записи', () => {
  test.beforeEach(async ({ page }) => {
    await openBundle(page, KEPT_BUNDLE)
    await openSong(page, 'Фа мажор')
  })

  test('Bb показан как B, бас B — как H', async ({ page }) => {
    await expect(chord(page, 'B')).toBeVisible()
    await expect(chord(page, 'G/H')).toBeVisible()
    await expect(page.locator('main .song-sheet').getByText('Bb', { exact: true })).toHaveCount(0)
  })

  test('в фа мажоре подсвечены обе кнопки си-бемоля, си — нет', async ({ page }) => {
    await click(page, leftHalf(await charBox(page, 'Пять')))
    await expect(cell(page, 'B')).toHaveClass(/diatonic/)
    await expect(cell(page, 'A#')).toHaveClass(/diatonic/)
    await expect(cell(page, 'H')).not.toHaveClass(/diatonic/)
  })

  test('сохранённый файл — в немецкой записи и с пометкой notation=de', async ({ page }) => {
    const file = await savedFile(page)
    expect(file.split('\n')[0]).toContain('notation=de')
    expect(file).toContain('{B}три')
    expect(file).toContain('{G/H}семь')
  })
})
