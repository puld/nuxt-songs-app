/**
 * Действия пользователя в редакторе аккордов — без знания устройства кода.
 *
 * Буквы ищутся по видимому тексту: строки собираются по положению символов
 * на экране, как их видит человек. Аккорды — по видимой подписи. Результат
 * проверяется по файлу «Сохранить файл» — точному тексту песни.
 */
import { expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Без import.meta: тесты проекта собираются без "type": "module" (см. CLAUDE.md)
export const BUNDLE = resolve(process.cwd(), 'test/e2e-editor/fixtures/bundle.txt')

/** Открыть редактор и загрузить фикстуру через кнопку на пустом экране. */
export async function openEditor(page) {
  await page.goto('/chord-editor.html')
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByText('Открыть файл песен…').click(),
  ])
  await chooser.setFiles(BUNDLE)
  await expect(page.locator('aside li').first()).toBeVisible()
}

/** Открыть редактор со своим бандлом (текстом), а не с общей фикстурой. */
export async function openBundle(page, text) {
  await page.goto('/chord-editor.html')
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByText('Открыть файл песен…').click(),
  ])
  await chooser.setFiles({ name: 'songs.txt', mimeType: 'text/plain', buffer: Buffer.from(text) })
  await expect(page.locator('aside li').first()).toBeVisible()
}

/** Файл «Сохранить файл» целиком — с шапкой. */
export async function savedFile(page) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Сохранить файл/ }).click(),
  ])
  return readFileSync(await download.path(), 'utf8')
}

/** Открыть песню по названию в списке. */
export async function openSong(page, title) {
  await page.locator('aside li').filter({ hasText: title }).first().click()
  await expect(page.locator('main h1')).toContainText(title)
  await sheetSettled(page)
}

/**
 * Дождаться, пока лист перестанет двигаться. На телефоне при переходе от
 * списка к песне лист в первом кадре ещё узкий и встаёт на место кадром позже
 * (в Chromium 160 — на 11px вбок): буква, измеренная сразу, через миг уже не там,
 * и палец промахивался на одну границу.
 */
export async function sheetSettled(page) {
  await page.waitForFunction(() => new Promise((resolve) => {
    const box = () => {
      const r = document.querySelector('main .song-sheet')?.getBoundingClientRect()
      return r ? `${r.x}|${r.y}|${r.width}` : ''
    }
    const a = box()
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(a !== '' && a === box())))
  }), null, { polling: 50 })
}

/**
 * Прямоугольник буквы: строка с фрагментом `needle` (видимый текст), буква
 * под номером `index` во фрагменте. `occurrence` — какое по счёту вхождение.
 */
export async function charBox(page, needle, index = 0, occurrence = 0) {
  const box = await page.evaluate(([needle, index, occurrence]) => {
    const root = document.querySelector('main')
    const chars = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement
      if (!el || el.closest('[aria-hidden="true"], button, header, .popup, .loupe')) continue
      for (let i = 0; i < node.data.length; i++) {
        const range = document.createRange()
        range.setStart(node, i)
        range.setEnd(node, i + 1)
        const r = range.getBoundingClientRect()
        if (r.width === 0 && node.data[i] !== ' ') continue
        chars.push({ ch: node.data[i], left: r.left, right: r.right, top: r.top, bottom: r.bottom })
      }
    }
    // Строки экрана — по вертикали, внутри строки — слева направо
    chars.sort((a, b) => a.top - b.top || a.left - b.left)
    const lines = []
    for (const c of chars) {
      const line = lines[lines.length - 1]
      if (line && Math.abs(line[0].top - c.top) < 4) line.push(c)
      else lines.push([c])
    }
    let seen = 0
    for (const line of lines) {
      line.sort((a, b) => a.left - b.left)
      const text = line.map((c) => c.ch).join('')
      let from = 0
      for (;;) {
        const at = text.indexOf(needle, from)
        if (at === -1) break
        if (seen++ === occurrence) {
          const c = line[at + index]
          return { x: c.left, y: c.top, width: c.right - c.left, height: c.bottom - c.top }
        }
        from = at + 1
      }
    }
    return null
  }, [needle, index, occurrence])
  if (!box) throw new Error(`На листе нет «${needle}» (вхождение ${occurrence})`)
  return box
}

