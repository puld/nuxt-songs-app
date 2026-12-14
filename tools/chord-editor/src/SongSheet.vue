<template>
  <div
    ref="host"
    class="sheet-host"
    :class="{ readonly, 'drag-active': drag?.active }"
    @pointermove="onHover"
    @pointerleave="onLeave"
    @pointerdown="onPointerDown"
  >
    <div class="song-container font-size-medium">
      <div v-if="variants.length > 1" class="variant-tabs">
        <button
          v-for="(v, i) in variants"
          :key="i"
          :class="['variant-tab', { active: variantIndex === i }]"
          @click="variantIndex = i"
        >
          {{ v.label || String.fromCharCode(1072 + i) }}
        </button>
      </div>

      <div class="song-content-wrapper">
        <div ref="sheet" class="song-sheet">
          <div
            v-for="(pv, pi) in partViews"
            :key="pi"
            class="song-part"
            :class="[pv.part.type, { 'with-chords': pv.view.hasChords }]"
            :data-part="pi"
          >
            <span v-if="pv.part.type === 'verse'" class="part-label">{{ pv.part.n }}.</span>
            <span v-else class="part-label chorus-label">Припев:</span>
            <div class="content">
              <template v-for="(t, ti) in pv.view.tokens" :key="ti">
                <span v-if="t.kind === 'char'" :class="t.cls" :data-src="t.src">{{ t.ch }}</span>
                <br v-else-if="t.kind === 'br'" />
                <template v-else>
                  <template v-for="c in t.chords" :key="c.id">
                    <span
                      v-if="c.inline"
                      class="chord"
                      :class="chordClass(c)"
                      :data-chord="c.id"
                    >{{ chordLabel(c) }}</span>
                    <i
                      v-else
                      class="chord-label"
                      :class="chordClass(c)"
                      :data-chord="c.id"
                      :data-pause="t.pause ? t.at : null"
                      aria-hidden="true"
                    >{{ chordLabel(c) }}</i>
                  </template>
                  <span v-if="t.pause" class="pause-gap" :data-gap="t.at"></span>
                </template>
              </template>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div v-if="caret" class="caret" :class="caret.kind" :style="caretStyle">
      <span v-if="dragGhost && !drag?.touch" class="caret-ghost with-arrows" :style="{ fontSize: drag.font }">{{ dragGhost }}</span>
    </div>

    <!-- Лупа над пальцем: увеличенная копия строфы, каретка в центре -->
    <div class="loupe" :class="{ hidden: !loupe }" :style="loupeStyle" aria-hidden="true">
      <!-- Каретка на той же высоте, куда loupeOffset ставит строку (LOUPE_ANCHOR_Y) -->
      <div ref="loupeInner" class="loupe-inner"></div>
      <div class="loupe-caret" :style="loupeCaretStyle">
        <span v-if="dragGhost && loupe" class="caret-ghost with-arrows" :style="{ fontSize: `calc(${drag.font} * ${LOUPE_SCALE})` }">{{ dragGhost }}</span>
      </div>
    </div>

    <ChordPopup
      v-if="popup"
      :key="popup.key"
      :mode="popup.mode"
      :initial="popup.chord"
      :suggestions="suggestions"
      :diatonic-chords="diatonic"
      :x="popup.x"
      :y="popup.y"
      @apply="onApply"
      @remove="onRemove"
      @add-after="onAddAfter"
      @close="closePopup"
    />
  </div>
</template>

<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { parseChordText, serialize, insertChord, updateChord, removeChord, moveChord } from '../../../lib/chordEditModel.js'
import { songFileParts } from '../../../lib/songFileParts.js'
import { partView, nearestBoundary } from '../../../lib/chordEditView.js'
import { touchIntent, nearestChordWithin, loupePlacement, loupeOffset, LOUPE_ANCHOR_Y } from '../../../lib/chordEditGesture.js'
import { planChordShifts, CHORD_GAP } from '../../../lib/chordLayout.js'
import { songChordsByFrequency, diatonicChords } from '../../../lib/chordSuggest.js'
import ChordPopup from './ChordPopup.vue'

const props = defineProps({
  /** Текст файла песни с разметкой аккордов. */
  text: { type: String, required: true },
  /** Только просмотр: в синхронизации чужая или не взятая песня. */
  readonly: { type: Boolean, default: false },
})
const emit = defineEmits(['change'])

