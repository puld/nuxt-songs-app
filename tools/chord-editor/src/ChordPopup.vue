<template>
  <div class="popup" :style="{ left: `${x}px`, top: `${y}px` }" @pointerdown.stop @keydown.stop="onKey">
    <div class="row">
      <input
        ref="input"
        v-model="value"
        class="chord-input"
        :class="{ unknown: value.trim() && !valid }"
        placeholder="Am, G/B, D7…"
        spellcheck="false"
        autocomplete="off"
      />
      <button class="primary" :disabled="!value.trim()" @click="apply(value)">
        {{ mode === 'edit' ? 'Сохранить' : 'Поставить' }}
      </button>
    </div>
    <div v-if="value.trim() && !valid" class="hint">
      Не похоже на аккорд — поставить всё равно можно (например, N.C.)
    </div>

    <div v-if="suggestions.length" class="section">
      <div class="caption">В этой песне</div>
      <div class="chips">
        <button v-for="s in suggestions" :key="s" class="chip" @click="apply(s)">{{ s }}</button>
      </div>
    </div>

    <div class="section">
      <table class="grid">
        <tr v-for="kind in KINDS" :key="kind.suffix">
          <th>{{ kind.title }}</th>
          <td v-for="root in ROOTS" :key="root">
            <button class="cell" :class="{ diatonic: diatonic.has(root + kind.suffix) }" @click="apply(root + kind.suffix)">
              {{ root + kind.suffix }}
            </button>
          </td>
        </tr>
      </table>
    </div>

    <details class="section special">
      <summary>Особое</summary>
      <label><input v-model="inline" type="checkbox" /> В строке, а не над ней (<code>{_G}</code>)</label>
    </details>

    <div class="row footer">
      <span class="keys">Enter — поставить · Esc — закрыть</span>
      <template v-if="mode === 'edit'">
        <button @click="$emit('add-after')">+ ещё аккорд после</button>
        <button class="danger" @click="$emit('remove')">Удалить</button>
      </template>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, nextTick } from 'vue'
import { parseChord } from '../../../lib/transpose.js'

const props = defineProps({
  mode: { type: String, default: 'insert' },
  initial: { type: Object, default: null },
  suggestions: { type: Array, default: () => [] },
  /** Аккорды тональности песни — подсвечиваются в сетке. */
  diatonicChords: { type: Array, default: () => [] },
  x: { type: Number, required: true },
  y: { type: Number, required: true },
})
const emit = defineEmits(['apply', 'remove', 'add-after', 'close'])

const ROOTS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const KINDS = [
  { suffix: '', title: 'мажор' },
  { suffix: 'm', title: 'минор' },
  { suffix: '7', title: 'септ.' },
]

const value = ref(props.initial?.text ?? '')
const inline = ref(props.initial?.inline ?? false)
const input = ref(null)

const valid = computed(() => Boolean(parseChord(value.value.trim())))
const diatonic = computed(() => new Set(props.diatonicChords))

function apply(text) {
  const chord = String(text).trim()
  if (!chord) return
  emit('apply', { text: chord, inline: inline.value })
}

function onKey(e) {
  if (e.key === 'Enter') {
    e.preventDefault()
    apply(value.value)
  } else if (e.key === 'Escape') {
    e.preventDefault()
    emit('close')
  }
}

onMounted(async () => {
  await nextTick()
  input.value?.focus()
  input.value?.select()
})
</script>

<style scoped>
.popup {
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
  flex: 1;
  font-size: 1.1rem;
  padding: 0.35rem 0.5rem;
  border: 1px solid var(--border-color);
  border-radius: 0.375rem;
}
.chord-input.unknown { background: color-mix(in srgb, #eab308 22%, var(--bg)); }
.hint { margin-top: 0.25rem; color: var(--text-secondary); font-size: 0.8rem; }
.section { margin-top: 0.6rem; }
.caption { color: var(--text-secondary); margin-bottom: 0.25rem; }
.chips { display: flex; flex-wrap: wrap; gap: 0.25rem; }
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
.chip { color: var(--chord-color); font-weight: 600; }
.grid { border-collapse: collapse; width: 100%; }
.grid th { text-align: left; font-weight: normal; color: var(--text-secondary); padding-right: 0.25rem; }
.grid td { padding: 1px; }
.cell { width: 100%; padding: 0.2rem 0; font-size: 0.8rem; }
.cell.diatonic { background: color-mix(in srgb, var(--primary) 18%, var(--bg)); }
.special summary { cursor: pointer; color: var(--text-secondary); }
.special label { display: block; margin-top: 0.35rem; }
.footer { margin-top: 0.6rem; justify-content: flex-end; }
.keys { margin-right: auto; color: var(--text-secondary); font-size: 0.75rem; }
</style>