/** Точки на букве: левая и правая половина, середина по высоте; над строкой — в строке аккордов. */
export const leftHalf = (b) => ({ x: b.x + b.width * 0.25, y: b.y + b.height / 2 })
export const rightHalf = (b) => ({ x: b.x + b.width * 0.75, y: b.y + b.height / 2 })
export const above = (b) => ({ x: b.x + b.width * 0.25, y: b.y - b.height * 0.6 })

/** Видимая подпись аккорда на листе (n-я, если таких несколько). */
export function chord(page, name, n = 0) {
  return page.locator('main .song-sheet').getByText(name, { exact: true }).nth(n)
}

export async function center(locator) {
  const b = await locator.boundingBox()
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

export async function click(page, point) {
  await page.mouse.click(point.x, point.y)
}

/** Перетащить мышью из точки на (dx, dy) шагами; `release: false` — не отпускать. */
export async function mouseDrag(page, from, dx, dy, { steps = 12, release = true } = {}) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let k = 1; k <= steps; k++) {
    await page.mouse.move(from.x + (dx * k) / steps, from.y + (dy * k) / steps)
    await page.waitForTimeout(20)
  }
  if (release) await page.mouse.up()
}

/** Касание пальцем: события указателя с pointerType touch. */
export function finger(page) {
  const fire = (type, p) => page.evaluate(([type, x, y]) => {
    const el = document.elementFromPoint(x, y) || document.body
    el.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 11, isPrimary: true,
      button: type === 'pointermove' ? -1 : 0, clientX: x, clientY: y,
    }))
  }, [type, p.x, p.y])
  return {
    down: (p) => fire('pointerdown', p),
    move: (p) => fire('pointermove', p),
    up: (p) => fire('pointerup', p),
    async tap(p) { await fire('pointerdown', p); await page.waitForTimeout(40); await fire('pointerup', p) },
    async drag(from, dx, dy, { steps = 12, hold = 0, release = true } = {}) {
      await fire('pointerdown', from)
      if (hold) await page.waitForTimeout(hold)
      for (let k = 1; k <= steps; k++) {
        await fire('pointermove', { x: from.x + (dx * k) / steps, y: from.y + (dy * k) / steps })
        await page.waitForTimeout(20)
      }
      if (release) await fire('pointerup', { x: from.x + dx, y: from.y + dy })
    },
  }
}

/** Окно ввода аккорда. */
export const popup = (page) => page.locator('.popup')
export const chordInput = (page) => page.getByLabel('Своё обозначение аккорда')

/** Поставить аккорд кликом в точку и набором. */
export async function insertAt(page, point, name) {
  await click(page, point)
  await expect(chordInput(page)).toBeFocused()
  await page.keyboard.type(name)
  await page.keyboard.press('Escape')
  await expect(popup(page)).toHaveCount(0)
}

/** Текст песни из файла «Сохранить файл». */
export async function songText(page, file = '0001.txt') {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Сохранить файл/ }).click(),
  ])
  const text = readFileSync(await download.path(), 'utf8')
  const start = text.indexOf(`#@song ${file}\n`)
  if (start === -1) throw new Error(`В файле нет ${file}`)
  const body = text.slice(start + `#@song ${file}\n`.length)
  const end = body.indexOf('\n#@song ')
  // Хвостовой перевод строки — оформление файла, а не текст песни
  return (end === -1 ? body : body.slice(0, end)).replace(/\n+$/, '')
}

/** Первая строка куплета песни 1 в исходном виде — для сравнения «ничего не изменилось». */
export function originalSong(file = '0001.txt') {
  const text = readFileSync(BUNDLE, 'utf8')
  const start = text.indexOf(`#@song ${file}\n`) + `#@song ${file}\n`.length
  const body = text.slice(start)
  const end = body.indexOf('\n#@song ')
  return (end === -1 ? body : body.slice(0, end)).replace(/\n+$/, '')
}