/** Подъём надписи — то же значение, что `CHORD_RISE` в SongDisplay.vue. */
const CHORD_RISE = '-0.2rem'
/** Сдвиг мышью, после которого нажатие на аккорд — перетаскивание, а не клик. */
const DRAG_THRESHOLD = 4

/** Лупа: размер окна и увеличение. */
const LOUPE_W = 220
const LOUPE_H = 112
const LOUPE_SCALE = 2

const host = ref(null)
const sheet = ref(null)
const loupeInner = ref(null)
/** Выбор позиции нового аккорда жестом: { pointerType }. */
const placing = ref(null)
/** Окно лупы: { left, top, caretHeight } — или null. */
const loupe = ref(null)
const variantIndex = ref(0)
const caret = ref(null)
const popup = ref(null)
const drag = ref(null)

const model = computed(() => parseChordText(props.text))
const parsed = computed(() => songFileParts(model.value.plain))
const variants = computed(() => parsed.value?.variants ?? [])
const partViews = computed(() => {
  const variant = variants.value[variantIndex.value] || variants.value[0]
  if (!variant) return []
  return variant.parts.map((part) => ({ part, view: partView(model.value.plain, model.value.chords, part) }))
})

const suggestions = computed(() => songChordsByFrequency(props.text).slice(0, 12))
const diatonic = computed(() => diatonicChords(model.value.chords[0]?.text))

const chordLabel = (c) => (c.passes ? `${c.passes}:${c.text}` : c.text)
const chordClass = (c) => ({
  // Схвачен — сразу при нажатии, ещё до сдвига: видно, что аккорд «в руке»
  grabbed: drag.value?.id === c.id,
  dragging: drag.value?.active && drag.value.id === c.id,
  selected: popup.value?.chord?.id === c.id,
})

/** Надпись у каретки во время перетаскивания — куда встанет аккорд. */
const dragGhost = computed(() => {
  if (!drag.value?.active) return ''
  const c = model.value.chords.find((x) => x.id === drag.value.id)
  return c ? chordLabel(c) : ''
})

watch(() => props.text, () => {
  if (variantIndex.value >= variants.value.length) variantIndex.value = 0
})

// ---------------------------------------------------------------------------
// Раскладка надписей — как в SongDisplay, плюс раздвинутые паузы
// ---------------------------------------------------------------------------

/**
 * Пауза в редакторе раздвигает текст на ширину своих аккордов: иначе её
 * кластер уезжал бы на следующее слово и не отличался от аккордов слога.
 * В песеннике так не делается (вопрос отложен, см. бэклог docs/roadmap.md) —
 * здесь важнее однозначность, а экран ноутбука широкий.
 */
function layoutChords() {
  const root = sheet.value
  if (!root) return
  for (const block of root.querySelectorAll('.content')) {
    const labels = [...block.querySelectorAll('.chord-label')]
    for (const el of labels) el.style.transform = ''
    for (const gap of block.querySelectorAll('.pause-gap')) gap.style.width = '0px'
    if (!labels.length) continue

    // Ширина паузы — сумма надписей её кластера с зазорами
    const offset = new Map()
    for (const gap of block.querySelectorAll('.pause-gap')) {
      const own = labels.filter((el) => el.dataset.pause === gap.dataset.gap)
      let x = 0
      for (const el of own) {
        offset.set(el, x)
        x += el.getBoundingClientRect().width + CHORD_GAP
      }
      gap.style.width = `${Math.max(0, x)}px`
    }

    const box = block.getBoundingClientRect()
    const boxes = labels.map((el) => {
      const r = el.getBoundingClientRect()
      return { top: r.top, left: r.left + (offset.get(el) || 0), width: r.width }
    })
    const shifts = planChordShifts(boxes, { minLeft: box.left, maxRight: box.right })
    labels.forEach((el, i) => {
      el.style.transform = `translate(${(offset.get(el) || 0) + shifts[i]}px, ${CHORD_RISE})`
    })
  }
}
const scheduleLayout = () => nextTick(layoutChords)

let resizeObserver = null
onMounted(() => {
  scheduleLayout()
  document.fonts?.ready?.then(layoutChords)
  resizeObserver = new ResizeObserver(layoutChords)
  resizeObserver.observe(sheet.value)
})
onUnmounted(() => {
  resizeObserver?.disconnect()
})
watch([partViews, drag], scheduleLayout)

// ---------------------------------------------------------------------------
// Позиция под курсором
// ---------------------------------------------------------------------------

