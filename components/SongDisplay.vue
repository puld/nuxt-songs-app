<template>
  <div class="song-container" :class="[fontSizeClass, { 'hide-chords': !settings.chordsVisible }]">
    <!-- Табы вариантов (только если вариантов больше одного) -->
    <div v-if="hasMultipleVariants" class="variant-tabs">
      <button
        v-for="(label, index) in variantLabels"
        :key="index"
        @click="onTabChange(index)"
        :class="['variant-tab', { active: activeVariantIndex === index }]"
      >
        {{ label }}
      </button>
    </div>

    <div class="song-content-wrapper">
      <div ref="sheet" class="song-sheet">
        <template v-for="(item, index) in resolvedBody" :key="index">
          <!-- Модуляция — строкой над частью, до её блока: текст и аккорды
               части не сдвигаются (решение пользователя) -->
          <div v-if="item.mod && settings.chordsVisible" class="modulation-line">
            <span class="modulation-note">Модуляция {{ modulationOf(item) }}</span>
          </div>
          <div
            class="song-part"
            :class="[item.type, { 'with-chords': hasChords(item.content) }]"
          >
            <template v-if="item.type === 'verse'">
              <span class="part-label">{{ item.n }}.</span>
              <div class="content" v-html="processPart(item)"></div>
            </template>
            <template v-else>
              <span class="part-label chorus-label">Припев:</span>
              <div class="content" v-html="processPart(item)"></div>
            </template>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
import { useSettingsStore } from '~/stores/settings'
import { processRepeats } from '~/lib/repeats'
import { renderChords, hasChords as textHasChords } from '~/lib/chordMarkup'
import { planChordShifts } from '~/lib/chordLayout'
import { transposeText, simplifyChordsText, collapseRepeatedRootsText, preferSharp, normalizeTranspose, songKey } from '~/lib/transpose'
import { resolveBody, modulationLabel } from '~/lib/chordInherit'

const props = defineProps({
  song: {
    type: Object,
    required: true,
    default: () => ({
      number: 0,
      title: '',
      variants: []
    })
  },
  initialVariantIndex: {
    type: Number,
    default: 0
  },
  /**
   * Сдвиг тональности в полутонах. Применяется при отрисовке: в базе текст
   * лежит в исходной тональности, и сдвиг её не портит.
   */
  transpose: {
    type: Number,
    default: 0
  }
})

const emit = defineEmits(['variant-change'])

const settings = useSettingsStore()

const activeVariantIndex = ref(0)

// Body активного варианта (с обратной совместимостью)
const activeVariantBody = computed(() => {
  if (props.song.variants && props.song.variants.length > 0) {
    return props.song.variants[activeVariantIndex.value].body
  }
  // Обратная совместимость: старый формат с body
  return props.song.body || []
})

/**
 * Части варианта с вычисленными аккордами: строка следующего куплета без
 * своих аккордов получает аккорды первого, пометки модуляции `{mod:±N}`
 * снимаются и сдвигают вычисленное, после куплета в новой тональности
 * встаёт копия припева (см. `lib/chordInherit.js`). Первым шагом,
 * до упрощения и сдвига тональности: дальше части обрабатываются как обычно.
 */
const resolvedBody = computed(() => resolveBody(activeVariantBody.value, {
  // Копия припева в новой тональности — только при показанных аккордах:
  // без них это повтор текста, который в сборнике напечатан один раз
  choruses: settings.chordsVisible,
}))

/** Есть ли в варианте модуляция — тогда знаки выбираются по тональности каждой части. */
const hasModulation = computed(() => resolvedBody.value.some((item) => item.offset))

// Метка текущего активного варианта
const activeVariantLabel = computed(() => {
  if (!props.song.variants || !props.song.variants.length) return ''
  return props.song.variants[activeVariantIndex.value]?.label || ''
})

// Показывать ли табы вариантов
const hasMultipleVariants = computed(() => {
  return props.song.variants && props.song.variants.length > 1
})

