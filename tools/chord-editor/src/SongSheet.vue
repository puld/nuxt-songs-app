<template>
  <div
    ref="host"
    class="sheet-host"
    :class="{ readonly, 'drag-active': drag?.active, 'popup-open': popup }"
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
          <template v-for="(pv, pi) in partViews" :key="pi">
          <!-- Модуляция — строкой над частью, как в песеннике: текст части не
               сдвигается. Управление здесь же, а не во всплывашке аккорда —
               модуляция относится ко всей части (решение пользователя) -->
          <div v-if="pv.mod?.mod && readonly" class="modulation-line">
            <span class="modulation-note">Модуляция {{ partModulation(pv) }}</span>
          </div>
          <!-- Значение между «−» и «+», «✕» отдельно справа (решение
               пользователя, вариант D). Ноль — модуляции нет: пометки в файле
               уже нет, а строка держится, пока с ней работают — иначе с +1 не
               дойти до −1 -->
          <div v-else-if="(pv.mod?.mod || isZeroMod(pv)) && !readonly" class="modulation-line">
            <span class="mod-caption">Модуляция:</span>
            <button class="mod-btn" aria-label="Модуляция ниже" :disabled="pv.mod.mod <= MOD_MIN" @pointerdown.stop @click="stepModulation(pv, -1)">−</button>
            <span class="modulation-note mod-value">{{ pv.mod.mod ? partModulation(pv) : '0' }}</span>
            <button class="mod-btn" aria-label="Модуляция выше" :disabled="pv.mod.mod >= MOD_MAX" @pointerdown.stop @click="stepModulation(pv, 1)">+</button>
            <button class="mod-btn mod-remove" :class="{ hidden: !pv.mod.mod }" aria-label="Убрать модуляцию" title="Убрать модуляцию" @pointerdown.stop @click="setModulation(pv, 0)">✕</button>
          </div>
          <!-- Нет модуляции: бледная кнопка в промежутке над частью (не в первой
               части варианта) — высоты листа не занимает -->
          <div v-else-if="pv.mod && pv.mod.index > 0 && !readonly" class="modulation-add">
            <button class="mod-add" aria-label="Добавить модуляцию" @pointerdown.stop @click="setModulation(pv, 1)">+ модуляция</button>
          </div>
          <div
            class="song-part"
            :class="[pv.part.type, { 'with-chords': pv.view.hasChords }]"
            :data-part="pi"
          >
            <span v-if="pv.part.type === 'verse'" class="part-label">{{ pv.part.n }}.</span>
            <span v-else class="part-label chorus-label">Припев:</span>
            <div class="content">
              <template v-for="(t, ti) in pv.view.tokens" :key="ti">
                <span
                  v-if="t.kind === 'char'"
                  :class="[t.cls, { doubtful: isDoubtful(t.src) }]"
                  :title="isDoubtful(t.src) ? DOUBTFUL_TITLE : null"
                  :data-src="t.src"
                  :data-copy="t.copy || null"
                  :data-pass="t.pass || null"
                >{{ t.ch }}</span>
                <br v-else-if="t.kind === 'br'" />
                <span v-else-if="t.kind === 'sep'" class="copy-sep"> </span>
                <!-- Ремарка [поют все] — указание исполнителю, аккорд на неё не ставится -->
                <span v-else-if="t.kind === 'remark'" class="stage-direction">{{ t.text }}</span>
                <!-- Закрывающий маркер повтора «/2р.» — он же кнопка «развернуть по
                     проходам». У развёрнутого на его месте значок «свернуть» (стрелки
                     навстречу); перечёркнутый — нельзя, у проходов свои аккорды.
                     data-src — последний символ маркера: клик правее кнопки ставит
                     аккорд сразу после повтора -->
                <button
                  v-else-if="t.kind === 'repeat-toggle'"
                  class="repeat-marker repeat-toggle"
                  :class="{ expanded: t.expanded, locked: t.expanded && !t.collapsible }"
                  :disabled="t.expanded && !t.collapsible"
                  :data-src="t.src"
                  :data-copy="t.copy || null"
                  :data-pass="t.pass || null"
                  :title="toggleTitle(t)"
                  :aria-label="toggleTitle(t)"
                  @pointerdown.stop
                  @click="toggleRepeat(t.id)"
                >
                  <svg v-if="t.expanded" class="collapse-icon" viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M8 1v5M5 3.5 8 6l3-2.5M8 15v-5M5 12.5 8 10l3 2.5M2.5 8h11" />
                    <path v-if="!t.collapsible" class="strike" d="M2 14 14 2" />
                  </svg>
                  <template v-else>{{ t.text }}</template>
                </button>
                <span v-else-if="t.kind === 'pass'" class="pass-label" :title="`${t.n}-й проход из ${t.count}`">{{ t.n }}-й</span>
                <template v-else>
                  <template v-for="c in t.chords" :key="c.id">
                    <span
                      v-if="c.inline"
                      class="chord"
                      :class="chordClass(c)"
                      :data-chord="c.id"
                      :data-at="t.at"
                      :data-copy="t.copy || null"
                      :data-pass="t.pass || null"
                      :data-count="t.passCount || null"
                    >{{ chordLabel(c, t.bare) }}</span>
                    <i
                      v-else
                      class="chord-label"
                      :class="chordClass(c)"
                      :data-chord="c.id"
                      :data-at="t.at"
                      :data-copy="t.copy || null"
                      :data-pass="t.pass || null"
                      :data-count="t.passCount || null"
                      :data-pause="hasGap(t) ? `${t.copy}|${t.at}` : null"
                      aria-hidden="true"
                    >{{ chordLabel(c, t.bare) }}</i>
                  </template>
                  <span
                    v-if="hasGap(t)"
                    class="pause-gap"
                    :class="{ 'in-word': !t.pause }"
                    :data-gap="`${t.copy}|${t.at}`"
                  ></span>
                </template>
              </template>
            </div>
          </div>
          <!-- После последнего куплета — модуляция припева, который поётся
               после него: пометка в конце куплета (решение пользователя).
               Строка та же, что над частью; без пометки — бледная кнопка -->
          <template v-if="endMark && pi === partViews.length - 1">
            <div v-if="readonly && endMark.endMod" class="modulation-line">
              <span class="modulation-note">Модуляция {{ endModulation }}</span>
            </div>
            <div v-else-if="!readonly && (endMark.endMod || isZeroEnd)" class="modulation-line end-mod">
              <span class="mod-caption">Модуляция припева:</span>
              <button class="mod-btn" aria-label="Модуляция припева ниже" :disabled="endMark.endMod <= MOD_MIN" @pointerdown.stop @click="stepEnd(-1)">−</button>
              <span class="modulation-note mod-value">{{ endMark.endMod ? endModulation : '0' }}</span>
              <button class="mod-btn" aria-label="Модуляция припева выше" :disabled="endMark.endMod >= MOD_MAX" @pointerdown.stop @click="stepEnd(1)">+</button>
              <button class="mod-btn mod-remove" :class="{ hidden: !endMark.endMod }" aria-label="Убрать модуляцию припева" title="Убрать модуляцию припева" @pointerdown.stop @click="setEnd(0)">✕</button>
            </div>
            <div v-else-if="!readonly" class="modulation-add after">
              <button class="mod-add" aria-label="Добавить модуляцию припева" title="Последний припев — в другой тональности" @pointerdown.stop @click="setEnd(1)">+ модуляция припева</button>
            </div>
          </template>
          <!-- Копия припева в новой тональности: аккорды первого припева со
               сдвигом. Только для просмотра — без data-*, нажатия до неё не
               доходят; правят первый припев -->
          <div
            v-for="copy in copiesAfter(pi)"
            :key="`copy-${pi}`"
            class="song-part chorus chorus-copy with-chords"
            :title="COPY_TITLE"
          >
            <span class="part-label chorus-label">Припев:</span>
            <div class="content">
              <template v-for="(t, ti) in copy.view.tokens" :key="ti">
                <span v-if="t.kind === 'char'" :class="t.cls">{{ t.ch }}</span>
                <br v-else-if="t.kind === 'br'" />
                <span v-else-if="t.kind === 'sep'" class="copy-sep"> </span>
                <span v-else-if="t.kind === 'remark'" class="stage-direction">{{ t.text }}</span>
                <span v-else-if="t.kind === 'repeat-toggle'" class="repeat-marker">{{ t.text }}</span>
                <span v-else-if="t.kind === 'pass'" class="pass-label">{{ t.n }}-й</span>
                <template v-else>
                  <template v-for="c in t.chords" :key="c.id">
                    <span v-if="c.inline" class="chord">{{ chordLabel(c, t.bare) }}</span>
                    <i v-else class="chord-label" aria-hidden="true">{{ chordLabel(c, t.bare) }}</i>
                  </template>
                  <span v-if="hasGap(t)" class="pause-gap" :class="{ 'in-word': !t.pause }"></span>
                </template>
              </template>
            </div>
          </div>
          </template>
        </div>
      </div>
    </div>

    <div v-if="caret" class="caret" :class="caret.kind" :style="caretStyle">
    </div>
    <!-- Старая позиция переносимого аккорда — бледная палочка (сам аккорд там
         остаётся фантомом до отпускания) -->
    <div v-if="origin" class="caret origin" :style="originStyle"></div>
    <!-- Аккорд «в руке»: увеличенная копия поверх фантома (сам аккорд в листе
         полупрозрачный и раскладку не меняет) -->
    <div v-if="hand" class="hand-chord with-arrows" :style="handStyle">{{ hand.text }}</div>

    <!-- Лупа над пальцем: увеличенная копия строфы, каретка в центре -->
    <div class="loupe" :class="{ hidden: !loupe }" :style="loupeStyle" aria-hidden="true">
      <!-- Каретка на той же высоте, куда loupeOffset ставит строку (LOUPE_ANCHOR_Y) -->
      <div ref="loupeInner" class="loupe-inner"></div>
      <div class="loupe-caret" :style="loupeCaretStyle">
        <span v-if="dragGhost && loupe" class="caret-ghost with-arrows" :style="{ fontSize: `calc(${drag.font} * ${LOUPE_SCALE})` }">{{ dragGhost }}</span>
      </div>
    </div>

    <!-- Удаление прямо у аккорда: до «Удалить» во всплывашке на телефоне
         тянуться через всю сетку (решение пользователя, вариант 2 — кружок над
         надписью; «Удалить» во всплывашке остаётся) -->
    <button
      v-if="removeAt"
      class="chord-remove"
      :class="{ tight: removeAt.tight }"
      :style="{ left: `${removeAt.x}px`, top: `${removeAt.y}px` }"
      aria-label="Снять аккорд"
      title="Снять аккорд"
      @pointerdown.stop.prevent
      @click="onRemove"
    >✕</button>
    <ChordPopup
      v-if="popup"
      :key="popup.key"
      :mode="popup.mode"
      :initial="popup.chord"
      :autofocus="!popup.touch"
      :note="popup.note"
      :suggestions="suggestions"
      :diatonic-chords="diatonic"
      :x="popup.x"
      :y="popup.y"
      @change="onPopupChange"
      @remove="onRemove"
      @add-after="onAddAfter"
      @close="closePopup"
    />
  </div>