/**
 * Граница между буквами под курсором: левая половина буквы — перед ней,
 * правая — после. Позиция приводится к допустимой (`snap`): внутрь маркера
 * повтора аккорд не встаёт.
 *
 * Курсор не на букве, но внутри текста строфы — над строкой (там стоят
 * аккорды), в просвете, на чужой надписи — берётся ближайшая граница по
 * геометрии (`nearestBoundary`): иначе аккорд тащился бы только по буквам.
 */
function hitTest(clientX, clientY) {
  const el = document.elementFromPoint(clientX, clientY)
  if (!el || !sheet.value?.contains(el)) return null
  const partEl = el.closest('[data-part]')
  if (!partEl) return null

  let src
  let after
  const charEl = el.closest('[data-src]')
  if (charEl) {
    const rect = charEl.getBoundingClientRect()
    src = Number(charEl.dataset.src)
    after = clientX > rect.left + rect.width / 2
  } else {
    if (!el.closest('.content')) return null
    const boxes = []
    for (const ch of partEl.querySelectorAll('[data-src]')) {
      const r = ch.getBoundingClientRect()
      if (r.width > 0) boxes.push({ src: Number(ch.dataset.src), left: r.left, right: r.right, top: r.top, bottom: r.bottom })
    }
    const near = nearestBoundary(boxes, clientX, clientY)
    if (!near) return null
    src = near.src
    after = near.after
  }

  const { view } = partViews.value[Number(partEl.dataset.part)]
  const at = view.snap(src + (after ? 1 : 0))
  const kind = view.kind(at)
  if (kind === 'invalid') return null
  const point = caretPoint(partEl, at)
  return point && { at, kind, part: Number(partEl.dataset.part), ...point }
}

/** Где на экране граница перед позицией `at`: левый край её буквы или правый край предыдущей. */
function caretPoint(partEl, at) {
  const own = partEl.querySelector(`[data-src="${at}"]`)
  const prev = partEl.querySelector(`[data-src="${at - 1}"]`)
  const ref = own && own.getBoundingClientRect().width > 0 ? own : prev || own
  if (!ref) return null
  const r = ref.getBoundingClientRect()
  const h = host.value.getBoundingClientRect()
  const x = ref === own ? r.left : r.right
  return {
    x: x - h.left + host.value.scrollLeft,
    y: r.top - h.top + host.value.scrollTop,
    height: r.height,
    clientX: x,
    clientBottom: r.bottom,
  }
}

const caretStyle = computed(() => caret.value && {
  left: `${caret.value.x - 1}px`,
  top: `${caret.value.y}px`,
  height: `${caret.value.height}px`,
})

function onHover(e) {
  if (props.readonly || e.pointerType === 'touch') return
  if (popup.value || drag.value || placing.value || touch) return
  if (e.target.closest?.('[data-chord]')) {
    caret.value = null
    return
  }
  caret.value = hitTest(e.clientX, e.clientY)
}

function onLeave() {
  if (!drag.value && !placing.value) caret.value = null
}

// ---------------------------------------------------------------------------
// Клик и перетаскивание
// ---------------------------------------------------------------------------

/**
 * Касание пальцем, пока не ясно, что это: { x0, y0, t0, x, y, timer }.
 * Не реактивно — шаблону не нужно.
 */
let touch = null

function listen(on) {
  const fn = on ? window.addEventListener : window.removeEventListener
  fn('pointermove', onGestureMove)
  fn('pointerup', onGestureEnd)
  fn('pointercancel', onGestureCancel)
}

/** Надписи аккордов на экране — для «захвата» пальцем мимо надписи. */
function chordBoxes() {
  return [...sheet.value.querySelectorAll('[data-chord]')].map((el) => {
    const r = el.getBoundingClientRect()
    return { id: Number(el.dataset.chord), left: r.left, right: r.right, top: r.top, bottom: r.bottom }
  })
}

