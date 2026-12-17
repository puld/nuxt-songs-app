/**
 * Редактор аккордов глазами пользователя: вставка, окно аккорда, перенос
 * мышью и пальцем, повторы по проходам.
 *
 * Каждый тест — сценарий действий; результат — текст песни из «Сохранить
 * файл». Где важно ощущение (одинаково ли влево и вправо, не дёргается ли
 * текст), проверяется то, что видно на экране.
 *
 * Фикстура — test/e2e-editor/fixtures/bundle.txt:
 *   «Перенос»: Бо{G}же, слышать сло{C}{D}во снова / Ты позволил{Am} нам опять / …
 *   «Повторы»: повтор на всю строку, внутри строки, многострочный
 *   «Проходы»: /{2:Dm}Раз два три /2р.
 *   «Пустая»: без аккордов
 *   «Длинная»: 12 куплетов «рядNNа первая {X}строчка» — длиннее экрана
 */
import { test, expect } from '@playwright/test'
import {
  openEditor, openBundle, openSong, charBox, leftHalf, rightHalf, above, chord, center, click,
  mouseDrag, finger, popup, chordInput, insertAt, songText, originalSong,
  pixelsToMove, oldPlaceShown, linePitch, scrollLineTo, lineBox, caretOnSheet, overlaps, realFinger,
} from './lib/user.js'

const undo = (page) => page.getByRole('button', { name: /Отменить/ })
const redo = (page) => page.getByRole('button', { name: /Повторить/ })

test.beforeEach(async ({ page }) => {
  await openEditor(page)
})

// ---------------------------------------------------------------------------
test.describe('вставка аккорда', () => {
  test.beforeEach(async ({ page }) => openSong(page, 'Пустая'))

  test('левая половина буквы — аккорд перед ней, правая — после', async ({ page }) => {
    await insertAt(page, leftHalf(await charBox(page, 'без')), 'E')
    await insertAt(page, rightHalf(await charBox(page, 'Совсем', 1)), 'F')
    expect(await songText(page, '0004.txt')).toContain('Со{F}всем {E}без аккордов')
  })

  test('клик над строкой (в строке аккордов) — на эту строку, а не на строку выше', async ({ page }) => {
    // В куплете с аккордами над каждой строкой есть строка аккордов
    await openSong(page, 'Перенос')
    await insertAt(page, above(await charBox(page, 'Свет')), 'A')
    expect(await songText(page)).toContain('\n{A}Свет Твой')
  })

  test('клик левее начала строки (в поле листа) — аккорд в начало этой строки', async ({ page }) => {
    await openSong(page, 'Перенос')
    const first = await charBox(page, 'Свет')
    await insertAt(page, { x: first.x - 60, y: first.y + first.height / 2 }, 'E')
    expect(await songText(page)).toContain('\n{E}Свет Твой')
  })

  test('клик правее конца строки — аккорд в конце строки', async ({ page }) => {
    const last = await charBox(page, 'аккордов', 7)
    await insertAt(page, { x: last.x + last.width + 30, y: last.y + last.height / 2 }, 'B')
    expect(await songText(page, '0004.txt')).toContain('аккордов{B}\n')
  })

  test('нажал, повёл и отпустил мышью — аккорд там, где отпустил', async ({ page }) => {
    const from = leftHalf(await charBox(page, 'Совсем'))
    const to = leftHalf(await charBox(page, 'аккордов'))
    await mouseDrag(page, from, to.x - from.x, to.y - from.y)
    await expect(chordInput(page)).toBeFocused()
    await page.keyboard.type('C')
    await page.keyboard.press('Escape')
    expect(await songText(page, '0004.txt')).toContain('Совсем без {C}аккордов')
  })

  test('Esc до отпускания — окна нет и ничего не поставлено', async ({ page }) => {
    const from = leftHalf(await charBox(page, 'Совсем'))
    await mouseDrag(page, from, 60, 0, { release: false })
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(popup(page)).toHaveCount(0)
    expect(await songText(page, '0004.txt')).toBe(originalSong('0004.txt'))
  })

  test('пальцем: короткое касание открывает окно сразу, аккорд — из сетки', async ({ page }) => {
    await finger(page).tap(leftHalf(await charBox(page, 'ещё')))
    await expect(popup(page)).toBeVisible()
    await popup(page).getByRole('button', { name: 'D', exact: true }).click()
    expect(await songText(page, '0004.txt')).toContain('{D}ещё')
  })

  test('пальцем: окно без фокуса в поле — клавиатура не выезжает; коснулся поля — печатай', async ({ page }) => {
    await finger(page).tap(leftHalf(await charBox(page, 'ещё')))
    await expect(popup(page)).toBeVisible()
    await expect(chordInput(page)).not.toBeFocused()
    await chordInput(page).click()
    await expect(chordInput(page)).toBeFocused()
    await page.keyboard.type('N.C.')
    await page.keyboard.press('Escape')
    expect(await songText(page, '0004.txt')).toContain('{N.C.}ещё')
  })

  test('пальцем: правка существующего аккорда — тоже без фокуса в поле', async ({ page }) => {
    await openSong(page, 'Перенос')
    await finger(page).tap(await center(chord(page, 'G')))
    await expect(chordInput(page)).toHaveValue('G')
    await expect(chordInput(page)).not.toBeFocused()
  })

  test('мышью: окно сразу с фокусом в поле — можно печатать', async ({ page }) => {
    await click(page, leftHalf(await charBox(page, 'ещё')))
    await expect(chordInput(page)).toBeFocused()
  })

  test('пальцем: свайп — это прокрутка, не вставка', async ({ page }) => {
    await finger(page).drag(leftHalf(await charBox(page, 'ещё')), 0, -60, { steps: 4 })
    await expect(popup(page)).toHaveCount(0)
    await expect(page.locator('.loupe:visible')).toHaveCount(0)
  })

  test('пальцем: удержание и ведение — аккорд там, где отпустил', async ({ page }) => {
    const from = leftHalf(await charBox(page, 'ещё'))
    const to = leftHalf(await charBox(page, 'текста'))
    await finger(page).drag(from, to.x - from.x, to.y - from.y, { hold: 400 })
    await expect(popup(page)).toBeVisible()
    await popup(page).getByRole('button', { name: 'G', exact: true }).click()
    expect(await songText(page, '0004.txt')).toContain('ещё строка {G}текста')
  })
})