// Метки табов вариантов
const variantLabels = computed(() => {
  if (!props.song.variants) return []
  return props.song.variants.map((v, i) => {
    if (v.label) return v.label
    // Генерируем кириллические метки: а, б, в, ...
    return String.fromCharCode(1072 + i)
  })
})

// Сброс активного варианта при смене песни
watch(() => props.song.number, () => {
  activeVariantIndex.value = props.initialVariantIndex || 0
})

// Реакция на изменение initialVariantIndex извне (например, при навигации)
watch(() => props.initialVariantIndex, (newIndex) => {
  if (newIndex !== activeVariantIndex.value) {
    activeVariantIndex.value = newIndex
  }
})

// Инициализация при монтировании
onMounted(() => {
  if (props.initialVariantIndex) {
    activeVariantIndex.value = props.initialVariantIndex
  }
})

const onTabChange = (index) => {
  activeVariantIndex.value = index
  emit('variant-change', index)
}

const fontSizeClass = computed(() => {
  return `font-size-${settings.fontSize}`
})

/**
 * Писать ли аккорды диезами. Обычно решает целевая тональность (набор знаков
 * считается один раз по всему варианту — иначе один куплет получил бы `Bb`,
 * а соседний `A#`), но при принудительном тумблере конвенция не спрашивается
 * вовсе: диезы читаются диезами независимо от тональности и даже без сдвига.
 */
const sharpSpelling = computed(() => {
  if (settings.sharpForced) return true
  const shift = normalizeTranspose(props.transpose)
  if (!shift) return false
  const text = (resolvedBody.value || []).map((item) => item.content || '').join('\n')
  return preferSharp(text, shift)
})

/**
 * Часть песни в HTML. После модуляции часть звучит в другой тональности, и
 * знаки (Bb или A#) берутся от неё; без модуляции набор один на весь вариант.
 * У части с пометкой в начале первой строки — плашка «+1 → D♭».
 */
const partSharp = (item) => {
  const shift = normalizeTranspose(props.transpose)
  return settings.sharpForced
    || (hasModulation.value ? Boolean(shift) && preferSharp(item.content, shift) : sharpSpelling.value)
}

const processPart = (item) => processContent(item.content, partSharp(item))

/** «+1 → D♭» — сдвиг и новая тональность (с учётом подобранной), для строки над частью. */
const modulationOf = (item) => modulationLabel(
  item.mod,
  songKey(item.content, normalizeTranspose(props.transpose), partSharp(item), settings.germanNotationOn)
)

const processContent = (content, sharp = sharpSpelling.value) => {
  if (!content) return ''

  // 0. Упрощение для гитары — первым шагом, пока аккорды ещё в исходной
  // английской нотации (A–G): снимает бас и сворачивает сложные обозначения
  // (sus4/sus2/dim/dim7/m7b5/+). `parseChord` понимает только буквы A–G, а
  // немецкая нотация (шаг ниже) может подставить `H` — после неё разбор
  // аккорда с басом на `H` проваливался бы молча, и дробь оставалась на экране
  let result = content
  if (settings.chordsSimplified) result = simplifyChordsText(result)

  // Схлопывание повтора корня — уточнение упрощения, а не отдельный шаг:
  // без него на экране осталась бы прежняя плотность, просто с более
  // простыми обозначениями. Та же причина порядка: должно идти до сдвига
  // тональности/нотации ниже, пока аккорды в исходной нотации A–G
  if (settings.chordsRepeatsCollapsed) result = collapseRepeatedRootsText(result)

  // 0.5. Сдвиг тональности и выбор нотации — после упрощения, по той же
  // причине: `transposeChord` тоже разбирает только A–G, но именно этот шаг
  // подставляет диезы/бемоли и немецкие `H`/`B`, поэтому обязан идти следом,
  // а не раньше. При принудительных диезах/немецкой нотации и нулевом
  // сдвиге функция всё равно проходит по тексту — раннего выхода при
  // semitones=0 в ней больше нет ради этих случаев
  result = transposeText(
    result,
    normalizeTranspose(props.transpose),
    sharp,
    settings.germanNotationOn
  )

  // 1. Обрабатываем повторы (/текст /Nр.) — не затрагивает аккорды {Am}.
  // Разворот помеченного повтора в копии разрешён только при показанных
  // аккордах: без них копии неотличимы друг от друга, и строфа читалась бы
  // просто набранной дважды — да ещё и без привычных слешей со счётчиком
  result = processRepeats(result, { expand: settings.chordsVisible })

  // 2. Аккорды: {Am} над строкой, {_G} в строке
  result = renderChords(result, settings.chordsVisible)

  // Ремарки-инструкции [текст] — показываются всегда, курсивом
  result = result.replace(/\[([^\]]*)\]/g, "<span class='stage-direction'>$1</span>")

  // Заменяем переносы строк на <br/>
  result = result.replace(/\n/g, '<br/>')

  return result
}