</template>

<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { parseChordText, serialize, insertChord, updateChord, removeChord, moveChord, normalizePasses, splitPass } from '../../../lib/chordEditModel.js'
import { songFileParts } from '../../../lib/songFileParts.js'
import { partView, nearestBoundary, passRepeatIds } from '../../../lib/chordEditView.js'
import { touchIntent, nearestChordWithin, loupePlacement, loupeOffset, LOUPE_ANCHOR_Y, popupPlacement, startDrag, dragPoint, acceptDrag, moveDrag, reflowDrag, shiftDrag } from '../../../lib/chordEditGesture.js'
import { planChordShifts, CHORD_GAP } from '../../../lib/chordLayout.js'
import { songChordsByFrequency, diatonicChords } from '../../../lib/chordSuggest.js'
import { effectiveModel, compactModel, setPartMod, isModChord, modulationLabel, MOD_MIN, MOD_MAX } from '../../../lib/chordInherit.js'
import { chordToEnglish } from '../../../lib/chordNotation.js'
import { songKey } from '../../../lib/transpose.js'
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

/**
 * Модель листа — записанные аккорды плюс вычисленные: строка следующего
 * куплета без своих аккордов показывает аккорды первого (бледно), и с ними
 * можно работать как с обычными. При записи нетронутые вычисленные снова
 * отбрасываются, а строка, где их тронули, записывается целиком
 * (`compactModel`, lib/chordInherit.js).
 */
const effective = computed(() => effectiveModel(parseChordText(props.text)))
const model = computed(() => effective.value.model)
const parsed = computed(() => songFileParts(model.value.plain))
const variants = computed(() => parsed.value?.variants ?? [])
/**
 * Развёрнутые повторы — смещения их начала в файле. Состояние экрана, а не
 * песни: в файле повтор всегда записан один раз. При открытии песни
 * разворачиваются те, где уже есть пометки проходов, — иначе они видны
 * только как «2:Dm» над общим текстом.
 */