// ---------------------------------------------------------------------------
test.describe('окно аккорда', () => {
  test.beforeEach(async ({ page }) => openSong(page, 'Пустая'))

  test('набранное видно на листе сразу, ещё до закрытия окна', async ({ page }) => {
    await click(page, leftHalf(await charBox(page, 'без')))
    await page.keyboard.type('Am')
    await expect(chord(page, 'Am')).toBeVisible()
    await expect(popup(page)).toBeVisible()
  })

  test('Esc оставляет аккорд; одна отмена убирает вставку целиком, повтор возвращает', async ({ page }) => {
    await insertAt(page, leftHalf(await charBox(page, 'без')), 'Am7')
    await undo(page).click()
    expect(await songText(page, '0004.txt')).toBe(originalSong('0004.txt'))
    await redo(page).click()
    expect(await songText(page, '0004.txt')).toContain('{Am7}без')
  })

  test('набрал и стёр у нового — аккорда нет', async ({ page }) => {
    await click(page, leftHalf(await charBox(page, 'без')))
    await page.keyboard.type('G')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Escape')
    expect(await songText(page, '0004.txt')).toBe(originalSong('0004.txt'))
  })

  test('стёр текст у существующего и закрыл — аккорд остался прежним', async ({ page }) => {
    await openSong(page, 'Перенос')
    await click(page, await center(chord(page, 'G')))
    await expect(chordInput(page)).toHaveValue('G')
    await chordInput(page).fill('')
    await page.keyboard.press('Escape')
    expect(await songText(page)).toContain('Бо{G}же')
  })

  test('галочка «в строке» применяется сразу', async ({ page }) => {
    await click(page, leftHalf(await charBox(page, 'без')))
    await page.keyboard.type('G')
    await page.getByLabel(/внутри строки/i).check()
    await page.keyboard.press('Escape')
    expect(await songText(page, '0004.txt')).toContain('{_G}без')
  })

  test('аккорд из сетки ставится и закрывает окно', async ({ page }) => {
    await click(page, leftHalf(await charBox(page, 'без')))
    await popup(page).getByRole('button', { name: 'D7', exact: true }).click()
    await expect(popup(page)).toHaveCount(0)
    expect(await songText(page, '0004.txt')).toContain('{D7}без')
  })

  test('в сетке диезы, а не бемоли: A#, D#, G# — на гитаре так проще', async ({ page }) => {
    await click(page, leftHalf(await charBox(page, 'без')))
    for (const name of ['A#', 'D#', 'G#', 'A#m', 'D#7']) {
      await expect(popup(page).getByRole('button', { name, exact: true })).toBeVisible()
    }
    for (const name of ['Bb', 'Eb', 'Ab']) {
      await expect(popup(page).getByRole('button', { name, exact: true })).toHaveCount(0)
    }
    await popup(page).getByRole('button', { name: 'A#', exact: true }).click()
    expect(await songText(page, '0004.txt')).toContain('{A#}без')
  })

  test('«+ ещё аккорд после» — второй аккорд в ту же точку, следом', async ({ page }) => {
    await click(page, leftHalf(await charBox(page, 'без')))
    await page.keyboard.type('G')
    await page.getByRole('button', { name: /ещё после/ }).click()
    await page.keyboard.type('E')
    await page.keyboard.press('Escape')
    expect(await songText(page, '0004.txt')).toContain('{G}{E}без')
  })

  test('«Удалить» убирает аккорд', async ({ page }) => {
    await openSong(page, 'Перенос')
    await click(page, await center(chord(page, 'G')))
    await page.getByRole('button', { name: 'Удалить' }).click()
    expect(await songText(page)).toContain('Боже, слышать')
  })

  // Кружок «✕» у самого аккорда: на телефоне до «Удалить» внизу окна далеко
  const removeBtn = (page) => page.getByRole('button', { name: 'Снять аккорд' })

  test('кружок «✕» над аккордом снимает его', async ({ page }) => {
    await openSong(page, 'Перенос')
    await click(page, await center(chord(page, 'C')))
    await removeBtn(page).click()
    await expect(popup(page)).toHaveCount(0)
    const text = await songText(page)
    expect(text).toContain('сло{D}во')
    expect(text).not.toContain('{C}')
  })

  test('кружок «✕» стоит у своей надписи, не на соседях и не под окном', async ({ page }) => {
    await openSong(page, 'Перенос')
    for (const name of ['G', 'C', 'D', 'Am']) {
      await click(page, await center(chord(page, name)))
      const btn = await removeBtn(page).boundingBox()
      const own = await chord(page, name).boundingBox()
      // Рядом со своей надписью — по горизонтали над ней или сразу справа
      expect(btn.x).toBeLessThan(own.x + own.width + 40)
      expect(btn.x + btn.width).toBeGreaterThan(own.x - 4)
      for (const other of ['G', 'C', 'D', 'Am'].filter((n) => n !== name)) {
        expect(overlaps(btn, await chord(page, other).boundingBox())).toBe(false)
      }
      // Ничто его не закрывает: в центре кружка — он сам
      const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.getAttribute('aria-label'), { x: btn.x + btn.width / 2, y: btn.y + btn.height / 2 })
      expect(hit).toBe('Снять аккорд')
      await page.keyboard.press('Escape')
    }
  })

  test('кружок «✕» в плотной первой строке на телефоне не закрывает соседей', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 760 })
    const song = '#9 Плотная\n\n1. {Am}Мама {G}мы{F}ла {C}ра{G}му,\n{Dm}Папа {E}пи{Am}лит {E7}до{Am}ску'
    await openBundle(page, `#@bundle v=1 base=e2e songs-version=1 chords=stripped notation=de\n#@song 0009.txt\n${song}\n`)
    await openSong(page, 'Плотная')
    const labels = page.locator('main .chord-label')
    const count = await labels.count()
    for (let i = 0; i < count; i++) {
      await click(page, await center(labels.nth(i)))
      const btn = await removeBtn(page).boundingBox()
      for (let j = 0; j < count; j++) {
        if (j === i) continue
        const other = await labels.nth(j).boundingBox()
        expect(overlaps(btn, other), `аккорд ${i}: кружок на надписи ${j}`).toBe(false)
        // Нажимается кружок шире, чем виден (::before): тап по соседу не должен в него попасть
        const tap = await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('.chord-remove')), { x: other.x + other.width / 2, y: other.y + other.height / 2 })
        expect(tap, `аккорд ${i}: тап по надписи ${j} попадает в «✕»`).toBe(false)
      }
      const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.getAttribute('aria-label'), { x: btn.x + btn.width / 2, y: btn.y + btn.height / 2 })
      expect(hit, `аккорд ${i}: кружок закрыт`).toBe('Снять аккорд')
      await page.keyboard.press('Escape')
    }
  })

  test('у нового аккорда кружка «✕» нет — снимать нечего', async ({ page }) => {
    await openSong(page, 'Пустая')
    await click(page, leftHalf(await charBox(page, 'Совсем', 0)))
    await expect(popup(page)).toBeVisible()
    await expect(removeBtn(page)).toHaveCount(0)
  })

  test('клик мимо окна закрывает его, набранное остаётся', async ({ page }) => {
    await click(page, leftHalf(await charBox(page, 'без')))
    await page.keyboard.type('Em')
    await page.mouse.click(5, 300)
    await expect(popup(page)).toHaveCount(0)
    expect(await songText(page, '0004.txt')).toContain('{Em}без')
  })
})

