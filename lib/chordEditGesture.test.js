import { describe, it, expect } from 'vitest'
import {
  HOLD_MS,
  TOUCH_SLOP,
  touchIntent,
  popupPlacement,
  shiftDrag,
  nearestChordWithin,
  loupePlacement,
  loupeOffset,
} from './chordEditGesture'

describe('touchIntent — касание, удержание или прокрутка', () => {
  it('палец поехал раньше удержания — прокрутка', () => {
    expect(touchIntent({ elapsed: 50, moved: TOUCH_SLOP + 1 })).toBe('scroll')
  })

  it('удержал на месте — выбор позиции', () => {
    expect(touchIntent({ elapsed: HOLD_MS, moved: 3 })).toBe('hold')
  })

  it('рано решать', () => {
    expect(touchIntent({ elapsed: HOLD_MS - 1, moved: TOUCH_SLOP })).toBe('pending')
  })

  it('сдвиг важнее времени: поехал после удержания — всё равно прокрутка (решение принимается до сдвига)', () => {
    expect(touchIntent({ elapsed: HOLD_MS + 100, moved: TOUCH_SLOP + 5 })).toBe('scroll')
  })
})

describe('nearestChordWithin — аккорд под пальцем с запасом', () => {
  const boxes = [
    { id: 1, left: 100, right: 120, top: 50, bottom: 62 },
    { id: 2, left: 130, right: 150, top: 50, bottom: 62 },
  ]

  it('внутри надписи — она', () => {
    expect(nearestChordWithin(boxes, 110, 55)).toBe(1)
  })

  it('мимо, но в радиусе — ближайшая', () => {
    expect(nearestChordWithin(boxes, 127, 70)).toBe(2)
    expect(nearestChordWithin(boxes, 110, 72)).toBe(1)
  })

  it('дальше радиуса — ничего', () => {
    expect(nearestChordWithin(boxes, 110, 90)).toBeNull()
    expect(nearestChordWithin([], 0, 0)).toBeNull()
  })
})

describe('loupePlacement — окно лупы', () => {
  const view = { width: 160, height: 80, viewWidth: 400, viewHeight: 800, gap: 40 }

  it('над пальцем, по центру', () => {
    expect(loupePlacement({ ...view, x: 200, y: 300 })).toEqual({ left: 120, top: 180 })
  })

  it('у края экрана прижимается внутрь', () => {
    expect(loupePlacement({ ...view, x: 10, y: 300 }).left).toBe(8)
    expect(loupePlacement({ ...view, x: 395, y: 300 }).left).toBe(400 - 8 - 160)
  })

  it('сверху не хватает места — сбоку, справа от пальца', () => {
    expect(loupePlacement({ ...view, x: 100, y: 60 })).toEqual({ left: 140, top: 20 })
  })

  it('справа тоже тесно — слева от пальца', () => {
    expect(loupePlacement({ ...view, x: 330, y: 60 })).toEqual({ left: 130, top: 20 })
  })
})

describe('loupeOffset — нужная точка в центре лупы', () => {
  it('точка копии после увеличения попадает в центр окна', () => {
    const o = loupeOffset({ tx: 50, ty: 20, scale: 2, width: 160, height: 80 })
    expect(o).toEqual({ x: 80 - 100, y: 40 - 40 })
    expect(o.x + 50 * 2).toBe(80)
    expect(o.y + 20 * 2).toBe(40)
  })

  it('anchorY опускает точку ниже центра — место над строкой для аккорда', () => {
    const o = loupeOffset({ tx: 50, ty: 20, scale: 2, width: 160, height: 100, anchorY: 0.64 })
    expect(o.y + 20 * 2).toBeCloseTo(64)
  })
})

import { DRAG_HYSTERESIS, startDrag, dragPoint, acceptDrag, moveDrag, reflowDrag } from './chordEditGesture'