function onPointerDown(e) {
  if (e.button !== 0 || props.readonly) return
  if (popup.value) {
    closePopup()
    return
  }
  const isTouch = e.pointerType === 'touch'
  let chordId = Number(e.target.closest?.('[data-chord]')?.dataset.chord ?? NaN)
  if (Number.isNaN(chordId) && isTouch) chordId = nearestChordWithin(chordBoxes(), e.clientX, e.clientY) ?? NaN

  // Без preventDefault браузер после нашего обработчика выполнит своё действие
  // нажатия — переведёт фокус на страницу, и поле ввода во всплывашке его
  // потеряет: «кликнул и печатаешь» не работал бы. Прокрутку пальцем это не
  // отменяет — её решает touchmove (onTouchMove)
  if (!Number.isNaN(chordId)) {
    e.preventDefault()
    // Размер шрифта надписи — для копии, которая едет за курсором: она вне
    // строфы, и em там считался бы от шрифта страницы, а не текста
    const labelEl = sheet.value.querySelector(`[data-chord="${chordId}"]`)
    const font = labelEl ? getComputedStyle(labelEl).fontSize : '15px'
    drag.value = { id: chordId, x0: e.clientX, y0: e.clientY, active: false, touch: isTouch, font }
    listen(true)
    return
  }
  const hit = hitTest(e.clientX, e.clientY)
  if (!hit) return
  e.preventDefault()
  if (isTouch) {
    // Палец: ждём — удержание или свайп. Свайп отдаём браузеру (прокрутка)
    touch = { x0: e.clientX, y0: e.clientY, t0: performance.now(), x: e.clientX, y: e.clientY }
    touch.timer = setTimeout(beginHold, HOLD_DELAY)
  } else {
    // Мышь: каретка сразу, позиция уточняется до отпускания кнопки
    placing.value = { pointerType: e.pointerType }
    caret.value = hit
  }
  listen(true)
}

/** Чуть дольше порога: таймер срабатывает, когда touchIntent уже скажет «hold». */
const HOLD_DELAY = 310

function beginHold() {
  if (!touch) return
  const intent = touchIntent({ elapsed: performance.now() - touch.t0, moved: Math.hypot(touch.x - touch.x0, touch.y - touch.y0) })
  if (intent !== 'hold') return
  const hit = hitTest(touch.x, touch.y)
  touch = null
  if (!hit) return endGesture()
  placing.value = { pointerType: 'touch' }
  caret.value = hit
  navigator.vibrate?.(10)
  updateLoupe(hit.clientX, hit.clientBottom)
}

function onGestureMove(e) {
  if (touch) {
    touch.x = e.clientX
    touch.y = e.clientY
    const intent = touchIntent({ elapsed: performance.now() - touch.t0, moved: Math.hypot(touch.x - touch.x0, touch.y - touch.y0) })
    // Палец поехал раньше удержания — это прокрутка: уходим с дороги
    if (intent === 'scroll') endGesture()
    return
  }
  const d = drag.value
  if (d) {
    if (!d.active && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < DRAG_THRESHOLD) return
    d.active = true
    caret.value = hitTest(e.clientX, e.clientY)
    if (d.touch) updateLoupe(e.clientX, e.clientY)
    return
  }
  if (placing.value) {
    // Последняя годная позиция держится: съехал за край текста — не теряем её
    caret.value = hitTest(e.clientX, e.clientY) || caret.value
    if (placing.value.pointerType === 'touch') updateLoupe(e.clientX, e.clientY)
  }
}

function onGestureEnd() {
  // Короткое касание без удержания — вставка сразу, как клик мышью
  if (touch) {
    const hit = hitTest(touch.x0, touch.y0)
    endGesture()
    if (hit) openPopup({ mode: 'insert', at: hit.at, point: hit })
    return
  }
  const d = drag.value
  const place = placing.value
  const target = caret.value
  endGesture()
  if (place) {
    if (target) openPopup({ mode: 'insert', at: target.at, point: target })
    return
  }
  if (!d) return
  if (d.active) {
    if (target) change(moveChord(model.value, d.id, target.at))
    return
  }
  // Короткое нажатие без сдвига — правка аккорда
  const chord = model.value.chords.find((c) => c.id === d.id)
  const el = sheet.value.querySelector(`[data-chord="${d.id}"]`)
  if (chord && el) {
    const r = el.getBoundingClientRect()
    openPopup({ mode: 'edit', chord, point: { clientX: r.left, clientBottom: r.bottom } })
  }
}

/** Браузер забрал жест себе (прокрутка, системный жест) — ничего не меняем. */
function onGestureCancel() {
  endGesture()
}

function endGesture() {
  listen(false)
  if (touch) clearTimeout(touch.timer)
  touch = null
  drag.value = null
  placing.value = null
  caret.value = null
  hideLoupe()
}