// ---------------------------------------------------------------------------
test.describe('ремарка [поют братья] — не место для аккорда', () => {
  test.beforeEach(async ({ page }) => openSong(page, 'Ремарка'))

  test('клик мышью по ремарке окна не открывает', async ({ page }) => {
    await click(page, leftHalf(await charBox(page, 'поют', 1)))
    await expect(popup(page)).toHaveCount(0)
    expect(await songText(page, '0006.txt')).toBe(originalSong('0006.txt'))
  })

  test('касание пальцем по ремарке окна не открывает', async ({ page }) => {
    await finger(page).tap(leftHalf(await charBox(page, 'братья', 2)))
    await expect(popup(page)).toHaveCount(0)
    expect(await songText(page, '0006.txt')).toBe(originalSong('0006.txt'))
  })

  test('аккорд, перенесённый на ремарку, на неё не встаёт', async ({ page }) => {
    const pitch = await linePitch(page, 'Спаситель', 'поют')
    await mouseDrag(page, await center(chord(page, 'F')), 0, pitch, { steps: 16 })
    expect((await songText(page, '0006.txt')).split('\n').at(-1)).toBe('[поют братья]')
  })
})

// ---------------------------------------------------------------------------
test.describe('перенос мышью', () => {
  test.beforeEach(async ({ page }) => openSong(page, 'Перенос'))

  test('короткий клик по аккорду открывает его правку, а не переносит', async ({ page }) => {
    await click(page, await center(chord(page, 'G')))
    await expect(chordInput(page)).toHaveValue('G')
    await page.keyboard.press('Escape')
    expect(await songText(page)).toBe(originalSong())
  })

  test('дрожание руки меньше порога — тоже правка, а не перенос', async ({ page }) => {
    await mouseDrag(page, await center(chord(page, 'G')), 2, 1, { steps: 2 })
    await expect(chordInput(page)).toHaveValue('G')
    await page.keyboard.press('Escape')
    expect(await songText(page)).toBe(originalSong())
  })

  for (const name of ['G', 'D', 'Am']) {
    test(`на букву влево и на букву вправо — одинаковое движение (${name})`, async ({ page }) => {
      const grab = await center(chord(page, name))
      const left = await pixelsToMove(page, grab, -1)
      const right = await pixelsToMove(page, grab, 1)
      expect(Math.abs(left - right), `влево ${left}px, вправо ${right}px`).toBeLessThanOrEqual(4)
    })
  }

  test('перенос на k букв вправо попадает ровно на k-ю букву', async ({ page }) => {
    // G стоит перед «ж» в «Боже»; тащим на «е», «,», и через пробел на «с»
    const targets = [['Боже', 3, 'Бож{G}е,'], ['Боже,', 4, 'Боже{G},'], ['слышать', 0, ' {G}слышать']]
    for (const [word, i, expected] of targets) {
      // От позиции аккорда (левый край «ж») — к самой букве, а не к её краю
      const origin = await charBox(page, 'Боже', 2)
      const target = await charBox(page, word, i)
      await mouseDrag(page, await center(chord(page, 'G')), leftHalf(target).x - origin.x, 0, { steps: 16 })
      expect(await songText(page)).toContain(expected)
      await undo(page).click()
    }
  })

  test('перенос на k букв влево попадает ровно на k-ю букву', async ({ page }) => {
    // Am стоит перед пробелом после «позволил»; тащим на «л» и «и»
    const targets = [[7, 'позволи{Am}л нам'], [6, 'позвол{Am}ил нам']]
    for (const [i, expected] of targets) {
      const origin = await charBox(page, 'позволил ', 8)
      const target = await charBox(page, 'позволил', i)
      await mouseDrag(page, await center(chord(page, 'Am')), leftHalf(target).x - origin.x, 0, { steps: 16 })
      expect(await songText(page)).toContain(expected)
      await undo(page).click()
    }
  })

  test('вниз и вверх ровно на одну строку', async ({ page }) => {
    const pitch = await linePitch(page, 'позволил', 'Свет Твой')
    await mouseDrag(page, await center(chord(page, 'Am')), 0, pitch, { steps: 16 })
    let text = await songText(page)
    expect(text).toContain('Ты позволил нам опять')
    expect(text).toMatch(/Свет Твой в \{Am\}нас|Свет Твой в нас\{Am\}| \{Am\}проник|Твой \{Am\}в/)
    await undo(page).click()
    await mouseDrag(page, await center(chord(page, 'Am')), 0, -pitch, { steps: 16 })
    text = await songText(page)
    expect(text).toContain('Ты позволил нам опять')
    expect(text.split('\n')[2]).toMatch(/\{Am\}/)
  })

  test('на занятое место — встаёт следом за стоящими там', async ({ page }) => {
    const from = await charBox(page, 'Боже', 2)
    const to = await charBox(page, 'слово', 3)
    await mouseDrag(page, await center(chord(page, 'G')), to.x - from.x, 0, { steps: 24 })
    expect(await songText(page)).toContain('сло{C}{D}{G}во')
  })

  test('довёл до кластера и рука подрагивает — позиция не прыгает, аккорд встаёт в кластер', async ({ page }) => {
    const from = await charBox(page, 'Боже', 2)
    const to = await charBox(page, 'слово', 3)
    const grab = await center(chord(page, 'G'))
    await mouseDrag(page, grab, leftHalf(to).x - from.x, 0, { steps: 24, release: false })
    // слово раздвинулось под кластер; рука дрожит на ±3 px
    const end = { x: grab.x + leftHalf(to).x - from.x, y: grab.y }
    for (let k = 0; k < 12; k++) {
      await page.mouse.move(end.x + (k % 2 ? 3 : -3), end.y)
      await page.waitForTimeout(25)
    }
    await page.mouse.move(end.x, end.y)
    await page.mouse.up()
    expect(await songText(page)).toContain('сло{C}{D}{G}во')
  })

  test('отпустил на том же месте — ничего не изменилось и отменять нечего', async ({ page }) => {
    const grab = await center(chord(page, 'G'))
    await page.mouse.move(grab.x, grab.y)
    await page.mouse.down()
    await page.mouse.move(grab.x + 20, grab.y, { steps: 4 })
    await page.mouse.move(grab.x, grab.y, { steps: 4 })
    await page.mouse.up()
    await page.keyboard.press('Escape')
    expect(await songText(page)).toBe(originalSong())
    await expect(undo(page)).toBeDisabled()
  })

  test('Esc во время переноса — всё как было', async ({ page }) => {
    await mouseDrag(page, await center(chord(page, 'G')), 80, 0, { release: false })
    await page.keyboard.press('Escape')
    await page.mouse.up()
    expect(await songText(page)).toBe(originalSong())
  })

  test('аккорд из кластера: пока тащишь, слово на старом месте не сдвигается', async ({ page }) => {
    const before = await charBox(page, 'слово', 3)
    await mouseDrag(page, await center(chord(page, 'D')), 90, 0, { release: false, steps: 24 })
    const during = await charBox(page, 'слово', 3)
    expect(Math.abs(during.x - before.x)).toBeLessThan(1)
    await page.mouse.up()
    expect(await songText(page)).toMatch(/сло\{C\}во.*\{D\}/)
  })

  test('перенос отменяется одним шагом', async ({ page }) => {
    await mouseDrag(page, await center(chord(page, 'G')), 60, 0)
    expect(await songText(page)).not.toBe(originalSong())
    await undo(page).click()
    expect(await songText(page)).toBe(originalSong())
  })

  test('во время переноса видны старая позиция и сам аккорд на новом месте', async ({ page }) => {
    await mouseDrag(page, await center(chord(page, 'G')), 60, 0, { release: false })
    expect(await oldPlaceShown(page)).toBe(true)
    await page.keyboard.press('Escape')
    await page.mouse.up()
    expect(await oldPlaceShown(page)).toBe(false)
  })
})

