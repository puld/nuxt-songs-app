<template>
  <div class="popup" :style="{ left: `${x}px`, top: `${y}px` }" @pointerdown.stop @keydown.stop="onKey">
    <div v-if="note" class="note">{{ note }}</div>

    <div v-if="suggestions.length" class="section first">
      <div class="caption">В этой песне</div>
      <!-- Та же сетка из 13 колонок, что и ниже: кнопки встают ровно в столбцы;
           длинное имя (G/B, F#m7) занимает две-три колонки, а не обрезается -->
      <div class="chips">
        <button
          v-for="s in suggestions"
          :key="s"
          class="chip"
          :style="{ gridColumn: `span ${chipSpan(s)}` }"
          @click="pick(s)"
        >{{ s }}</button>
      </div>
    </div>

    <div class="section" :class="{ first: !suggestions.length }">
      <!-- 13 равных колонок: строка — мажор, минор, септаккорд от каждого корня.
           Над ними подписи нот; си-бемоль — одна подпись на две колонки (A# и B) -->
      <div class="grid">
        <span
          v-for="col in COLUMNS"
          :key="col.note"
          class="note-name"
          :class="{ black: col.black }"
          :style="{ gridColumn: `span ${col.roots.length}` }"
        >{{ col.note }}</span>
        <template v-for="kind in KINDS" :key="kind.suffix">
          <button
            v-for="root in ROOTS"
            :key="root + kind.suffix"
            class="cell"
            :class="{ diatonic: diatonic.has(root + kind.suffix) }"
            @click="pick(root + kind.suffix)"
          >{{ root + kind.suffix }}</button>
        </template>
      </div>
    </div>

    <!-- Своё обозначение — редкий случай: поле внизу и узкое (аккорд — 1–5
         символов). С пальца фокус в него не ставится — иначе экранная
         клавиатура закрывала бы пол-экрана ради того, что нужно редко -->
    <div class="row bottom">
      <input
        ref="input"
        v-model="value"
        class="chord-input"
        :class="{ unknown: value.trim() && !valid }"
        placeholder="Свой…"
        title="Своё обозначение: Am, G/B, D7, N.C.…"
        aria-label="Своё обозначение аккорда"
        spellcheck="false"
        autocomplete="off"
        autocapitalize="off"
      />
      <!-- Пример вместо {_G}: фигурные скобки — внутренняя запись, пользователь
           их никогда не видит -->
      <label class="special" title="Аккорд стоит прямо в тексте, а не над строкой — для проигрышей и вставок между словами">
        <input v-model="inline" type="checkbox" /> внутри строки
        <span class="sample" aria-hidden="true">сло <b>G</b> во</span>
      </label>
      <template v-if="mode === 'edit'">
        <button class="after" @click="$emit('add-after')">+ ещё после</button>
        <button class="danger" @click="$emit('remove')">Удалить</button>
      </template>
    </div>
    <div v-if="value.trim() && !valid" class="hint">
      Не похоже на аккорд — поставить всё равно можно (например, N.C.)
    </div>
    <div class="keys">Изменения сохраняются сразу · Enter или Esc — закрыть</div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, nextTick } from 'vue'
import { GRID_COLUMNS, GRID_ROOTS } from '../../../lib/chordSuggest.js'
import { parseGermanChord } from '../../../lib/chordNotation.js'

const props = defineProps({
  mode: { type: String, default: 'insert' },
  initial: { type: Object, default: null },
  /** Фокус в поле при открытии — только с мышью: с пальца выезжала бы клавиатура. */
  autofocus: { type: Boolean, default: true },
  /** К какому проходу повтора относится аккорд — подпись над полем. */
  note: { type: String, default: '' },
  suggestions: { type: Array, default: () => [] },
  /** Аккорды тональности песни — подсвечиваются в сетке. */
  diatonicChords: { type: Array, default: () => [] },
  x: { type: Number, required: true },
  y: { type: Number, required: true },
})
const emit = defineEmits(['change', 'remove', 'add-after', 'close'])

// Корни сетки — общие с подсветкой тональности (lib/chordSuggest.js), в
// немецкой записи: B — си-бемоль, H — си
const COLUMNS = GRID_COLUMNS
const ROOTS = GRID_ROOTS
const KINDS = [{ suffix: '' }, { suffix: 'm' }, { suffix: '7' }]

/** Сколько колонок сетки занимает кнопка «в этой песне»: до 3 знаков — одна. */
const chipSpan = (name) => Math.min(4, Math.ceil(String(name).length / 3))

const value = ref(props.initial?.text ?? '')
const inline = ref(props.initial?.inline ?? false)
const input = ref(null)

// Ввод — в немецкой записи, как и всё в редакторе: H7 — аккорд, а не опечатка
const valid = computed(() => Boolean(parseGermanChord(value.value)))
const diatonic = computed(() => new Set(props.diatonicChords))

// Кнопки «Сохранить» нет: каждое изменение поля и галочки уходит сразу.
// flush: 'sync' — чтобы pick() успел отдать аккорд до закрытия окна
watch([value, inline], () => emit('change', { text: value.value, inline: inline.value }), { flush: 'sync' })

/** Аккорд из сетки или «в этой песне»: поставить и закрыть. */
function pick(text) {
  value.value = text
  emit('close')
}

function onKey(e) {
  if (e.key === 'Enter') {
    e.preventDefault()
    emit('close')
  } else if (e.key === 'Escape') {
    e.preventDefault()
    emit('close')
  }
}

onMounted(async () => {
  if (!props.autofocus) return
  await nextTick()
  input.value?.focus({ preventScroll: true })
  input.value?.select()
})
</script>

<style scoped>
.popup {
  /* Ширина вместе с полями: иначе max-width по экрану не спасал бы на телефоне */
  box-sizing: border-box;
  position: fixed;
  z-index: 20;
  width: 34rem;
  max-width: calc(100vw - 1rem);
  padding: 0.75rem;
  background: var(--bg);
  border: 1px solid var(--border-color);
  border-radius: 0.5rem;
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.15);
  font-size: 0.875rem;
}
.row { display: flex; gap: 0.5rem; align-items: center; }
.note { margin-bottom: 0.4rem; font-size: 0.8rem; font-weight: 600; color: var(--primary); }
/* Тёмная тема: окно — та же серая поверхность, что у приподнятого аккорда,
   тонкая светлая граница и обычная тень (ореол здесь лишний: серое на тёмном
   и так отделяется). Кнопки чуть светлее окна, поле ввода — темнее */