const expandedRepeats = ref(new Set(
  variants.value.flatMap((v) => v.parts.flatMap((part) => passRepeatIds(model.value.plain, model.value.chords, part)))
))
function toggleTitle(t) {
  if (!t.expanded) return `Развернуть повтор по проходам (${t.count}) — у каждого прохода свои аккорды`
  return t.collapsible
    ? 'Свернуть повтор: у проходов одинаковые аккорды'
    : 'Свернуть нельзя: у проходов разные аккорды. Сделайте их общими или уберите пометки проходов'
}
function toggleRepeat(id) {
  const next = new Set(expandedRepeats.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  expandedRepeats.value = next
}

/**
 * Живой предпросмотр переноса: на новом месте рисуется фантом-копия аккорда
 * (слово под ним раздвигается сразу), а сам аккорд остаётся в своём кластере
 * фантомом — вместе с распоркой, поэтому текст на старом месте не дёргается.
 * В файл ничего не пишется до отпускания; тогда выполняется настоящий перенос.
 * Esc возвращает лист как был.
 */
const preview = ref(null) // { model, id } — id фантома-копии в model
const viewModel = computed(() => {
  // Пометка модуляции — аккорд в скобках, но надписью над строкой не рисуется:
  // её показывает плашка части. Номера аккордов при этом не меняются
  const m = preview.value?.model || model.value
  return { ...m, chords: m.chords.filter((c) => !isModChord(c)) }
})

const partViews = computed(() => {
  const variant = variants.value[variantIndex.value] || variants.value[0]
  if (!variant) return []
  return variant.parts.map((part) => ({
    part,
    // Пометка модуляции части: { mod, index } — index 0 у первой части варианта
    mod: part.lines[0] ? modAt(part.lines[0].start) : null,
    view: partView(viewModel.value.plain, viewModel.value.chords, part, { expanded: expandedRepeats.value }),
  }))
})

const suggestions = computed(() => songChordsByFrequency(props.text).slice(0, 12))
const diatonic = computed(() => diatonicChords(model.value.chords.find((c) => !isModChord(c))?.text))

/** Строки, где слогов не столько, сколько в образце: вычисленные аккорды — проверить. */
const DOUBTFUL_TITLE = 'Слогов не столько, сколько в первом куплете — проверьте аккорды строки'
const isDoubtful = (src) => {
  const at = Number(src)
  return effective.value.doubtful.some((r) => at >= r.start && at < r.end)
}

/** Пометка модуляции части по началу её первой строки. */
const modAt = (start) => effective.value.mods.find((m) => m.start === start)

/** Тональность по первому аккорду: «E», «B♭» — для подписи модуляции. */
const keyOf = (chord) => (chord ? songKey(`{${chordToEnglish(chord.text)}}`, 0, false, true) : '')

/**
 * Копии припева в новой тональности (`impliedChoruses`) открытого варианта —
 * для показа: аккорды первого припева со сдвигом в координатах его строк.
 * id отрицательные: со своими аккордами листа не пересекаются.
 */
const COPY_TITLE = 'Припев в новой тональности — аккорды первого припева со сдвигом. Править — в первом припеве'
const shownVariant = computed(() => (variants.value[variantIndex.value] ? variantIndex.value : 0))
const copyViews = computed(() => {
  const variant = variants.value[shownVariant.value]
  if (!variant) return []
  return effective.value.choruses
    .filter((c) => c.variant === shownVariant.value)
    .map((c, k) => {
      const part = variant.parts[c.source]
      const chords = c.lines
        .flatMap((line, j) => line.chords.map((ch) => ({ ...ch, at: ch.at + part.lines[j].start })))
        .map((ch, n) => ({ ...ch, id: -1 - n - 1000 * k }))
      return { ...c, view: partView(model.value.plain, chords, part) }
    })
})
const copiesAfter = (pi) => copyViews.value.filter((c) => c.after === pi)

/**
 * Пометка в конце последнего куплета — модуляция припева после него. Только
 * когда этот припев подразумевается: последняя часть — куплет, выше в
 * варианте есть припев с аккордами (иначе сдвигать нечего; то же правило у
 * линтера, songs-data/modulation-marks.js).
 */
const endMark = computed(() => {
  const variant = variants.value[shownVariant.value]
  const last = variant?.parts.at(-1)
  if (!last?.lines.length || last.type !== 'verse') return null
  const chorus = variant.parts.find((p) => p.type === 'chorus')
  if (!chorus?.lines.length) return null
  const from = chorus.lines[0].start
  const to = chorus.lines.at(-1).end
  if (!model.value.chords.some((c) => c.at >= from && c.at <= to && !isModChord(c))) return null
  return modAt(last.lines[0].start) || null
})
const endModulation = computed(() => {
  if (!endMark.value?.endMod) return ''
  const copy = copiesAfter(partViews.value.length - 1)[0]
  const first = copy?.lines.flatMap((l) => l.chords)[0]
  return modulationLabel(endMark.value.endMod, keyOf(first))
})

/** Подпись плашки модуляции: «+2 → E» — тональность по первому аккорду части. */
function partModulation(pv) {
  const lines = pv.part.lines
  const entry = lines[0] && modAt(lines[0].start)
  if (!entry?.mod) return ''
  const end = lines[lines.length - 1].end
  const first = model.value.chords.find((c) => c.at >= lines[0].start && c.at <= end && !isModChord(c))
  return modulationLabel(entry.mod, keyOf(first))
}

/**
 * Модуляция, сведённая кнопками к нулю: пометки в файле уже нет, но строка с
 * кнопками остаётся — иначе с +1 нельзя было бы дойти до −1. Живёт как фокус
 * (решение пользователя): нажатие мимо строки, смена песни или любое
 * изменение текста гасят её насовсем. Совпадение текста с прежним её не
 * возвращает — иначе удалённый аккорд или отмена правки воскрешали бы «0».
 */
const zeroMod = ref(null)
const isZeroMod = (pv) => zeroMod.value !== null && !zeroMod.value.end && zeroMod.value.start === pv.part.lines[0]?.start
const isZeroEnd = computed(() => Boolean(zeroMod.value?.end) && zeroMod.value.start === endMark.value?.end)
watch(() => props.text, (text) => {
  if (zeroMod.value && text !== zeroMod.value.text) zeroMod.value = null
})

/** «−»/«+»: шаг на полутон; через ноль — со снятием пометки, строка остаётся. */
function stepModulation(pv, d) {
  const next = (pv.mod?.mod || 0) + d
  setModulation(pv, next, next === 0)
}

/**
 * Модуляция части: пометка `{mod:±N}` в начале её первой строки; 0 — снять.
 * Открытая всплывашка сначала закрывается: пометка — «аккорд» в начале части
 * и сдвигает номера аккордов, которые всплывашка держит.
 */
function setModulation(pv, value, keepLine = false) {
  const start = pv.part.lines[0]?.start
  if (start === undefined) return
  setMark(start, value, keepLine, false)
}

/** Модуляция припева после последнего куплета: пометка в конце куплета. */
function setEnd(value, keepLine = false) {
  if (endMark.value) setMark(endMark.value.end, value, keepLine, true)
}
function stepEnd(d) {
  const next = (endMark.value?.endMod || 0) + d
  setEnd(next, next === 0)
}

function setMark(at, value, keepLine, end) {
  const apply = () => {
    const next = setPartMod(model.value, at, value, { end })
    zeroMod.value = keepLine
      ? { start: at, end, text: serialize(compactModel(next, effective.value.inherited)) }
      : null
    change(next)
  }
  if (!popup.value) return apply()
  closePopup()
  // closePopup сводит проходы в nextTick — пометка ставится после него
  nextTick().then(() => nextTick()).then(apply)
}

/**
 * Раздвинуть текст под кластером — только когда надписей над строкой больше
 * одной, и в слове, и между словами: иначе они налезли бы друг на друга.
 * Один аккорд перед пробелом пробел не раздвигает (решение пользователя:
 * шире ставший пробел только мешал). Строчные аккорды ({_G}) и так стоят в
 * тексте.
 */
const hasGap = (t) => t.chords.filter((c) => !c.inline).length > 1

/** В копии прохода префикс «2:» не нужен — проход ясен из копии (`bare`). */
const chordLabel = (c, bare = false) => (c.passes && !bare ? `${c.passes}:${c.text}` : c.text)
/** Аккорд «в руке» в показываемой модели: в предпросмотре — копия на новом месте. */
const handId = computed(() => (preview.value ? preview.value.id : drag.value?.id))
const chordClass = (c) => ({
  // Фантом — сразу при нажатии: аккорд остаётся в раскладке полупрозрачным,
  // поверх висит его увеличенная копия (hand). В предпросмотре фантомов два:
  // сам аккорд на старом месте и копия на новом
  phantom: Boolean(drag.value) && (c.id === drag.value.id || c.id === preview.value?.id),
  // Вычислен из первого куплета, в тексте его нет — бледнее записанных
  inherited: Boolean(c.inherited),
  selected: popup.value?.chord?.id === c.id,
})

/** Копия аккорда «в руке» и старая позиция — координаты в листе, ставятся после раскладки. */
const hand = ref(null) // { left, top, text, font }
const origin = ref(null) // { x, y, height }
const handStyle = computed(() => hand.value && {
  left: `${hand.value.left}px`,
  top: `${hand.value.top}px`,
  fontSize: hand.value.font,
})
const originStyle = computed(() => origin.value && {
  left: `${origin.value.x - 1}px`,
  top: `${origin.value.y}px`,
  height: `${origin.value.height}px`,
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
// Раскладка надписей — как в SongDisplay, плюс распорки под кластерами
// ---------------------------------------------------------------------------

/**
 * Кластер из нескольких аккордов раздвигает текст на ширину своих надписей
 * (распорка `.pause-gap`, см. hasGap): иначе они налезли бы друг на друга
 * или уехали на соседний слог. Одиночный аккорд текст не раздвигает. В
 * песеннике распорок нет (вопрос отложен, см. бэклог docs/roadmap.md).
 */
function layoutChords() {
  const root = sheet.value
  if (!root) return
  // Замер без оформления «в руке» (увеличение, подъём): иначе схваченный
  // аккорд раздвигал бы свой кластер, и текст дёргался бы при захвате
  root.classList.add('measuring')
  try {
    layoutBlocks(root)
  } finally {
    root.classList.remove('measuring')
  }
  afterLayout()
}

/**
 * После раскладки — всё, что зависит от положения надписей: копия «в руке»
 * поверх фантома, палочки новой и старой позиции, лупа. В предпросмотре текст
 * сдвигается, и прежние координаты уже неверны.
 */
function afterLayout() {
  const d = drag.value
  if (!d) {
    hand.value = null
    origin.value = null
    // Текст под открытой всплывашкой сдвинулся (вставили аккорд — раздвинулось
    // слово): палочка и окно идут за своей позицией
    if (popup.value) placePopup()
    return
  }
  const copy = preview.value ? d.target?.copy || '' : d.copy
  const sel = `[data-chord="${handId.value}"]`
  const el = sheet.value.querySelector(`${sel}${copy ? `[data-copy="${copy}"]` : ':not([data-copy])'}`) || sheet.value.querySelector(sel)
  if (el) {
    const r = el.getBoundingClientRect()
    const h = host.value.getBoundingClientRect()
    hand.value = {
      left: r.left - h.left + host.value.scrollLeft,
      top: r.top - h.top + host.value.scrollTop,
      text: el.textContent.trim(),
      font: getComputedStyle(el).fontSize,
    }
  }
  if (d.active && d.target) {
    const partEl = sheet.value.querySelector(`[data-part="${d.target.part}"]`)
    const point = partEl && caretPoint(partEl, d.target.at, d.target.copy)
    if (point) {
      caret.value = { ...d.target, ...point }
      // Насколько сдвинулся текст под новой позицией при перерисовке
      d.track = reflowDrag(d.track, trackPoint(partEl, d.target.at, d.target.copy))
    }
    const fromEl = sheet.value.querySelector(`[data-part="${d.origin.part}"]`)
    const moved = d.target.at !== d.origin.at || (d.target.copy || '') !== d.origin.copy
    origin.value = moved && fromEl ? caretPoint(fromEl, d.origin.at, d.origin.copy) : null
    if (d.touch && d.last) {
      loupePart = -1 // клон строфы устарел: текст в предпросмотре сдвинулся
      updateLoupe(d.last.x, d.last.y)
    }
  }
}

function layoutBlocks(root) {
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
  if (!el || !host.value?.contains(el) || el.closest('.repeat-toggle, .popup, .chord-remove, .variant-tabs, .loupe, .stage-direction, .modulation-line, .modulation-add, .chorus-copy')) return null
  // Вне колонки текста (правее короткой строки, в поле листа) — часть, на
  // высоте которой клик: колонка шириной по самой длинной строке, и клик
  // «в конец строки» правее неё иначе пропадал бы
  let partEl = el.closest('[data-part]')
  if (!partEl) {
    partEl = [...sheet.value.querySelectorAll('[data-part]')].find((p) => {
      const r = p.getBoundingClientRect()
      return clientY >= r.top && clientY <= r.bottom
    })
    if (!partEl) return null
  }
  const outside = !el.closest('[data-part]')

  let src
  let after
  // Копия развёрнутого повтора: ключ копии нужен, чтобы найти на экране
  // именно эту копию символа, номер прохода — для пометки аккорда
  let copy = ''
  let pass = null
  const charEl = el.closest('[data-src]')
  if (charEl) {
    const rect = charEl.getBoundingClientRect()
    src = Number(charEl.dataset.src)
    after = clientX > rect.left + rect.width / 2
    copy = charEl.dataset.copy || ''
    pass = Number(charEl.dataset.pass) || null
  } else {
    if (!outside && !el.closest('.content, .part-label')) return null
    const boxes = []
    for (const ch of partEl.querySelectorAll('[data-src]')) {
      const r = ch.getBoundingClientRect()
      if (r.width > 0) {
        boxes.push({
          src: Number(ch.dataset.src),
          copy: ch.dataset.copy || '',
          pass: Number(ch.dataset.pass) || null,
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
        })
      }
    }
    const near = nearestBoundary(boxes, clientX, clientY)
    if (!near) return null
    ;({ src, after, copy, pass } = near)
  }

  const { view } = partViews.value[Number(partEl.dataset.part)]
  const at = view.snap(src + (after ? 1 : 0))
  const kind = view.kind(at)
  if (kind === 'invalid') return null
  const point = caretPoint(partEl, at, copy)
  return point && { at, kind, part: Number(partEl.dataset.part), copy, pass, ...point }
}

/**
 * Где на экране граница перед позицией `at`: левый край её буквы или правый
 * край предыдущей — в той же копии развёрнутого повтора (`copy`).
 */
function caretPoint(partEl, at, copy = '') {
  const sel = (src) => (copy ? `[data-src="${src}"][data-copy="${copy}"]` : `[data-src="${src}"]:not([data-copy])`)
  const own = partEl.querySelector(sel(at))
  const prev = partEl.querySelector(sel(at - 1))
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
  if (props.readonly) {
    caret.value = null
    return
  }
  if (e.pointerType === 'touch') return
  if (popup.value || drag.value || placing.value || touch) return
  if (e.target.closest?.('[data-chord]')) {
    caret.value = null
    return
  }
  caret.value = hitTest(e.clientX, e.clientY)
}

/**
 * Песня стала «только просмотр» (сдана, отдана, отозвана): каретка и окно
 * аккорда, оставшиеся от правки, снимаются сразу. Раньше их снимал только
 * случайный уход мыши с листа — без него каретка висела после сдачи.
 */
watch(() => props.readonly, (ro) => {
  if (!ro) return
  if (popup.value) closePopup()
  caret.value = null
})

function onLeave() {
  if (!drag.value && !placing.value && !popup.value) caret.value = null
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

/**
 * Элемент, на котором началось касание. touchmove идут ему, даже когда
 * перерисовка убрала его из документа (предпросмотр переноса влево вставляет
 * копию перед аккордом, и Vue пересоздаёт надпись): до листа такие события не
 * всплывают, прокрутку некому отменить — браузер забирал жест себе, и перенос
 * обрывался. Поэтому гасим прокрутку и на нём самом.
 */
let touchTarget = null
function holdTouchTarget(el) {
  releaseTouchTarget()
  touchTarget = el
  el?.addEventListener('touchmove', onTouchMove, { passive: false })
}
function releaseTouchTarget() {
  touchTarget?.removeEventListener('touchmove', onTouchMove)
  touchTarget = null
}

function onPointerDown(e) {
  if (e.button !== 0 || props.readonly) return
  if (e.pointerType === 'touch') holdTouchTarget(e.target)
  if (popup.value) {
    closePopup()
    return
  }
  const isTouch = e.pointerType === 'touch'
  const chordEl = e.target.closest?.('[data-chord]')
  let chordId = Number(chordEl?.dataset.chord ?? NaN)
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
    // Копия развёрнутого повтора, где схватили аккорд: общий аккорд виден в
    // каждой, а окно правки должно открыться у той, по которой кликнули
    const copy = chordEl?.dataset.copy || ''
    // Проход копии и число проходов: общий аккорд, тронутый в копии, касается только её
    const pass = Number(chordEl?.dataset.pass) || null
    const count = Number(chordEl?.dataset.count) || null
    // Старая позиция — для бледной палочки во время переноса
    const fromEl = chordEl || labelEl
    const origin = {
      at: model.value.chords.find((c) => c.id === chordId)?.at,
      copy: fromEl?.dataset.copy || '',
      part: Number(fromEl?.closest('[data-part]')?.dataset.part ?? 0),
    }
    // Опора захвата — позиция аккорда, а не точка нажатия на надписи: иначе
    // первая же позиция уезжала на полнадписи вправо, и влево аккорд
    // приходилось тащить вдвое дальше, чем вправо
    const fromPart = sheet.value.querySelector(`[data-part="${origin.part}"]`)
    const originPoint = fromPart && origin.at != null ? caretPoint(fromPart, origin.at, origin.copy) : null
    // Исходная позиция — уже принятая: ключ как у hitTest (part|copy|at)
    const originKey = origin.at != null ? `${origin.part}|${origin.copy}|${origin.at}` : null
    const track = startDrag({ x: e.clientX, y: e.clientY }, originPoint && trackPoint(fromPart, origin.at, origin.copy), originKey)
    const sr = sheet.value.getBoundingClientRect()
    drag.value = { id: chordId, x0: e.clientX, y0: e.clientY, active: false, touch: isTouch, font, copy, pass, count, origin, track, sheetAt: { x: sr.left, y: sr.top } }
    listen(true)
    // Палец закрывает аккорд — лупа сразу, ещё до сдвига: видно, что схвачено
    // и где оно стоит
    if (isTouch && originPoint) {
      const view = partViews.value[origin.part]?.view
      caret.value = { ...origin, kind: view ? view.kind(origin.at) : 'syllable', ...originPoint }
      updateLoupe(e.clientX, e.clientY)
    }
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
    // Поехал: в лупе карточкой становится копия у палочки — клон строфы
    // пересобирается, схваченный аккорд в нём уже фантом
    if (!d.active) loupePart = -1
    d.active = true
    const pointer = { x: e.clientX, y: e.clientY }
    // Лист съехал (выросла шапка, прокрутка) — поправка захвата едет с ним
    const sr = sheet.value.getBoundingClientRect()
    d.track = shiftDrag(d.track, sr.left - d.sheetAt.x, sr.top - d.sheetAt.y)
    d.sheetAt = { x: sr.left, y: sr.top }
    d.last = pointer
    // Указатель с поправками захвата и перерисовки (lib/chordEditGesture.js:
    // startDrag / dragPoint / reflowDrag) и порогом против дрожания (acceptDrag)
    const p = dragPoint(d.track, pointer)
    const hit = hitTest(p.x, p.y)
    const key = hit && `${hit.part}|${hit.copy || ''}|${hit.at}`
    if (hit && acceptDrag(d.track, key, pointer)) {
      // Где каретка новой позиции до перерисовки — сравнить с тем, где окажется после
      const partEl = sheet.value.querySelector(`[data-part="${hit.part}"]`)
      d.track = moveDrag(d.track, key, pointer, trackPoint(partEl, hit.at, hit.copy))
      d.target = hit
      caret.value = hit
      const next = previewAt(d, hit)
      // Лист не перерисуется (предпросмотра не было и нет) — сдвигу текста неоткуда взяться
      if (!next && !preview.value) d.track = reflowDrag(d.track, null)
      preview.value = next // раскладка → afterLayout поправит палочки и копию
    } else if (d.touch) {
      updateLoupe(e.clientX, e.clientY)
    }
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
    if (hit) openPopup({ mode: 'insert', at: hit.at, pass: hit.pass, anchor: hit, touch: true })
    return
  }
  const d = drag.value
  const place = placing.value
  const target = d ? d.target : caret.value
  endGesture()
  if (place) {
    if (target) openPopup({ mode: 'insert', at: target.at, pass: target.pass, anchor: target, touch: place.pointerType === 'touch' })
    return
  }
  if (!d) return
  if (d.active) {
    if (target) change(moveToTarget(d, target).model)
    return
  }
  // Короткое нажатие без сдвига — правка аккорда
  const chord = model.value.chords.find((c) => c.id === d.id)
  const el = sheet.value.querySelector(`[data-chord="${d.id}"]${d.copy ? `[data-copy="${d.copy}"]` : ''}`)
  if (chord && el) {
    const anchor = { part: Number(el.closest('[data-part]')?.dataset.part ?? d.origin.part), at: chord.at, copy: d.copy }
    openPopup({ mode: 'edit', chord, inCopy: Boolean(d.copy), pass: d.pass, count: d.count, anchor, touch: d.touch })
  }
}

/**
 * Точка позиции для отслеживания переноса: середина области позиции по x,
 * середина «полосы» строки по y — от низа предыдущей строки до низа своей (строка
 * аккордов относится к строке под ней). От середины полосы до соседней строки
 * одинаково далеко вверх и вниз.
 */
function trackPoint(partEl, at, copy = '') {
  const point = partEl && caretPoint(partEl, at, copy)
  if (!point) return null
  const content = partEl.querySelector('.content')
  const line = content ? parseFloat(getComputedStyle(content).lineHeight) : NaN
  const pitch = Number.isFinite(line) ? line : point.height * 1.5
  // По x — середина области позиции: от правого края буквы до неё до левого
  // края буквы после. Под кластером это середина распорки — иначе влево
  // приходилось бы сперва пересечь всю распорку (это всё та же позиция),
  // и на букву влево уходило 40 px против 8 вправо
  const sel = (src) => (copy ? `[data-src="${src}"][data-copy="${copy}"]` : `[data-src="${src}"]:not([data-copy])`)
  const own = partEl.querySelector(sel(at))?.getBoundingClientRect()
  const prev = partEl.querySelector(sel(at - 1))?.getBoundingClientRect()
  const sameLine = own && prev && own.width > 0 && Math.abs(own.top - prev.top) < 4
  const x = sameLine ? (prev.right + own.left) / 2 : point.clientX
  return { x, y: point.clientBottom - pitch / 2 }
}

/**
 * Модель предпросмотра: исходная плюс копия аккорда на новом месте — с той же
 * пометкой прохода, что получит аккорд после переноса (moveToTarget). На
 * прежнем месте копии нет — там остаётся фантомом сам аккорд.
 */
function previewAt(d, target) {
  const m = model.value
  const chord = m.chords.find((c) => c.id === d.id)
  const same = target.at === d.origin.at && (target.copy || '') === d.origin.copy
  if (!chord || same) return null
  const moved = moveToTarget(d, target)
  const passes = moved.model.chords.find((c) => c.id === moved.id)?.passes ?? (target.pass ? String(target.pass) : null)
  return insertChord(m, target.at, { text: chord.text, inline: chord.inline, passes })
}

/** Повтор копии: ключ без номера прохода в конце («…79:2/» → «…79»). */
const copyRepeat = (copy) => (copy || '').replace(/:\d+\/$/, '')

/**
 * Перенос аккорда на позицию под курсором. В копию развёрнутого повтора
 * аккорд встаёт только для её прохода. Общий аккорд, схваченный в копии
 * и перенесённый в пределах своего повтора, сперва раздваивается
 * (`splitPass`): двигается только аккорд этого прохода, остальные проходы
 * свой не теряют. Совпавшее сводится обратно (`normalizePasses`).
 */
function moveToTarget(d, target) {
  let m = model.value
  let id = d.id
  const chord = m.chords.find((c) => c.id === id)
  if (chord && !chord.passes && d.pass && target.pass && copyRepeat(d.copy) === copyRepeat(target.copy)) {
    ;({ model: m, id } = splitPass(m, id, d.pass, d.count))
  }
  let next = moveChord(m, id, target.at)
  // Перенесённый в копию прохода — только этому проходу, откуда бы его ни
  // взяли: аккорд из-за повтора иначе стал бы общим и встал во все копии
  if (target.pass) next = updateChord(next, id, { passes: String(target.pass) })
  return { model: normalizePasses(next), id }
}

/** Браузер забрал жест себе (прокрутка, системный жест) — ничего не меняем. */
function onGestureCancel() {
  endGesture()
}

function endGesture() {
  listen(false)
  releaseTouchTarget()
  preview.value = null
  hand.value = null
  origin.value = null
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
    // Схваченный, но ещё не сдвинутый аккорд — в лупе приподнятой карточкой,
    // как при переносе: видно, что он взят. Поехал — карточкой становится
    // копия у палочки, а сам он в клоне фантом
    const d = drag.value
    if (d && !d.active) {
      const sel = `[data-chord="${d.id}"]${d.copy ? `[data-copy="${d.copy}"]` : ':not([data-copy])'}`
      clone.querySelector(sel)?.classList.add('lifted')
    }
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
  placeLoupeOrigin(inner, rect, c.part)
  const at = loupePlacement({ x: fingerX, y: fingerY, width: LOUPE_W, height: LOUPE_H, viewWidth: window.innerWidth, viewHeight: window.innerHeight })
  // Каретка ниже полной высоты строки: над ней в окне должна поместиться
  // копия перетаскиваемого аккорда
  loupe.value = { ...at, caretHeight: Math.min(c.height * LOUPE_SCALE, 40) }
}

/**
 * Старая позиция переносимого аккорда — и в лупе: на листе её бледную палочку
 * закрывает палец, а у строки вверху экрана и сама лупа (она встаёт сбоку от
 * пальца, поверх строки). Палочка лежит внутри увеличенной копии строфы, в
 * координатах листа до увеличения, — поэтому стоит ровно у фантома. Элемент
 * создаётся вручную, scoped-стили на него не действуют — оформление inline,
 * как у `.caret.origin` (1px до увеличения = 2px на экране).
 */
let loupeOriginEl = null
function placeLoupeOrigin(inner, partRect, part) {
  const o = origin.value
  const d = drag.value
  if (!o || !d || d.origin.part !== part) {
    loupeOriginEl?.remove()
    return
  }
  if (!loupeOriginEl) {
    loupeOriginEl = document.createElement('div')
    loupeOriginEl.className = 'loupe-origin'
    Object.assign(loupeOriginEl.style, {
      position: 'absolute',
      width: '0',
      borderLeft: '1px dashed var(--text-secondary)',
      opacity: '0.6',
      pointerEvents: 'none',
    })
  }
  if (loupeOriginEl.parentNode !== inner) inner.appendChild(loupeOriginEl)
  Object.assign(loupeOriginEl.style, {
    left: `${loupeBase.x + o.clientX - partRect.left - 0.5}px`,
    top: `${loupeBase.y + o.clientBottom - o.height - partRect.top}px`,
    height: `${o.height}px`,
  })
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

/**
 * Клик вне листа (список песен, шапка) закрывает окно аккорда. Внутри листа
 * это делает onPointerDown — там же решается, что клик не начинает вставку.
 */
function onOutsidePointer(e) {
  if (zeroMod.value && !e.target.closest?.('.modulation-line')) zeroMod.value = null
  if (popup.value && !host.value?.contains(e.target)) closePopup()
}

onMounted(() => {
  window.addEventListener('keydown', onKey)
  document.addEventListener('pointerdown', onOutsidePointer, true)
  document.addEventListener('scroll', onViewportChange, true)
  window.addEventListener('resize', onViewportChange)
  host.value.addEventListener('touchmove', onTouchMove, { passive: false })
  host.value.addEventListener('contextmenu', onContextMenu)
})
onUnmounted(() => {
  window.removeEventListener('keydown', onKey)
  document.removeEventListener('pointerdown', onOutsidePointer, true)
  document.removeEventListener('scroll', onViewportChange, true)
  window.removeEventListener('resize', onViewportChange)
  listen(false)
  if (touch) clearTimeout(touch.timer)
})

// ---------------------------------------------------------------------------
// Всплывашка
// ---------------------------------------------------------------------------

let popupKey = 0
/**
 * Всплывашка без кнопки «Сохранить»: каждое изменение поля и галочки сразу
 * попадает в текст. Сессия держит номер аккорда (`id`) — после каждого
 * разбора id равен номеру аккорда по порядку, поэтому у только что
 * вставленного он берётся из его места в новом списке, а не из insertChord.
 * `group` склеивает правки одной всплывашки в один шаг «Отменить».
 */
function openPopup({ mode, at, chord = null, after, pass = null, count = null, inCopy = false, anchor, touch = false }) {
  popup.value = {
    key: ++popupKey,
    group: `popup-${Date.now()}-${popupKey}`,
    mode,
    at,
    after,
    chord,
    id: chord ? chord.id : null,
    created: false,
    // Открыто касанием — без фокуса в поле: экранная клавиатура не выезжает
    touch,
    // Проход копии развёрнутого повтора: новый аккорд встанет только в него
    pass,
    // Общий аккорд, открытый в копии: первая правка отделит этот проход
    split: Boolean(mode === 'edit' && chord && !chord.passes && pass && count >= 2) && { pass, count },
    note: passNote({ mode, chord, pass, inCopy }),
    // Место в тексте, для которого открыто окно: на нём палочка, строку окно не закрывает
    anchor: { part: anchor.part, at: anchor.at ?? at, copy: anchor.copy || '' },
    // До замера окно за краем экрана: его высоту знаем только после показа
    x: -10000,
    y: 0,
  }
  nextTick(() => placePopup({ scroll: true }))
}

/** Ближайший прокручиваемый предок листа — или сама страница. */
function scrollerOf(el) {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p
  }
  return document.scrollingElement || document.documentElement
}

/**
 * Палочка на месте окна аккорда и само окно — под строкой или над ней, но не
 * поверх (`popupPlacement`). Зона строки — от строки аккордов над ней до низа
 * букв. `scroll` — можно прокрутить текст, чтобы окно встало под строкой; без
 * него окно только следует за строкой (прокрутка, перераскладка).
 */
function placePopup({ scroll = false } = {}) {
  const p = popup.value
  const partEl = p && sheet.value?.querySelector(`[data-part="${p.anchor.part}"]`)
  const point = partEl && caretPoint(partEl, p.anchor.at, p.anchor.copy)
  const el = host.value?.querySelector('.popup')
  if (!point || !el) return
  const view = partViews.value[p.anchor.part]?.view
  caret.value = { ...p.anchor, kind: view ? view.kind(p.anchor.at) : 'syllable', ...point }

  // Межстрочный интервал: строка аккордов — верхняя часть строки, над буквами
  const content = partEl.querySelector('.content')
  const line = content ? parseFloat(getComputedStyle(content).lineHeight) : NaN
  const pitch = Number.isFinite(line) ? line : point.height * 2.6
  const charTop = point.clientBottom - point.height
  const zoneTop = charTop - Math.max(0, (pitch - point.height) / 2) - 6
  const zoneBottom = point.clientBottom + 2

  const scroller = scrollerOf(host.value)
  const page = scroller === document.scrollingElement || scroller === document.documentElement
  const sr = page ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect()
  // Липкая шапка над листом закрывает верх области
  let viewTop = sr.top
  if (!page) {
    for (const child of scroller.children) {
      if (getComputedStyle(child).position === 'sticky') viewTop = Math.max(viewTop, child.getBoundingClientRect().bottom)
    }
  }
  const viewBottom = Math.min(sr.bottom, window.visualViewport?.height ?? window.innerHeight)
  const at = popupPlacement({
    zoneTop,
    zoneBottom,
    height: el.offsetHeight,
    viewTop,
    viewBottom,
    scrollDown: scroll ? scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop : 0,
    scrollUp: scroll ? scroller.scrollTop : 0,
  })
  if (at.scroll) scroller.scrollTop += at.scroll
  const width = el.offsetWidth
  const x = Math.max(8, Math.min(point.clientX - 24, window.innerWidth - width - 8))
  if (x !== p.x || at.y !== p.y) popup.value = { ...p, x, y: at.y }
  // Кружок «✕» — после того, как окно встало: он обходит окно
  nextTick(placeRemove)
}

/**
 * Кружок «✕» у надписи открытого аккорда (центр кнопки, координаты окна).
 * Место — первое свободное из «сверху, справа, слева, снизу»: видно на экране,
 * не под окном аккорда и не на чужой надписи. Сверху — привычнее всего, но в
 * плотной строке справа и слева стоят соседи, а над первой строкой — шапка.
 */
const removeAt = ref(null)
const REMOVE_SIZE = 18
/** Пустота между надписью и кружком сверху: «приподнят», но ещё у своего аккорда */
const REMOVE_LIFT = 10
/** Область нажатия вокруг кружка — `.chord-remove::before` (18 + 2 × 7) */
const REMOVE_HIT = 32
function placeRemove() {
  const p = popup.value
  const label = p && p.mode === 'edit' && p.id != null && sheet.value?.querySelector('.chord-label.selected, .selected')
  if (!label) { removeAt.value = null; return }
  const r = label.getBoundingClientRect()
  const scroller = scrollerOf(host.value)
  const page = scroller === document.scrollingElement || scroller === document.documentElement
  let viewTop = page ? 0 : scroller.getBoundingClientRect().top
  if (!page) {
    for (const child of scroller.children) {
      if (getComputedStyle(child).position === 'sticky') viewTop = Math.max(viewTop, child.getBoundingClientRect().bottom)
    }
  }
  const viewBottom = window.visualViewport?.height ?? window.innerHeight
  const pop = host.value?.querySelector('.popup')?.getBoundingClientRect()
  const others = [...sheet.value.querySelectorAll('.chord-label')]
    .filter((el) => el !== label)
    .map((el) => el.getBoundingClientRect())
  const half = REMOVE_SIZE / 2
  const gap = 4
  const midY = r.top + r.height / 2
  const candidates = [
    { x: r.left + r.width / 2, y: r.top - half - REMOVE_LIFT },
    { x: r.right + half + gap, y: midY },
    { x: r.left - half - gap, y: midY },
    { x: r.left + r.width / 2, y: r.bottom + half + gap },
  ]
  // Соседей и окно проверяем по области нажатия (::before), а не по видимому
  // кружку: иначе тап по соседнему аккорду попадал бы в «✕» и снимал открытый
  const reach = REMOVE_HIT / 2
  const hits = (c, q, h) => q.left < c.x + h && q.right > c.x - h && q.top < c.y + h && q.bottom > c.y - h
  const free = (c, h) => c.y - half >= viewTop && c.y + half <= viewBottom
    && c.x - half >= 0 && c.x + half <= window.innerWidth
    && !(pop && hits(c, pop, h)) && !others.some((q) => hits(c, q, h))
  // В тесноте запаса нет нигде — тогда хотя бы видимый кружок не на соседе
  const at = candidates.find((c) => free(c, reach)) || candidates.find((c) => free(c, half)) || candidates[0]
  // Область нажатия ужимается до видимого кружка, если с запасом места нет
  removeAt.value = { ...at, tight: !free(at, reach) }
}
watch(partViews, () => nextTick(placeRemove))
watch(popup, (p) => { if (!p) removeAt.value = null })

/** Прокрутка и смена размера окна — всплывашка идёт за своей строкой. */
function onViewportChange() {
  if (popup.value) placePopup()
}

/** Подпись во всплывашке: к какому проходу относится аккорд. */
function passNote({ mode, chord, pass, inCopy }) {
  if (mode === 'insert') return pass ? `Только ${pass}-й проход повтора` : ''
  if (chord?.passes) return `Проход ${chord.passes}`
  return inCopy && pass ? `Общий для всех проходов — правка изменит только ${pass}-й` : ''
}

function closePopup() {
  const p = popup.value
  popup.value = null
  caret.value = null
  // Пометки проходов сводятся при закрытии, а не на каждую букву: сведение
  // меняет номера аккордов, а всплывашка держит номер своего. После nextTick —
  // правка, отправленная прямо перед закрытием (клик по сетке), к этому
  // моменту уже пришла в props, и сведение не затрёт её старым текстом
  if (p) {
    nextTick(() => {
      // change сам не пишет, если после сжатия текст не изменился
      change(normalizePasses(model.value), p.group)
    })
  }
}

function change(next, group) {
  const text = serialize(compactModel(next, effective.value.inherited))
  if (text !== props.text) emit('change', text, group)
}

/**
 * Поле или галочка изменились. Вставка: первая буква ставит аккорд, дальше он
 * правится; стёрли текст у только что поставленного — аккорд убирается.
 * У существующего аккорда пустое поле его не удаляет (на это «Удалить») —
 * меняется только галочка.
 */
function onPopupChange({ text, inline }) {
  const p = popup.value
  if (!p) return
  const t = text.trim()
  let m = model.value
  if (p.id == null) {
    if (!t) return
    const r = insertChord(m, p.at, { text: t, inline, passes: p.pass ? String(p.pass) : null }, p.after === undefined ? {} : { after: p.after })
    const id = r.model.chords.findIndex((c) => c.id === r.id)
    change(r.model, p.group)
    popup.value = { ...p, id, created: true, mode: 'edit', chord: { ...r.model.chords[id], id } }
    return
  }
  // Общий аккорд, открытый в копии: первая правка отделяет этот проход, и
  // дальше всплывашка правит уже его аккорд
  if (p.split) {
    const r = splitPass(m, p.id, p.split.pass, p.split.count)
    m = r.model
    // В m у отделённого аккорда id ещё «максимум + 1»; после разбора текста
    // его номер — место в списке, его и держит всплывашка
    const id = m.chords.findIndex((c) => c.id === r.id)
    popup.value = { ...p, id, split: false, note: `Проход ${p.split.pass}`, chord: { ...p.chord, id } }
    return onPopupChangeOn(m, popup.value, t, inline, r.id)
  }
  return onPopupChangeOn(m, p, t, inline, p.id)
}

/** `idInM` — id аккорда в модели `m` (после splitPass он не равен месту в списке). */
function onPopupChangeOn(m, p, t, inline, idInM) {
  if (!t) {
    if (p.created) {
      change(removeChord(m, idInM), p.group)
      popup.value = { ...p, id: null, created: false, mode: 'insert', chord: null }
    } else {
      change(updateChord(m, idInM, { inline }), p.group)
    }
    return
  }
  change(updateChord(m, idInM, { text: t, inline }), p.group)
  popup.value = { ...p, chord: { ...p.chord, text: t, inline } }
}

function onRemove() {
  const p = popup.value
  if (p?.id != null) {
    // Общий аккорд, открытый в копии, удаляется только из её прохода
    if (p.split) {
      const r = splitPass(model.value, p.id, p.split.pass, p.split.count)
      change(removeChord(r.model, r.id), p.group)
    } else {
      change(removeChord(model.value, p.id), p.group)
    }
  }
  closePopup()
}

/** «+ ещё аккорд после»: новая всплывашка ввода в тот же кластер, сразу за этим аккордом. */
function onAddAfter() {
  const p = popup.value
  if (p?.id == null) return
  openPopup({ mode: 'insert', at: p.chord.at, after: p.chord.id, pass: p.pass, anchor: p.anchor, touch: p.touch })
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
/* Выделение аккорда — одно на весь редактор: «приподнятая» карточка, как у
   аккорда в руке (цвет фона, тень, чуть крупнее и выше). Под курсором, у
   открытого в окне правки, у схваченного пальцем в лупе. Рамки нет. Подъём и
   увеличение — свойства scale/translate: transform надписи занят раскладкой */
.sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord-label:not(.phantom):hover),
.sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord:not(.phantom):hover),
.content :deep(.selected),
.loupe :deep(.lifted) {
  z-index: 3;
  background: var(--bg);
  border-radius: 4px;
  box-shadow: 0 0 0 4px var(--bg), 0 6px 14px 2px rgb(0 0 0 / 0.25), 0 2px 6px 3px rgb(0 0 0 / 0.12);
  scale: 1.12;
  translate: 0 -3px;
}
html.dark .sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord-label:not(.phantom):hover),
html.dark .sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord:not(.phantom):hover),
html.dark .content :deep(.selected),
html.dark .loupe :deep(.lifted) {
  background: color-mix(in srgb, var(--bg) 80%, white);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--bg) 80%, white), 0 8px 14px -2px rgb(255 255 255 / 0.18), 0 0 0 5px rgb(255 255 255 / 0.1);
}
/* Раскладка надписей меряется без подъёма и увеличения — иначе выделенный
   аккорд раздвигал бы соседей */