// ---------------------------------------------------------------------------
test.describe('перенос пальцем', () => {
  test.beforeEach(async ({ page }) => openSong(page, 'Перенос'))

  test('аккорд хватается и когда палец чуть мимо надписи', async ({ page }) => {
    const g = await chord(page, 'G').boundingBox()
    const from = { x: g.x + g.width / 2, y: g.y + g.height + 8 }
    const to = await charBox(page, 'слышать', 0)
    const origin = await charBox(page, 'Боже', 2)
    await finger(page).drag(from, leftHalf(to).x - origin.x, 0, { steps: 20 })
    expect(await songText(page)).toContain(' {G}слышать')
  })

  for (const name of ['G', 'D']) {
    test(`пальцем на букву влево и вправо — одинаково (${name})`, async ({ page }) => {
      const grab = await center(chord(page, name))
      const left = await pixelsToMove(page, grab, -1, { touch: true })
      const right = await pixelsToMove(page, grab, 1, { touch: true })
      expect(Math.abs(left - right), `влево ${left}px, вправо ${right}px`).toBeLessThanOrEqual(4)
    })
  }

  test('лупа — сразу при касании аккорда, без сдвига; отпустил — открылось окно, лупы нет', async ({ page }) => {
    const f = finger(page)
    const grab = await center(chord(page, 'G'))
    await f.down(grab)
    await expect(page.locator('.loupe:visible')).toHaveCount(1)
    await page.waitForTimeout(400) // просто держим
    await expect(page.locator('.loupe:visible')).toHaveCount(1)
    await f.up(grab)
    await expect(page.locator('.loupe:visible')).toHaveCount(0)
    await expect(popup(page)).toBeVisible()
    expect(await songText(page)).toBe(originalSong())
  })

  test('пока тащишь пальцем, видна лупа; отпустил — лупы нет', async ({ page }) => {
    const f = finger(page)
    const grab = await center(chord(page, 'G'))
    await f.drag(grab, 50, 0, { release: false })
    await expect(page.locator('.loupe:visible')).toHaveCount(1)
    await f.up({ x: grab.x + 50, y: grab.y })
    await expect(page.locator('.loupe:visible')).toHaveCount(0)
  })
})