/**
 * Пока палец ставит позицию или тащит аккорд, страница не должна ехать.
 * touch-action на лету не поменять (браузер читает его в начале касания),
 * поэтому прокрутка гасится отменой touchmove — до удержания она разрешена.
 */
function onTouchMove(e) {
  if (placing.value || drag.value) e.preventDefault()
}
/** Долгое нажатие на Android открывает контекстное меню — во время жеста оно лишнее. */
function onContextMenu(e) {
  if (placing.value || drag.value || touch) e.preventDefault()
}

function onKey(e) {
  if (e.key === 'Escape' && (drag.value || placing.value || touch)) endGesture()
}

// ---------------------------------------------------------------------------
// Лупа
// ---------------------------------------------------------------------------

let loupePart = -1
/** Где лежит копия строфы внутри окна лупы до увеличения: у обёртки свои отступы. */
let loupeBase = { x: 0, y: 0 }

/**
 * Окно над пальцем с увеличенной копией строфы. Копия — клон разметки части:
 * те же классы и scoped-атрибуты, поэтому стили листа к ней применяются, а
 * надписи аккордов несут свои сдвиги. Клон строится при смене части, на
 * движении меняется только сдвиг.
 */
function updateLoupe(fingerX, fingerY) {
  const c = caret.value
  const inner = loupeInner.value
  if (!c || !inner) return hideLoupe()
  const partEl = sheet.value.querySelector(`[data-part="${c.part}"]`)
  if (!partEl) return hideLoupe()
  const rect = partEl.getBoundingClientRect()
  if (loupePart !== c.part) {
    loupePart = c.part
    inner.replaceChildren()
    // Цепочка предков листа — поверхностными копиями: правила листа (интервал
    // строк, колонка номера) зависят от них, и без цепочки копия свёрстана иначе
    let sheetCopy = null
    let parent = null
    for (let el = sheet.value; el && el !== host.value; el = el.parentElement) {
      const shallow = el.cloneNode(false)
      shallow.style.width = `${el.getBoundingClientRect().width}px`
      shallow.style.margin = '0'
      if (parent) shallow.appendChild(parent)
      else sheetCopy = shallow
      parent = shallow
    }
    // parent — самый внешний предок, sheetCopy — сам лист (song-sheet)
    const clone = partEl.cloneNode(true)
    clone.style.margin = '0'
    // Клон строится в том же обработчике, где аккорд «поехал», — раньше, чем
    // Vue перерисует классы: схваченный в копии сразу помечаем поехавшим
    // (бледный, без стрелок — стрелки у копии над кареткой лупы)
    for (const el of clone.querySelectorAll('.grabbed')) el.classList.add('dragging')
    sheetCopy.appendChild(clone)
    inner.appendChild(parent)
    // Замер — без увеличения; лупа скрыта visibility, а не display, поэтому
    // раскладка у неё есть и в скрытом виде
    inner.style.transform = 'none'
    const ir = inner.getBoundingClientRect()
    const cr = clone.getBoundingClientRect()
    loupeBase = { x: cr.left - ir.left, y: cr.top - ir.top }
  }
  const top = c.clientBottom - c.height
  const o = loupeOffset({
    tx: loupeBase.x + c.clientX - rect.left,
    ty: loupeBase.y + top + c.height / 2 - rect.top,
    scale: LOUPE_SCALE,
    width: LOUPE_W,
    height: LOUPE_H,
    anchorY: LOUPE_ANCHOR_Y,
  })
  inner.style.transform = `translate(${o.x}px, ${o.y}px) scale(${LOUPE_SCALE})`
  const at = loupePlacement({ x: fingerX, y: fingerY, width: LOUPE_W, height: LOUPE_H, viewWidth: window.innerWidth, viewHeight: window.innerHeight })
  // Каретка ниже полной высоты строки: над ней в окне должна поместиться
  // копия перетаскиваемого аккорда
  loupe.value = { ...at, caretHeight: Math.min(c.height * LOUPE_SCALE, 40) }
}

function hideLoupe() {
  loupe.value = null
  loupePart = -1
  loupeInner.value?.replaceChildren()
}

const loupeStyle = computed(() => ({
  left: `${loupe.value ? loupe.value.left : -10000}px`,
  top: `${loupe.value ? loupe.value.top : 0}px`,
  width: `${LOUPE_W}px`,
  height: `${LOUPE_H}px`,
}))
const loupeCaretStyle = computed(() => loupe.value && {
  height: `${loupe.value.caretHeight}px`,
  top: `${LOUPE_ANCHOR_Y * 100}%`,
})