.measuring :deep(.chord-label),
.measuring :deep(.chord) {
  scale: none !important;
  translate: none !important;
}
/* Место над первой строкой: кружку «✕» над её аккордом иначе мешала бы шапка */
.song-sheet { padding-top: 1.25rem; }
/* Кружок «✕» над открытым аккордом: маленький тонкий контур (решение
   пользователя, вариант A), но нажимается по области около 32px — ::before */
.chord-remove {
  position: fixed;
  z-index: 21;
  width: 18px;
  height: 18px;
  translate: -50% -50%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  font: 600 10px/1 system-ui, sans-serif;
  color: var(--danger);
  background: var(--bg);
  border: 1px solid color-mix(in srgb, var(--danger) 70%, transparent);
  border-radius: 999px;
  cursor: pointer;
  touch-action: manipulation;
}
.chord-remove::before {
  content: '';
  position: absolute;
  inset: -7px;
  border-radius: 999px;
}
.chord-remove.tight::before { inset: 0; }
.chord-remove:hover { background: color-mix(in srgb, var(--danger) 12%, var(--bg)); }
/* Модуляция: кнопки рядом с плашкой над частью */
.modulation-line {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}
.mod-btn,
.mod-add {
  font: inherit;
  font-size: 0.8rem;
  line-height: 1.2;
  border: 1px solid var(--border-color);
  border-radius: 0.375rem;
  background: var(--bg-secondary);
  color: var(--text-secondary);
  cursor: pointer;
}
.mod-btn { min-width: 1.6rem; padding: 0.05rem 0.3rem; }
.mod-btn:hover:not(:disabled),
.mod-add:hover { border-color: var(--primary); color: var(--primary); }
.mod-btn:disabled { opacity: 0.4; cursor: default; }
/* Подпись — просто текст, плашка у значения: глаз ищет именно его */
.mod-caption { font-size: 0.8rem; color: var(--text-secondary); margin-right: 0.15rem; }
/* Ширина значения не скачет от «0» до «+11 → C♯»: кнопка «+» не уезжает
   из-под пальца при шаге */