// ---------------------------------------------------------------------------
test.describe('повторы по проходам', () => {
  const toggle = (page, text = '/2р.') => page.locator('main button').filter({ hasText: text }).first()
  const collapse = (page) => page.getByRole('button', { name: /Свернуть/ }).first()
  const count = async (page, needle) => {
    let n = 0
    for (;;) { try { await charBox(page, needle, 0, n); n++ } catch { return n } }
  }

  test.beforeEach(async ({ page }) => openSong(page, 'Повторы'))

  test('«/2р.» разворачивает повтор, значок сворачивает обратно', async ({ page }) => {
    expect(await count(page, 'Целая строка повтора')).toBe(1)
    await toggle(page).click()
    expect(await count(page, 'Целая строка повтора')).toBe(2)
    await collapse(page).click()
    expect(await count(page, 'Целая строка повтора')).toBe(1)
  })

  test('повтор на всю строку — копии отдельными строками; внутри строки — в одной', async ({ page }) => {
    await toggle(page).click()
    const a = await charBox(page, 'Целая', 0, 0)
    const b = await charBox(page, 'Целая', 0, 1)
    expect(b.y).toBeGreaterThan(a.y + 5)
    await page.locator('main button').filter({ hasText: '/2р.' }).first().click() // второй повтор — внутри строки
    const c = await charBox(page, 'строки повтор', 0, 0)
    const d = await charBox(page, 'строки повтор', 0, 1)
    expect(Math.abs(d.y - c.y)).toBeLessThan(4)
  })

  test('аккорд во второй копии — только второму проходу, свернуть нельзя', async ({ page }) => {
    await toggle(page).click()
    await insertAt(page, leftHalf(await charBox(page, 'Целая', 0, 1)), 'E')
    expect(await songText(page, '0002.txt')).toContain('/{2:E}Целая строка повтора /2р.')
    await expect(collapse(page)).toBeDisabled()
  })

  test('общий аккорд, перенесённый во второй копии, в первой остаётся на месте', async ({ page }) => {
    await insertAt(page, leftHalf(await charBox(page, 'Целая')), 'E')
    await toggle(page).click()
    const from = await charBox(page, 'Целая', 0, 1)
    const to = await charBox(page, 'строка', 0, 1)
    await mouseDrag(page, await center(chord(page, 'E', 1)), to.x - from.x, 0, { steps: 20 })
    const text = await songText(page, '0002.txt')
    expect(text).toContain('{1:E}Целая')
    expect(text).toContain('{2:E}строка')
  })

  test('правка общего аккорда в одной копии меняет только её проход', async ({ page }) => {
    await insertAt(page, leftHalf(await charBox(page, 'Целая')), 'E')
    await toggle(page).click()
    await click(page, await center(chord(page, 'E', 0)))
    await chordInput(page).fill('F')
    await page.keyboard.press('Escape')
    const text = await songText(page, '0002.txt')
    expect(text).toMatch(/\{1:F\}\{2:E\}Целая|\{2:E\}\{1:F\}Целая/)
  })

  test('аккорд из-за повтора, перенесённый во вторую копию, — только второму проходу', async ({ page }) => {
    await insertAt(page, leftHalf(await charBox(page, 'Внутри')), 'A')
    await toggle(page).click()
    const from = await charBox(page, 'Внутри')
    const to = await charBox(page, 'Целая', 0, 1)
    await mouseDrag(page, await center(chord(page, 'A')), to.x - from.x, to.y - from.y, { steps: 24 })
    expect(await songText(page, '0002.txt')).toContain('/{2:A}Целая')
  })

  test('аккорд прохода, вынесенный из повтора, теряет номер', async ({ page }) => {
    await toggle(page).click()
    await insertAt(page, leftHalf(await charBox(page, 'Целая', 0, 1)), 'E')
    const from = await charBox(page, 'Целая', 0, 1)
    const to = await charBox(page, 'Внутри')
    await mouseDrag(page, await center(chord(page, 'E')), to.x - from.x, to.y - from.y, { steps: 24 })
    const text = await songText(page, '0002.txt')
    expect(text).toContain('{E}Внутри')
    expect(text).not.toContain(':E}')
  })

  test('одинаковый аккорд в обеих копиях становится общим — свернуть снова можно', async ({ page }) => {
    await toggle(page).click()
    await insertAt(page, leftHalf(await charBox(page, 'Целая', 0, 1)), 'E')
    await insertAt(page, leftHalf(await charBox(page, 'Целая', 0, 0)), 'E')
    expect(await songText(page, '0002.txt')).toContain('/{E}Целая')
    await expect(collapse(page)).toBeEnabled()
  })

  test('песня с пометками проходов открывается с развёрнутым повтором', async ({ page }) => {
    await openSong(page, 'Проходы')
    expect(await count(page, 'Раз два три')).toBe(2)
    await expect(collapse(page)).toBeDisabled()
  })

  test('клик сразу правее «/2р.» ставит аккорд после повтора', async ({ page }) => {
    const b = await toggle(page).boundingBox()
    await insertAt(page, { x: b.x + b.width + 6, y: b.y + b.height / 2 }, 'H')
    expect(await songText(page, '0002.txt')).toMatch(/повтора \/2р\.\{H\}/)
  })

  test('многострочный повтор разворачивается в три копии', async ({ page }) => {
    await toggle(page, '/3р.').click()
    expect(await count(page, 'вторая строка')).toBe(3)
  })
})

