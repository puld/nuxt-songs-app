import { describe, it, expect } from 'vitest'
import {
  HOLD_MS,
  TOUCH_SLOP,
  touchIntent,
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