.mod-value { min-width: 5.5em; text-align: center; }
/* «✕» отделён зазором — промах по нему дороже, чем по шагу; на нуле скрыт,
   но место держит */
.mod-remove { margin-left: 0.6rem; }
.mod-remove.hidden { visibility: hidden; }
/* «+ модуляция» висит в промежутке над частью и высоты не занимает: иначе
   каждая часть ради редкой пометки отъезжала бы вниз */
.modulation-add {
  position: relative;
  height: 0;
  margin-left: calc(var(--label-col) + 0.667rem);
}
.mod-add {
  position: absolute;
  bottom: 0.45rem;
  left: 0;
  padding: 0 0.4rem;
  white-space: nowrap;
  border-style: dashed;
  background: transparent;
  opacity: 0;
  transition: opacity 0.15s;
}
/* На ноутбуке — при наведении на часть или на саму кнопку; на телефоне
   наведения нет — видна всегда, но бледно */
.modulation-add:hover .mod-add,
.mod-add:focus-visible,
.modulation-add:has(+ .song-part:hover) .mod-add { opacity: 0.8; }
/* «+ модуляция припева» — в промежутке под последним куплетом */
.modulation-add.after .mod-add { bottom: auto; top: 0.2rem; }
.song-part:hover + .modulation-add.after .mod-add { opacity: 0.8; }
@media (hover: none) {
  .mod-add { opacity: 0.45; }
}
/* Копия припева в новой тональности — только для просмотра: бледная, как
   вычисленные аккорды; нажатия на ней ничего не ставят */