// ---------------------------------------------------------------------------
// Окно аккорда открыто для места в тексте: там палочка, а строку с её
// аккордами окно не закрывает — где бы на экране строка ни была
const SCREENS = [
  { name: 'телефон', viewport: { width: 390, height: 760 }, touch: true },
  { name: 'ноутбук', viewport: { width: 1280, height: 900 }, touch: false },
]
const SPOTS = [
  { name: 'вверху', frac: 0.2, line: 'ряд03а' },
  { name: 'в середине', frac: 0.5, line: 'ряд06а' },
  { name: 'внизу', frac: 0.85, line: 'ряд09а' },
  { name: 'в конце песни', frac: 0.85, line: 'ряд12а' },
]
const LINE_CHORD = { ряд03а: 'E', ряд06а: 'A', ряд09а: 'Dm', ряд12а: 'Gm' }

for (const screen of SCREENS) {
  test.describe(`окно аккорда не закрывает строку — ${screen.name}`, () => {
    test.use({ viewport: screen.viewport })
    test.beforeEach(async ({ page }) => openSong(page, 'Длинная'))

    const press = (page, p) => (screen.touch ? finger(page).tap(p) : click(page, p))

    /** Палочка на месте, строка и её аккорд видны: не под окном и не под шапкой. */
    async function expectPlaceVisible(page, needle, chordName, text = `${needle} первая строчка куплета`) {
      await expect(popup(page)).toBeVisible()
      await page.waitForTimeout(80)
      const box = await popup(page).boundingBox()
      // Строка целиком: «рядNNа первая строчка куплета»
      const line = await lineBox(page, text)
      const label = await chord(page, chordName).boundingBox()
      const header = await page.locator('main header').boundingBox()
      const view = page.viewportSize()
      expect(overlaps(box, line), 'окно закрывает строку').toBe(false)
      expect(overlaps(box, label), 'окно закрывает аккорд строки').toBe(false)
      expect(line.y, 'строка под шапкой').toBeGreaterThanOrEqual(header.y + header.height)
      expect(label.y, 'аккорд под шапкой').toBeGreaterThanOrEqual(header.y + header.height)
      expect(line.y + line.height, 'строка за нижним краем').toBeLessThanOrEqual(view.height)
      const caret = await caretOnSheet(page)
      expect(caret, 'нет палочки места').not.toBeNull()
      expect(overlaps(box, caret), 'окно закрывает палочку').toBe(false)
      expect(caret.x).toBeGreaterThanOrEqual(line.x - 2)
      expect(caret.x).toBeLessThanOrEqual(line.x + line.width + 2)
      expect(overlaps(caret, line), 'палочка не на строке').toBe(true)
    }

    for (const spot of SPOTS) {
      test(`новый аккорд, строка ${spot.name}`, async ({ page }) => {
        await scrollLineTo(page, spot.line, spot.frac)
        await press(page, leftHalf(await charBox(page, spot.line, 1)))
        await expectPlaceVisible(page, spot.line, LINE_CHORD[spot.line])
      })

      test(`правка аккорда, строка ${spot.name}`, async ({ page }) => {
        await scrollLineTo(page, spot.line, spot.frac)
        await press(page, await center(chord(page, LINE_CHORD[spot.line])))
        await expectPlaceVisible(page, spot.line, LINE_CHORD[spot.line])
        // Палочка — у самого аккорда: перед «строчка»
        const caret = await caretOnSheet(page)
        const word = await charBox(page, `${spot.line} первая строчка`, `${spot.line} первая `.length)
        expect(Math.abs(caret.x - word.x)).toBeLessThanOrEqual(3)
      })
    }

    test('набранный аккорд раздвинул текст — палочка и окно идут за местом', async ({ page }) => {
      await scrollLineTo(page, 'ряд06а', 0.5)
      // Второй аккорд в тот же кластер: под кластером слово раздвигается
      await press(page, await center(chord(page, 'A')))
      await page.getByRole('button', { name: /ещё после/ }).click()
      await page.keyboard.type('E7')
      if (screen.touch) await chordInput(page).fill('E7')
      // Раздвинутое слово на узком экране переносит хвост строки — сверяем начало
      await expectPlaceVisible(page, 'ряд06а', 'A', 'ряд06а первая строчка')
      expect(await songText(page, '0005.txt')).toContain('{A}{E7}строчка')
    })
  })
}