onMounted(() => {
  window.addEventListener('keydown', onKey)
  host.value.addEventListener('touchmove', onTouchMove, { passive: false })
  host.value.addEventListener('contextmenu', onContextMenu)
})
onUnmounted(() => {
  window.removeEventListener('keydown', onKey)
  listen(false)
  if (touch) clearTimeout(touch.timer)
})

// ---------------------------------------------------------------------------
// Всплывашка
// ---------------------------------------------------------------------------

let popupKey = 0
function openPopup({ mode, at, chord = null, after, point }) {
  const width = Math.min(544, window.innerWidth - 16)
  popup.value = {
    key: ++popupKey,
    mode,
    at,
    after,
    chord,
    x: Math.max(8, Math.min(point.clientX - 24, window.innerWidth - width - 8)),
    y: Math.min(point.clientBottom + 8, window.innerHeight - 380),
  }
}

function closePopup() {
  popup.value = null
  caret.value = null
}

function change(next) {
  emit('change', serialize(next))
}

function onApply({ text, inline }) {
  const p = popup.value
  if (!p) return
  if (p.mode === 'edit') {
    change(updateChord(model.value, p.chord.id, { text, inline }))
  } else {
    change(insertChord(model.value, p.at, { text, inline }, p.after === undefined ? {} : { after: p.after }).model)
  }
  closePopup()
}

function onRemove() {
  const p = popup.value
  if (p?.mode === 'edit') change(removeChord(model.value, p.chord.id))
  closePopup()
}

/** «+ ещё аккорд после»: новая всплывашка ввода в тот же кластер, сразу за этим аккордом. */
function onAddAfter() {
  const p = popup.value
  if (!p?.chord) return
  openPopup({ mode: 'insert', at: p.chord.at, after: p.chord.id, point: { clientX: p.x + 24, clientBottom: p.y - 8 } })
}
</script>

<!-- Стили листа — общие с песенником (components/SongDisplay.vue) -->
<style scoped src="../../../assets/css/song-sheet.css"></style>

<style scoped>
.sheet-host.readonly {
  cursor: default;
}
.sheet-host.readonly .content :deep(.chord-label),
.sheet-host.readonly .content :deep(.chord) {
  cursor: default;
}
.sheet-host {
  /* Долгое нажатие на iOS не должно звать меню «Скопировать/Найти» */
  -webkit-touch-callout: none;
  position: relative;
  padding: 1.5rem 2rem 30vh;
  cursor: text;
  user-select: none;
}
.content :deep(.chord-label),
.content :deep(.chord) {
  cursor: grab;
  pointer-events: auto;
}
.content :deep(.chord-label:hover),
.content :deep(.chord:hover),
.content :deep(.selected) {
  outline: 1px solid var(--chord-color);
  outline-offset: 1px;
  border-radius: 2px;
}
/* Аккорд «в руке» — схваченный, пока не поехал, и его копия у каретки:
   то же начертание, что у всех надписей, но «приподнят» — карточка цвета
   фона, мягкая тень, чуть крупнее. В тёмной теме тень не видна, поэтому там
   наоборот подсветка снизу — как у парящей мебели. Увеличение и подъём —
   свойства scale/translate: transform у надписи занят раскладкой (inline).
   Поля карточки компенсируются отрицательными margin, чтобы буквы не
   сдвинулись. Селектор с классом надписи — иначе его перебивал бы :hover */
.content :deep(.chord-label.grabbed),
.content :deep(.chord.grabbed) {
  background: var(--bg);
  padding: 2px 5px;
  margin: -2px 0 0 -5px;
  border-radius: 6px;
  outline: none;
  scale: 1.12;
  translate: 0 -3px;
  box-shadow: 0 6px 14px -2px rgb(0 0 0 / 0.25), 0 2px 4px rgb(0 0 0 / 0.12);
  cursor: grabbing;
}
/* Во время перетаскивания исходное место остаётся видно, а сквозь надпись
   курсор «видит» текст под ней */
/* Тёмная тема: поверхность чуть светлее фона и совсем лёгкое свечение снизу
   вместо тени — сильное выглядело коряво */
/* html.dark, а не :global(.dark): Vue выбрасывает всё после :global и
   оставил бы голое .dark { … } — правило легло бы на саму страницу */