.chorus-copy { opacity: 0.55; cursor: default; }
/* Пока открыт аккорд или его тащат, «+ модуляция» не нужна и только
   заслоняет надписи над строкой — скрыта совсем, и на телефоне тоже */
.popup-open .mod-add,
.drag-active .mod-add { visibility: hidden; }

/* Вычисленный из первого куплета аккорд: в тексте его нет, он следует за
   образцом. Бледнее записанного; тронешь — строка запишется целиком */
.content :deep(.inherited) {
  opacity: 0.5;
}
/* Строка, где слогов не столько, сколько в образце: вычисленные аккорды
   могли встать не на свой слог — подложка просит проверить */
.content :deep(.doubtful) {
  background: color-mix(in srgb, #f59e0b 22%, transparent);
}
/* Фантом: схваченный аккорд остаётся в раскладке на своём (в предпросмотре —
   на новом) месте полупрозрачным. Размер у него прежний — текст не дёргается */
.content :deep(.phantom) {
  opacity: 0.35;
  outline: none;
  pointer-events: none;
}
/* Аккорд «в руке» — увеличенная копия поверх фантома: начертание надписи,
   карточка цвета фона и тень. Отдельный слой — в раскладке не участвует */
.hand-chord {
  position: absolute;
  z-index: 15;
  pointer-events: none;
  font-style: italic;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  color: var(--chord-color);
  background: var(--bg);
  border-radius: 4px;
  box-shadow: 0 0 0 4px var(--bg), 0 6px 14px 2px rgb(0 0 0 / 0.25), 0 2px 6px 3px rgb(0 0 0 / 0.12);
  transform: translateY(-3px) scale(1.12);
}
/* Тёмная тема: поверхность чуть светлее фона и совсем лёгкое свечение снизу
   вместо тени. html.dark, а не :global(.dark): Vue выбрасывает всё после
   :global и оставил бы голое .dark { … } — правило легло бы на страницу */
html.dark .hand-chord,
html.dark .caret-ghost {
  background: color-mix(in srgb, var(--bg) 80%, white);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--bg) 80%, white), 0 8px 14px -2px rgb(255 255 255 / 0.18), 0 0 0 5px rgb(255 255 255 / 0.1);
}
/* Старая позиция переносимого аккорда */
.caret.origin {
  width: 0;
  background: none;
  border-left: 2px dashed var(--text-secondary);
  opacity: 0.6;
}
.sheet-host.drag-active,
.sheet-host.drag-active .content :deep(.chord-label),
.sheet-host.drag-active .content :deep(.chord) {
  cursor: grabbing;
}
/* Стрелки ‹ › по бокам — подсказка «можно перетащить», часть того же
   выделения: у аккорда под курсором и открытого в окне правки; у схваченного,
   пока он не поехал; дальше — у копии,
   которая едет за курсором (мышь — у каретки, палец — в лупе: каретку на
   странице закрывает палец). Бледный оригинал и клон в лупе — без стрелок.
   Псевдоэлементы вне потока — раскладку надписей и текст не двигают */