// ---------------------------------------------------------------------------
// Настоящие касания на телефоне: браузер сам шлёт touch- и pointer-события
test.describe('перенос настоящим пальцем — телефон', () => {
  test.use({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true })
  test.beforeEach(async ({ page }) => openSong(page, 'Перенос'))

  // Строка у верха экрана: над пальцем лупе места нет, она встаёт сбоку — у
  // аккорда в правой половине строки слева. Палец, идущий влево, заходит под
  // окно лупы — позиция всё равно считается по листу, а не по копии в лупе
  for (const [dir, word] of [[-1, 'слышать'], [1, 'снова']]) {
    test(`аккорд у правого края, строка вверху — палец ${dir < 0 ? 'влево' : 'вправо'}, лупа до конца`, async ({ page }) => {
      const f = await realFinger(page)
      const grab = await center(chord(page, 'D'))
      const to = await charBox(page, word, 1)
      await f.down(grab)
      // Позиция аккорда — середина зазора «сло|во»: от неё палец и отсчитывается
      const o = await charBox(page, 'слово', 2)
      const v = await charBox(page, 'слово', 3)
      await f.moveBy(leftHalf(to).x - (o.x + o.width + v.x) / 2)
      await expect(page.locator('.loupe:visible'), 'лупа пропала').toHaveCount(1)
      await f.up()
      const text = await songText(page)
      expect(text).toContain(dir < 0 ? `с{D}лышать` : `с{D}нова`)
    })
  }

  /** Пунктирная палочка в окне лупы (видимом), если есть. */
  const loupeOldPlace = (page) => page.evaluate(() => {
    const loupe = document.querySelector('.loupe')
    if (!loupe || getComputedStyle(loupe).visibility === 'hidden') return null
    const box = loupe.getBoundingClientRect()
    for (const el of loupe.querySelectorAll('*')) {
      if (getComputedStyle(el).borderLeftStyle !== 'dashed') continue
      const r = el.getBoundingClientRect()
      if (r.height > 10 && r.x >= box.x && r.x <= box.right && r.y >= box.y && r.bottom <= box.bottom + 1) return { x: r.x, y: r.y, height: r.height }
    }
    return null
  })

  /** Сколько в лупе «приподнятых» аккордов — карточек с тенью. */
  const liftedInLoupe = (page) => page.evaluate(() => [...document.querySelectorAll('.loupe *')]
    .filter((el) => el.textContent.trim() && el.children.length === 0 && getComputedStyle(el).boxShadow !== 'none').length)

  test('схватил аккорд — в лупе он сразу карточкой; поехал — карточка одна, у палочки', async ({ page }) => {
    const f = await realFinger(page)
    await f.down(await center(chord(page, 'D')))
    await expect(page.locator('.loupe:visible')).toHaveCount(1)
    expect(await liftedInLoupe(page)).toBe(1)
    await f.moveBy(30, 0, 8)
    expect(await liftedInLoupe(page)).toBe(1)
    await f.up()
  })

  test('первая правка не сдвигает лист: место под «черновик сохранён» в шапке есть заранее', async ({ page }) => {
    const before = await page.locator('main .song-sheet').boundingBox()
    await finger(page).tap(leftHalf(await charBox(page, 'опять', 1)))
    await chordInput(page).fill('F')
    await page.keyboard.press('Escape')
    await expect(page.locator('main header')).toContainText('черновик сохранён')
    const after = await page.locator('main .song-sheet').boundingBox()
    expect(after.y).toBe(before.y)
  })

  test('в лупе видна палочка старого места — у фантома аккорда', async ({ page }) => {
    const f = await realFinger(page)
    await f.down(await center(chord(page, 'G')))
    // Пока не поехал — старого места ещё нет
    expect(await loupeOldPlace(page)).toBeNull()
    // Недалеко: лупа увеличивает вдвое и держит в центре новое место — старое
    // при дальнем переносе честно уходит за край окна
    await f.moveBy(25, 0, 8)
    const stick = await loupeOldPlace(page)
    expect(stick, 'в лупе нет палочки старого места').not.toBeNull()
    // Фантом G в лупе — бледная надпись; палочка у её левого края (аккорд стоял перед «же»)
    const phantom = await page.evaluate(() => {
      const el = [...document.querySelectorAll('.loupe [data-chord]')].find((e) => e.textContent.trim() === 'G' && Number(getComputedStyle(e).opacity) < 0.6)
      const r = el?.getBoundingClientRect()
      return r && { x: r.x, y: r.y, height: r.height }
    })
    expect(phantom, 'в лупе нет фантома').not.toBeNull()
    expect(Math.abs(stick.x - phantom.x), 'палочка далеко от фантома').toBeLessThanOrEqual(12)
    expect(stick.y, 'палочка не под фантомом').toBeGreaterThan(phantom.y)
    await f.up()
    expect(await loupeOldPlace(page)).toBeNull()
  })

  test('лупа не перехватывает касание: под её аккордами — лист, а не копия', async ({ page }) => {
    const f = await realFinger(page)
    await f.down(await center(chord(page, 'D')))
    await expect(page.locator('.loupe:visible')).toHaveCount(1)
    const caught = await page.evaluate(() => [...document.querySelectorAll('.loupe [data-chord], .loupe [data-src]')]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0)
      .filter((r) => document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.loupe')).length)
    await f.up()
    expect(caught, 'элементы копии в лупе ловят указатель').toBe(0)
  })

  test('шапка выросла посреди переноса — аккорд встаёт туда же, куда без этого', async ({ page }) => {
    const drag = async (grow) => {
      const f = await realFinger(page)
      const grab = await center(chord(page, 'D'))
      await f.down(grab)
      await f.moveBy(-8, 0, 4)
      // Так бывает, когда в шапке появляется «черновик сохранён»: лист съезжает вниз
      if (grow) await page.evaluate(() => { document.querySelector('main header').style.paddingBottom = '20px' })
      await f.moveBy(-40, 0, 12)
      await expect(page.locator('.loupe:visible')).toHaveCount(1)
      await f.up()
      return songText(page)
    }
    const plain = await drag(false)
    expect(plain).not.toBe(originalSong())
    await undo(page).click()
    expect(await songText(page)).toBe(originalSong())
    expect(await drag(true)).toBe(plain)
  })
})