/**
 * Сколько пикселей нужно провести, чтобы аккорд сменил позицию. Сигнал —
 * то, что видит пользователь: появилась бледная пунктирная палочка старой
 * позиции. В конце — Esc, ничего не меняется.
 */
export async function pixelsToMove(page, grab, dir, { touch = false, axis = 'x', limit = 90 } = {}) {
  const f = finger(page)
  if (touch) await f.down(grab)
  else { await page.mouse.move(grab.x, grab.y); await page.mouse.down() }
  let moved = Infinity
  for (let px = 1; px <= limit; px++) {
    const p = axis === 'x' ? { x: grab.x + dir * px, y: grab.y } : { x: grab.x, y: grab.y + dir * px }
    if (touch) await f.move(p)
    else await page.mouse.move(p.x, p.y)
    await page.waitForTimeout(15)
    if (await oldPlaceShown(page)) { moved = px; break }
  }
  await page.keyboard.press('Escape')
  if (touch) await f.up(grab)
  else await page.mouse.up()
  return moved
}

/** Видна ли бледная пунктирная палочка старой позиции. */
export function oldPlaceShown(page) {
  // Палочка — пунктирная вертикальная черта; кнопка «+ модуляция» тоже
  // пунктирная и абсолютная, но это кнопка, а не отметка места
  return page.evaluate(() => [...document.querySelectorAll('main *')].some((el) => {
    const s = getComputedStyle(el)
    return el.tagName !== 'BUTTON' && s.position === 'absolute' && s.borderLeftStyle === 'dashed' && el.offsetHeight > 10
  }))
}

/** Расстояние между строками экрана — по двум строкам с фрагментами. */
export async function linePitch(page, upper, lower) {
  const a = await charBox(page, upper)
  const b = await charBox(page, lower)
  return b.y - a.y
}

/** Прокрутить лист так, чтобы строка с `needle` встала на долю `frac` высоты окна (насколько позволит прокрутка). */
export async function scrollLineTo(page, needle, frac) {
  const b = await charBox(page, needle)
  await page.evaluate(([y]) => {
    const main = document.querySelector('main')
    main.scrollTop += y
  }, [b.y - frac * page.viewportSize().height])
  await page.waitForTimeout(50)
}

/** Прямоугольник строки экрана с фрагментом `needle`: от первой до последней буквы. */
export async function lineBox(page, needle) {
  const first = await charBox(page, needle, 0)
  const last = await charBox(page, needle, needle.length - 1)
  return { x: first.x, y: Math.min(first.y, last.y), width: last.x + last.width - first.x, height: Math.max(first.height, last.height) }
}

/** Палочка места аккорда: тонкая сплошная вертикальная черта на листе (не пунктир старой позиции). */
export function caretOnSheet(page) {
  return page.evaluate(() => {
    for (const el of document.querySelectorAll('main *')) {
      const s = getComputedStyle(el)
      if (s.position !== 'absolute' || s.visibility === 'hidden' || s.borderLeftStyle === 'dashed') continue
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.width <= 3 && r.height > 10) return { x: r.x, y: r.y, width: r.width, height: r.height }
    }
    return null
  })
}

/** Пересекаются ли прямоугольники. */
export const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/**
 * Настоящий палец: касания через протокол браузера (нужен контекст с
 * hasTouch). В отличие от finger(), браузер сам решает, отдать ли жест
 * прокрутке, и шлёт touchmove — так ловятся ошибки, которых синтетические
 * pointer-события не видят.
 */
export async function realFinger(page) {
  const cdp = await page.context().newCDPSession(page)
  const points = (p) => [{ x: p.x, y: p.y, id: 1, radiusX: 2, radiusY: 2, force: 1 }]
  let at = null
  return {
    async down(p) { at = p; await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(p) }); await page.waitForTimeout(40) },
    async moveBy(dx, dy = 0, steps = 20) {
      const from = at
      for (let k = 1; k <= steps; k++) {
        at = { x: from.x + (dx * k) / steps, y: from.y + (dy * k) / steps }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(at) })
        await page.waitForTimeout(25)
      }
    },
    async up() { await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(80) },
  }
}