.content :deep(.chord) {
  position: relative;
}
.sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord-label:not(.phantom):hover)::before,
.sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord:not(.phantom):hover)::before,
.content :deep(.selected)::before,
.loupe :deep(.lifted)::before,
.hand-chord::before,
.caret-ghost.with-arrows::before,
.sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord-label:not(.phantom):hover)::after,
.sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord:not(.phantom):hover)::after,
.content :deep(.selected)::after,
.loupe :deep(.lifted)::after,
.hand-chord::after,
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
.sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord-label:not(.phantom):hover)::before,
.sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord:not(.phantom):hover)::before,
.content :deep(.selected)::before,
.loupe :deep(.lifted)::before,
.hand-chord::before,
.caret-ghost.with-arrows::before {
  content: '‹';
  right: 100%;
  margin-right: 3px;
}
.sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord-label:not(.phantom):hover)::after,
.sheet-host:not(.readonly):not(.drag-active) .content :deep(.chord:not(.phantom):hover)::after,
.content :deep(.selected)::after,
.loupe :deep(.lifted)::after,
.hand-chord::after,
.caret-ghost.with-arrows::after {
  content: '›';
  left: 100%;
  margin-left: 3px;
}
.caret-ghost {
  position: absolute;
  bottom: 100%;
  left: 0;
  margin: 0 0 8px 0;
  /* Начертание надписи аккорда (song-sheet.css: .chord-label); размер — от
     схваченной надписи, через style */
  font-style: italic;
  font-weight: 500;
  line-height: 1;
  color: var(--chord-color);
  white-space: nowrap;
  /* «Приподнят» — как схваченный аккорд выше */
  background: var(--bg);
  border-radius: 4px;
  scale: 1.12;
  box-shadow: 0 0 0 4px var(--bg), 0 6px 14px 2px rgb(0 0 0 / 0.25), 0 2px 6px 3px rgb(0 0 0 / 0.12);
}
/* Распорка внутри слова — место под несколько аккордов одного слога. Пунктир
   по линии букв связывает половинки («же___лание» — одно слово) */
