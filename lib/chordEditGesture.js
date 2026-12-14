/**
 * Жесты редактора аккордов: касание пальцем и лупа.
 *
 * Палец закрывает и букву, и каретку, а точность у него — слог. Поэтому на
 * сенсорном экране позиция выбирается удержанием с лупой над пальцем, а свайп
 * остаётся прокруткой страницы. Здесь только решения и геометрия —
 * события и разметка в `tools/chord-editor/src/SongSheet.vue`.
 */

/** Удержание, после которого касание текста становится выбором позиции, мс. */
export const HOLD_MS = 300

/** Сдвиг пальца, после которого касание считается прокруткой, а не удержанием, px. */
export const TOUCH_SLOP = 10

/** Радиус «захвата» аккорда пальцем: надпись мельче пальца, px. */
export const TOUCH_GRAB_RADIUS = 14

/**
 * Что значит касание текста по ходу времени и сдвигу.
 *   'pending' — ещё рано решать;
 *   'scroll'  — палец поехал раньше удержания: это прокрутка, не мешаем браузеру;
 *   'hold'    — удержал на месте: выбираем позицию.
 */
export function touchIntent({ elapsed, moved }) {
  if (moved > TOUCH_SLOP) return 'scroll'
  if (elapsed >= HOLD_MS) return 'hold'
  return 'pending'
}

/**
 * Аккорд, который палец «схватил», хоть и попал мимо надписи: ближайший,
 * чей прямоугольник не дальше `radius`. Внутри прямоугольника — расстояние 0.
 *
 * @param {Array<{ id: number, left: number, right: number, top: number, bottom: number }>} boxes
 * @returns {number | null} id аккорда
 */
export function nearestChordWithin(boxes, x, y, radius = TOUCH_GRAB_RADIUS) {
  let best = null
  let bestDist = Infinity
  for (const b of boxes) {
    const dx = x < b.left ? b.left - x : x > b.right ? x - b.right : 0
    const dy = y < b.top ? b.top - y : y > b.bottom ? y - b.bottom : 0
    const dist = Math.hypot(dx, dy)
    if (dist <= radius && dist < bestDist) {
      best = b.id
      bestDist = dist
    }
  }
  return best
}

/**
 * Где поставить окно лупы: над пальцем, по центру; не хватает места сверху —
 * сбоку от пальца (снизу его закрыла бы рука); всегда внутри окна браузера.
 *
 * @returns {{ left: number, top: number }} левый верхний угол в координатах окна
 */
export function loupePlacement({ x, y, width, height, viewWidth, viewHeight, gap = 40, margin = 8 }) {
  const clamp = (v, min, max) => Math.min(Math.max(v, min), Math.max(min, max))
  let top = y - gap - height
  let left = x - width / 2
  if (top < margin) {
    top = y - height / 2
    left = x + gap + width <= viewWidth - margin ? x + gap : x - gap - width
  }
  return {
    left: clamp(left, margin, viewWidth - margin - width),
    top: clamp(top, margin, viewHeight - margin - height),
  }
}

/**
 * Доля высоты окна лупы, на которой стоит строка текста: ниже середины —
 * над строкой остаётся место для аккорда, пустоты под текстом меньше.
 */
export const LOUPE_ANCHOR_Y = 0.64

/**
 * Сдвиг увеличенной копии внутри окна лупы: точка `(tx, ty)` (координаты
 * относительно левого верхнего угла копии без увеличения) оказывается по
 * центру окна по горизонтали и на `anchorY` его высоты по вертикали. Копия
 * масштабируется от своего угла (`transform-origin: 0 0`).
 *
 * @returns {{ x: number, y: number }} translate копии внутри окна, px
 */
export function loupeOffset({ tx, ty, scale, width, height, anchorY = 0.5 }) {
  return { x: width / 2 - tx * scale, y: height * anchorY - ty * scale }
}
