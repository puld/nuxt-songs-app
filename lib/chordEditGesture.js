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

/** Сдвиг указателя от точки прошлой смены позиции, после которого её можно сменить снова, px. */
export const DRAG_HYSTERESIS = 8

/**
 * Отслеживание переноса аккорда: где «виртуальный палец» относительно текста.
 *
 * Состояние неизменяемое — каждая функция возвращает новое:
 *   shift     — сколько прибавить к указателю, чтобы попасть в ту же точку текста;
 *   key       — текущая позиция (строка-ключ), null до первой;
 *   prevKey   — позиция, с которой только что ушли;
 *   changedAt — указатель в момент последней смены позиции;
 *   before    — каретка новой позиции до перерисовки (ждёт reflowDrag).
 *
 * Три поправки к указателю:
 * 1. Захват. Аккорд берут за середину надписи, а его позиция — левый край
 *    надписи на линии текста. Без поправки первая же позиция уезжала на
 *    полнадписи вправо: на букву вправо хватало 6 px, а на букву влево
 *    требовалось 15. `startDrag` ставит виртуальный палец ровно на позицию,
 *    а саму эту позицию считает уже принятой в точке нажатия: иначе первый
 *    шаг был бы «бесплатным» в одну сторону и стоил порога в другую.
 * 2. Перерисовка. В предпросмотре текст сдвигается (распорка на новом месте,
 *    интервал строк строфы), указатель — нет. `reflowDrag` копит сдвиг.
 * 3. Дрожание. Сразу после смены позиции сдвиг текста мог бы перекинуть её
 *    обратно — вернуться на только что оставленную позицию можно, лишь
 *    отойдя на DRAG_HYSTERESIS от точки смены (`acceptDrag`). Дальше вперёд —
 *    сразу: порог на любую смену оставлял аккорд на букву позади пальца,
 *    стоило остановиться ближе 8 px от прошлой смены.
 */
export function startDrag(pointer, anchor, key = null) {
  const shift = anchor ? { x: anchor.x - pointer.x, y: anchor.y - pointer.y } : { x: 0, y: 0 }
  return { shift, key, prevKey: null, changedAt: key === null ? null : { ...pointer }, before: null }
}

/** Точка текста, на которую указывает указатель, — с поправками захвата и перерисовки. */
export function dragPoint(drag, pointer) {
  return { x: pointer.x + drag.shift.x, y: pointer.y + drag.shift.y }
}

/**
 * Принять ли позицию `key` под указателем: первая — всегда, та же — нет,
 * только что оставленная — за порогом от точки смены, любая другая — сразу.
 */
export function acceptDrag(drag, key, pointer, hysteresis = DRAG_HYSTERESIS) {
  if (drag.key === null) return true
  if (key === drag.key) return false
  if (key !== drag.prevKey) return true
  return Math.hypot(pointer.x - drag.changedAt.x, pointer.y - drag.changedAt.y) >= hysteresis
}

/** Новая позиция принята; `caret` — где её каретка сейчас, до перерисовки. */
export function moveDrag(drag, key, pointer, caret) {
  return { ...drag, key, prevKey: drag.key, changedAt: { ...pointer }, before: caret ? { ...caret } : null }
}

/**
 * Лист целиком сдвинулся на экране во время жеста (над ним выросла шапка —
 * появилась строка «черновик сохранён»; прокрутка): точка текста под пальцем
 * едет вместе с листом, иначе поправка захвата промахивается мимо строки.
 */
export function shiftDrag(drag, dx, dy) {
  if (!dx && !dy) return drag
  return { ...drag, shift: { x: drag.shift.x + dx, y: drag.shift.y + dy }, before: drag.before && { x: drag.before.x + dx, y: drag.before.y + dy } }
}

/** Лист перерисован: каретка позиции теперь в `caret` — сдвиг текста копится. */
export function reflowDrag(drag, caret) {
  if (!drag.before || !caret) return { ...drag, before: null }
  return {
    ...drag,
    shift: { x: drag.shift.x + caret.x - drag.before.x, y: drag.shift.y + caret.y - drag.before.y },
    before: null,
  }
}

/**
 * Где поставить окно аккорда, чтобы оно не закрывало строку, к которой
 * относится: зона `[zoneTop, zoneBottom]` — строка вместе со строкой аккордов
 * над ней. Координаты — в окне браузера; видимая область `[viewTop,
 * viewBottom]` уже без липкой шапки.
 *
 * По порядку: под строкой; под строкой, прокрутив текст вверх (если есть куда
 * и строка не уйдёт под шапку); над строкой; иначе строка к верху области,
 * окно под ней — сколько позволит прокрутка. Строку, ушедшую под шапку,
 * сначала возвращаем в видимую область.
 *
 * `scrollDown`/`scrollUp` — сколько можно прокрутить вниз/вверх. Без них
 * (нули) окно только следует за строкой — так его ведут при прокрутке.
 *
 * @returns {{ y: number, scroll: number, side: 'below' | 'above' }} `y` — верх
 *   окна после прокрутки, `scroll` — на сколько прокрутить (плюс — текст едет вверх)
 */
export function popupPlacement({ zoneTop, zoneBottom, height, viewTop, viewBottom, scrollDown = 0, scrollUp = 0, gap = 8, slack = 2 }) {
  // Строка под шапкой — сперва вернуть её в видимую область
  let scroll = 0
  if (zoneTop < viewTop + gap) scroll = Math.max(-scrollUp, zoneTop - viewTop - gap) || 0
  const top = zoneTop - scroll
  const below = zoneBottom - scroll + gap
  const room = scrollDown - Math.max(0, scroll)
  const limit = viewBottom - gap + slack

  if (below + height <= limit) return { y: below, scroll, side: 'below' }
  const need = below + height - (viewBottom - gap)
  if (need <= room && top - need >= viewTop + gap - slack) return { y: below - need, scroll: scroll + need, side: 'below' }
  const above = top - gap - height
  if (above >= viewTop + gap - slack) return { y: above, scroll, side: 'above' }
  // Ни под, ни над не помещается — строку к верху области, окно под ней
  const lift = Math.min(Math.max(top - viewTop - gap, -scrollUp - Math.min(0, scroll)), room)
  return { y: below - lift, scroll: scroll + lift || 0, side: 'below' }
}