.content :deep(.pause-gap.in-word) {
  border-bottom: 1px dashed var(--text-secondary);
  opacity: 0.8;
}
/* Распорка под кластером. Пауза между словами — просто место, без черты:
   пробел и так виден */
.content :deep(.pause-gap) {
  display: inline-block;
  height: 1px;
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
/* Копия строфы в лупе — только картинка: надписи аккордов листа ловят
   указатель (pointer-events: auto), и в копии они перехватывали бы
   elementFromPoint — позиция считалась бы по лупе, а не по листу */
.loupe :deep(*) {
  pointer-events: none !important;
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

/* Телефон: поля уже — колонке текста нужна каждая точка ширины */
@media (max-width: 760px) {
  .sheet-host { padding: 1rem 0.75rem 40vh; }
}
/* Развёрнутые повторы. Кнопка и подписи — только в редакторе, в песеннике
   их нет; мелкие и приглушённые, чтобы не спорить с текстом */
.content :deep(.repeat-toggle) {
  /* Маркер остаётся маркером (класс repeat-marker — начертание песенника),
     кнопку выдаёт лёгкая подложка: ширина почти та же, строка не переносится иначе */
  display: inline;
  margin: 0;
  padding: 0 0.1em;
  /* Размер, цвет и начертание — как у маркера (song-sheet.css), у кнопки
     браузер подставил бы свои */
  font-family: inherit;
  font-size: 0.85em;
  font-style: normal;
  /* Кнопка не бывает строчной: с интервалом строки (2.6) подложка была бы
     во всю высоту строки с аккордами */
  line-height: 1.3;
  vertical-align: baseline;
  color: var(--text-secondary);
  background: color-mix(in srgb, var(--primary) 10%, transparent);
  border: none;
  border-radius: 3px;
  cursor: pointer;
  user-select: none;
}
.content :deep(.repeat-toggle:hover) {
  background: color-mix(in srgb, var(--primary) 22%, transparent);
  text-decoration: underline dotted;
}
.content :deep(.repeat-toggle.expanded) {
  opacity: 1;
  margin-left: 0.15em;
  padding: 0 0.25em;
  font-size: 1em;
  color: var(--primary);
  background: color-mix(in srgb, var(--primary) 18%, transparent);
}
.content :deep(.collapse-icon) {
  width: 1em;
  height: 1em;
  vertical-align: -0.12em;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.content :deep(.collapse-icon .strike) {
  stroke: var(--danger);
  stroke-width: 1.8;
}
.content :deep(.repeat-toggle.locked) {
  color: var(--text-secondary);
  background: none;
  cursor: not-allowed;
  text-decoration: none;
}
.content :deep(.pass-label) {
  display: inline-block;
  margin-right: 0.3em;
  padding: 0 0.3em;
  font: 600 0.6em/1.5 Arial, sans-serif;
  font-style: normal;
  vertical-align: middle;
  color: var(--bg);
  background: var(--text-secondary);
  border-radius: 3px;
  user-select: none;
}
/* Перенос на занятую позицию: соседи по кластеру обведены, у каретки — «после C» */
.content :deep(.drop-neighbor) {
  outline: 1px dashed var(--chord-color);
  outline-offset: 2px;
  border-radius: 2px;
}
.drop-after {
  position: absolute;
  top: 100%;
  left: 4px;
  margin-top: 2px;
  padding: 0 4px;
  font-size: 0.7rem;
  line-height: 1.4;
  white-space: nowrap;
  color: var(--chord-color);
  background: var(--bg);
  border: 1px dashed var(--chord-color);
  border-radius: 3px;
}
</style>