describe('перенос аккорда: виртуальный палец', () => {
  // Буквы по 10 px: буква k — [100 + 10k, 110 + 10k); позиция — граница перед
  // буквой (левая половина) или после неё (правая), как hitTest. Строки с шагом
  // 52 px, низ строки i — 80 + 52i; строка аккордов относится к строке под ней
  // (nearestBoundary: первая строка, чей низ не выше точки). Аккорд стоит на
  // границе 5 (x = 150) строки 0, его надпись шириной 24 px взяли за середину
  const pitch = 52
  const anchor = { x: 150, y: 80 - pitch / 2 } // середина полосы строки: от низа предыдущей до низа своей
  const grab = { x: 162, y: 40 }
  const boundary = (x) => {
    const k = Math.floor((x - 100) / 10)
    return x > 105 + 10 * k ? k + 1 : k
  }
  const line = (y) => Math.max(0, Math.ceil((y - 80) / pitch))

  it('захват ставит палец ровно на позицию аккорда, а не на середину надписи', () => {
    expect(dragPoint(startDrag(grab, anchor), grab)).toEqual(anchor)
  })

  it('на букву влево и на букву вправо — одинаковое движение (раньше влево требовалось вдвое больше)', () => {
    const d = startDrag(grab, anchor)
    const stepsTo = (dir) => {
      for (let px = 1; px < 30; px++) {
        if (boundary(dragPoint(d, { x: grab.x + dir * px, y: grab.y }).x) !== 5) return px
      }
      return Infinity
    }
    expect(Math.abs(stepsTo(-1) - stepsTo(1))).toBeLessThanOrEqual(1)
  })

  it('без опоры (позиция неизвестна) — указатель как есть', () => {
    expect(dragPoint(startDrag(grab, null), grab)).toEqual(grab)
  })

  it('исходная позиция принята в точке нажатия: уйти с неё можно в любую сторону сразу', () => {
    const d = startDrag(grab, anchor, 'origin')
    expect(acceptDrag(d, 'origin', { x: grab.x + 20, y: grab.y })).toBe(false)
    expect(acceptDrag(d, 'left', { x: grab.x - 1, y: grab.y })).toBe(true)
    expect(acceptDrag(d, 'right', { x: grab.x + 1, y: grab.y })).toBe(true)
  })

  it('без исходной позиции первая принимается сразу, та же — не меняется', () => {
    let d = startDrag(grab, anchor)
    expect(acceptDrag(d, 'a', grab)).toBe(true)
    d = moveDrag(d, 'a', grab, anchor)
    expect(acceptDrag(d, 'a', { x: grab.x + 50, y: grab.y })).toBe(false)
    expect(d.prevKey).toBeNull()
  })

  it('вернуться на только что оставленную позицию — только за порогом, в любую сторону', () => {
    const d = moveDrag(startDrag(grab, anchor, 'a'), 'b', grab, anchor)
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      expect(acceptDrag(d, 'a', { x: grab.x + dx * (DRAG_HYSTERESIS - 1), y: grab.y + dy * (DRAG_HYSTERESIS - 1) })).toBe(false)
      expect(acceptDrag(d, 'a', { x: grab.x + dx * DRAG_HYSTERESIS, y: grab.y + dy * DRAG_HYSTERESIS })).toBe(true)
    }
  })

  it('дальше вперёд — сразу: остановился рядом с прошлой сменой — аккорд не отстаёт на букву', () => {
    const d = moveDrag(startDrag(grab, anchor, 'a'), 'b', grab, anchor)
    expect(acceptDrag(d, 'c', { x: grab.x + 2, y: grab.y })).toBe(true)
  })

  it('сдвиг текста при перерисовке копится: палец показывает на ту же букву', () => {
    // Каретки «до» и «после» — в той же точке строки, что и опора захвата
    let d = moveDrag(startDrag(grab, anchor), 'a', grab, anchor)
    d = reflowDrag(d, { x: anchor.x + 34, y: anchor.y }) // левее раскрылась распорка 34 px — текст уехал вправо
    expect(d.shift.x).toBe(anchor.x - grab.x + 34)
    expect(d.before).toBeNull()
    d = moveDrag(d, 'b', grab, { x: anchor.x + 34, y: anchor.y })
    d = reflowDrag(d, { x: anchor.x + 34, y: anchor.y + 52 }) // интервал строк строфы вырос
    expect(dragPoint(d, grab)).toEqual({ x: anchor.x + 34, y: anchor.y + 52 })
  })

  it('перерисовка без принятой позиции сдвиг не меняет', () => {
    const d = startDrag(grab, anchor)
    expect(reflowDrag(d, { x: 999, y: 999 }).shift).toEqual(d.shift)
  })

  it('вниз и вверх на строку — одинаковое движение (палец посередине полосы строки)', () => {
    const anchor1 = { x: 150, y: 80 + pitch - pitch / 2 } // аккорд на строке 1
    const d = startDrag(grab, anchor1)
    const stepsTo = (dir) => {
      for (let px = 1; px < 80; px++) if (line(dragPoint(d, { x: grab.x, y: grab.y + dir * px }).y) !== 1) return px
      return Infinity
    }
    expect(Math.abs(stepsTo(-1) - stepsTo(1))).toBeLessThanOrEqual(1)
  })
})