html.dark .popup {
  --surface: color-mix(in srgb, var(--bg) 80%, white);
  background: var(--surface);
  border-color: rgb(255 255 255 / 0.12);
  box-shadow: 0 10px 28px rgb(0 0 0 / 0.55);
}
html.dark .popup button {
  background: color-mix(in srgb, var(--surface) 82%, white);
  border-color: rgb(255 255 255 / 0.12);
}
html.dark .popup button.primary { background: var(--primary); border-color: var(--primary); }
html.dark .popup .cell.diatonic { background: color-mix(in srgb, var(--primary) 35%, var(--surface)); }
html.dark .popup .chord-input { background: color-mix(in srgb, var(--bg) 92%, white); }
html.dark .popup .chord-input.unknown { background: color-mix(in srgb, #eab308 22%, var(--bg)); }
.chord-input {
  flex: none;
  width: 6.5rem;
  font-size: 1rem;
  padding: 0.35rem 0.5rem;
  border: 1px solid var(--border-color);
  border-radius: 0.375rem;
}
.chord-input.unknown { background: color-mix(in srgb, #eab308 22%, var(--bg)); }
.hint { margin-top: 0.25rem; color: var(--text-secondary); font-size: 0.8rem; }
.section { margin-top: 0.6rem; }
.caption { color: var(--text-secondary); margin-bottom: 0.25rem; }
/* Обе сетки — 13 равных колонок с одним зазором: кнопки одной ширины и
   стоят столбцами (си-бемоль — две колонки, A# и B) */
.chips,
.grid {
  display: grid;
  grid-template-columns: repeat(13, minmax(0, 1fr));
  gap: 2px;
}
.chips { grid-auto-flow: dense; }
button {
  font: inherit;
  padding: 0.25rem 0.6rem;
  border: 1px solid var(--border-color);
  border-radius: 0.375rem;
  background: var(--bg-secondary);
  cursor: pointer;
}
button:hover { border-color: var(--primary); }
button.primary { background: var(--primary); color: var(--on-primary); border-color: var(--primary); }
button.primary:disabled { opacity: 0.5; cursor: default; }
button.danger { color: var(--danger); }
.chip { color: var(--chord-color); font-weight: 600; padding: 0.3rem 0; font-size: 0.95rem; white-space: nowrap; }

/* Подписей строк («мажор», «минор», «септ.») нет: строки и так видны по
   виду аккорда (C, Cm, C7), а место отдано размеру клеток */

.cell { width: 100%; padding: 0.3rem 0; font-size: 0.95rem; }
/* Подпись ноты над колонкой: мелко и приглушённо — это справка, а не кнопка.
   На телефоне колонка ~27px, и «соль♯» в 0.7rem обрезалась — шрифт
   уменьшается вместе с окном */
.note-name {
  text-align: center;
  font-size: min(0.7rem, 2.4vw);
  letter-spacing: -0.02em;
  line-height: 1.2;
  padding: 0.1rem 0 0.15rem;
  white-space: nowrap;
  overflow: hidden;
  /* Ряд подписей — клавиатура фортепиано: белые ноты на белых клавишах,
     диезы и си-бемоль на чёрных. Цвета зашиты сознательно, вопреки правилу
     темы: клавиши чёрно-белые в любой теме, иначе в тёмной они бы
     перевернулись */
  color: #222;
  background: #fafafa;
  /* Контур — тенью, а не рамкой: рамка съедала 2px, и на телефоне
     «соль♯» не помещалась */
  box-shadow: inset 0 0 0 1px #c8c8c8;
  border-radius: 0 0 4px 4px;
}
.note-name.black {
  color: #f5f5f5;
  background: #222;
  box-shadow: none;
}
.cell.diatonic { background: color-mix(in srgb, var(--primary) 18%, var(--bg)); }
.special { color: var(--text-secondary); cursor: pointer; white-space: nowrap; }
/* Как это выглядит на листе: аккорд цветом аккордов прямо в слове */
.sample {
  margin-left: 0.25rem;
  padding: 0 0.3rem;
  font-size: 0.8rem;
  color: var(--text);
  border: 1px dashed var(--border-color);
  border-radius: 3px;
}
.sample b { color: var(--chord-color); font-style: italic; font-weight: 600; }
.section.first { margin-top: 0; }
.bottom { margin-top: 0.6rem; flex-wrap: wrap; }
.bottom .after { margin-left: auto; }
.keys { margin-top: 0.4rem; color: var(--text-secondary); font-size: 0.75rem; }

/* Телефон: двенадцать колонок сетки должны поместиться по ширине — подписи
   строк и отступы клеток уже */
@media (max-width: 760px) {
  .popup { padding: 0.6rem; }
  .cell,
  .chip { font-size: 0.76rem; padding: 0.45rem 0; letter-spacing: -0.03em; }
}

/* Подсказка про клавиши — там, где клавиатуры обычно нет, она бесполезна */
@media (max-width: 760px), (pointer: coarse) {
  .keys { display: none; }
}
</style>