html.dark .content :deep(.chord-label.grabbed),
html.dark .content :deep(.chord.grabbed),
html.dark .caret-ghost {
  background: color-mix(in srgb, var(--bg) 80%, white);
  box-shadow: 0 6px 14px -6px rgb(255 255 255 / 0.18), 0 0 0 1px rgb(255 255 255 / 0.1);
}
/* Селектор с классом надписи и grabbed — сильнее правила «в руке» выше */
.content :deep(.chord-label.grabbed.dragging),
.content :deep(.chord.grabbed.dragging),
.content :deep(.dragging) {
  opacity: 0.4;
  outline: none;
  background: none;
  box-shadow: none;
  padding: 0;
  margin: 0;
  scale: none;
  translate: none;
  pointer-events: none;
}
.sheet-host.drag-active,
.sheet-host.drag-active .content :deep(.chord-label),
.sheet-host.drag-active .content :deep(.chord) {
  cursor: grabbing;
}
/* Стрелки ‹ › по бокам — подсказка «можно перетащить», всегда в одном месте:
   у аккорда под курсором; у схваченного, пока он не поехал; дальше — у копии,
   которая едет за курсором (мышь — у каретки, палец — в лупе: каретку на
   странице закрывает палец). Бледный оригинал и клон в лупе — без стрелок.
   Псевдоэлементы вне потока — раскладку надписей и текст не двигают */
.content :deep(.chord) {
  position: relative;
}
.sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord-label:hover)::before,
.sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord:hover)::before,
.content :deep(.grabbed:not(.dragging))::before,
.caret-ghost.with-arrows::before,
.sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord-label:hover)::after,
.sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord:hover)::after,
.content :deep(.grabbed:not(.dragging))::after,
.caret-ghost.with-arrows::after {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  font-size: 0.95em;
  font-weight: 700;
  line-height: 1;
  color: var(--chord-color);
  pointer-events: none;
}
.sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord-label:hover)::before,
.sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord:hover)::before,
.content :deep(.grabbed:not(.dragging))::before,
.caret-ghost.with-arrows::before {
  content: '‹';
  right: 100%;
  margin-right: 3px;
}
.sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord-label:hover)::after,
.sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord:hover)::after,
.content :deep(.grabbed:not(.dragging))::after,
.caret-ghost.with-arrows::after {
  content: '›';
  left: 100%;
  margin-left: 3px;
}
.caret-ghost {
  position: absolute;
  bottom: 100%;
  left: 0;
  margin: 0 0 4px -5px;
  /* Начертание надписи аккорда (song-sheet.css: .chord-label); размер — от
     схваченной надписи, через style */
  font-style: italic;
  font-weight: 500;
  line-height: 1;
  color: var(--chord-color);
  white-space: nowrap;
  /* «Приподнят» — как схваченный аккорд выше */
  background: var(--bg);
  padding: 2px 5px;
  border-radius: 6px;
  scale: 1.12;
  box-shadow: 0 6px 14px -2px rgb(0 0 0 / 0.25), 0 2px 4px rgb(0 0 0 / 0.12);
}
.content :deep(.pause-gap) {
  display: inline-block;
  height: 1px;
  /* Пауза видна и глазом: тонкая черта по низу раздвинутого места */
  border-bottom: 1px dashed var(--chord-color);
  opacity: 0.6;
}
.caret {
  position: absolute;
  width: 2px;
  pointer-events: none;
  background: var(--primary);
}
.caret.pause {
  background: var(--chord-color);
}
.caret.pause::after {
  content: 'пауза';
  position: absolute;
  top: 100%;
  left: 2px;
  font-size: 0.65rem;
  color: var(--chord-color);
  white-space: nowrap;
}
.loupe {
  position: fixed;
  z-index: 40;
  overflow: hidden;
  pointer-events: none;
  background: var(--bg);
  border: 1px solid var(--border-color);
  border-radius: 14px;
  box-shadow: 0 6px 20px rgb(0 0 0 / 0.25);
}
.loupe.hidden {
  visibility: hidden;
}
.loupe-inner {
  position: absolute;
  left: 0;
  top: 0;
  transform-origin: 0 0;
}
.loupe-caret {
  position: absolute;
  left: 50%;
  width: 2px;
  transform: translate(-1px, -50%);
  background: var(--primary);
}
.loupe-caret .caret-ghost {
  margin-bottom: 8px;
}
</style>