describe('popupPlacement — окно аккорда не закрывает свою строку', () => {
  const view = { viewTop: 50, viewBottom: 800 }
  const H = 300

  it('места под строкой хватает — под строкой, без прокрутки', () => {
    expect(popupPlacement({ zoneTop: 100, zoneBottom: 140, height: H, ...view, scrollDown: 1000 }))
      .toEqual({ y: 148, scroll: 0, side: 'below' })
  })

  it('строка в середине экрана — текст едет вверх ровно настолько, чтобы окно встало под строкой', () => {
    const r = popupPlacement({ zoneTop: 550, zoneBottom: 590, height: H, ...view, scrollDown: 1000 })
    expect(r.side).toBe('below')
    expect(r.y + H).toBe(800 - 8)
    // После прокрутки строка выше окна и не ушла под шапку
    expect(590 - r.scroll).toBeLessThanOrEqual(r.y)
    expect(550 - r.scroll).toBeGreaterThanOrEqual(50)
  })

  it('прокручивать некуда (конец песни) — над строкой', () => {
    const r = popupPlacement({ zoneTop: 600, zoneBottom: 640, height: H, ...view, scrollDown: 0 })
    expect(r).toEqual({ y: 600 - 8 - H, scroll: 0, side: 'above' })
  })

  it('прокрутки не хватает, но над строкой место есть — над строкой', () => {
    const r = popupPlacement({ zoneTop: 600, zoneBottom: 640, height: H, ...view, scrollDown: 20 })
    expect(r.side).toBe('above')
    expect(r.y + H).toBeLessThanOrEqual(600)
  })

  it('строка ушла под шапку — сначала возвращается в видимую область', () => {
    const r = popupPlacement({ zoneTop: 20, zoneBottom: 60, height: H, ...view, scrollUp: 500, scrollDown: 1000 })
    expect(20 - r.scroll).toBeGreaterThanOrEqual(50)
    expect(r.side).toBe('below')
    expect(r.y).toBeGreaterThanOrEqual(60 - r.scroll)
  })

  it('экран низкий: ни под, ни над — строка к верху, окно под ней', () => {
    const r = popupPlacement({ zoneTop: 200, zoneBottom: 240, height: 500, viewTop: 50, viewBottom: 500, scrollDown: 1000 })
    expect(r.side).toBe('below')
    expect(200 - r.scroll).toBe(58)
    expect(r.y).toBe(240 - r.scroll + 8)
  })

  it('без прокрутки (окно ведут за строкой) — scroll всегда 0', () => {
    for (const zoneTop of [20, 100, 400, 700]) {
      const r = popupPlacement({ zoneTop, zoneBottom: zoneTop + 40, height: H, ...view })
      expect(r.scroll).toBe(0)
    }
  })

  it('доли пикселя после прокрутки не перебрасывают окно наверх', () => {
    const first = popupPlacement({ zoneTop: 550, zoneBottom: 590, height: H, ...view, scrollDown: 1000 })
    expect(first.scroll).toBeGreaterThan(0)
    const again = popupPlacement({ zoneTop: 550 - first.scroll + 0.6, zoneBottom: 590 - first.scroll + 0.6, height: H, ...view })
    expect(again.side).toBe('below')
  })
})

describe('shiftDrag — лист сдвинулся во время жеста', () => {
  it('точка текста под пальцем едет вместе с листом', () => {
    const d = startDrag({ x: 100, y: 100 }, { x: 105, y: 107 }, 'k')
    const moved = shiftDrag(d, 0, 14)
    expect(dragPoint(moved, { x: 100, y: 100 })).toEqual({ x: 105, y: 121 })
  })
  it('сдвиг после смены позиции переносит и замер «до перерисовки»', () => {
    const d = moveDrag(startDrag({ x: 0, y: 0 }, { x: 0, y: 0 }, 'a'), 'b', { x: 0, y: 0 }, { x: 10, y: 20 })
    expect(shiftDrag(d, 3, 4).before).toEqual({ x: 13, y: 24 })
  })
  it('без сдвига — тот же объект', () => {
    const d = startDrag({ x: 0, y: 0 }, null)
    expect(shiftDrag(d, 0, 0)).toBe(d)
  })
})