const hasChords = (str) => {
  return settings.chordsVisible && textHasChords(str)
}

/** Подъём надписи над своей строкой — то же значение, что в CSS у `.chord-label`. */
const CHORD_RISE = '-0.2rem'

const sheet = ref(null)

/**
 * Раскладка надписей аккордов: измерить, посчитать сдвиги, записать в стиль.
 *
 * Считается строфа целиком, а не строка: где именно текст переносится, заранее
 * неизвестно — это зависит от ширины экрана и размера шрифта. Строки различает
 * сама раскладка, по вертикали измеренных надписей.
 */
const layoutChords = () => {
  const root = sheet.value
  if (!root) return

  for (const block of root.querySelectorAll('.content')) {
    const labels = Array.from(block.querySelectorAll('.chord-label'))
    if (!labels.length) continue

    // Прежние сдвиги снимаются до замера: иначе повторная раскладка считала бы
    // позиции от уже сдвинутых надписей и уводила их всё дальше от своих слогов
    for (const el of labels) el.style.transform = ''

    const box = block.getBoundingClientRect()
    const boxes = labels.map((el) => {
      const rect = el.getBoundingClientRect()
      return { top: rect.top, left: rect.left, width: rect.width }
    })

    const shifts = planChordShifts(boxes, { minLeft: box.left, maxRight: box.right })
    shifts.forEach((shift, i) => {
      labels[i].style.transform = `translate(${shift}px, ${CHORD_RISE})`
    })
  }
}

/** Пересчёт после того, как Vue обновит DOM. */
const scheduleLayout = () => nextTick(layoutChords)

let resizeObserver = null

onMounted(() => {
  scheduleLayout()

  // Пока не загрузился шрифт, ширины меряются по подставленному системному —
  // и раскладка получилась бы не от того шрифта, который увидит читатель
  document.fonts?.ready?.then(layoutChords)

  if (typeof ResizeObserver !== 'undefined') {
    // Переносы строк зависят от ширины колонки: поворот экрана и изменение окна
    // требуют пересчёта, хотя сама разметка не менялась
    resizeObserver = new ResizeObserver(layoutChords)
    resizeObserver.observe(sheet.value)
  }
})

onUnmounted(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
})

// Текст, размер шрифта и сама настройка меняют и разметку, и переносы
watch([
  activeVariantBody,
  () => settings.fontSize,
  () => settings.chordsVisible,
  // Упрощение меняет ширину надписей («D7/F#» вдвое шире «D7», «Bb7(sus4)»
  // шире «Bb7»), а от неё зависит, какие из них расходятся
  () => settings.chordsSimplified,
  () => settings.chordsRepeatsCollapsed,
  () => settings.sharpForced,
  () => settings.germanNotationOn,
  () => props.transpose
], scheduleLayout)

</script>

<style scoped src="../assets/css/song-sheet.css"></style>
