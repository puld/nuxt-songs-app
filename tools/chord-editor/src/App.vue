<template>
  <div
    class="app"
    :class="{ dropping, 'phone-main': phoneMain }"
    @dragover.prevent="fileMode && state.mode === 'file' && (dropping = true)"
    @dragleave.self="dropping = false"
    @drop.prevent="onDrop"
  >
    <aside class="sidebar">
      <div class="sidebar-head">
        <strong>Редактор аккордов</strong>
        <span v-if="state.mode === 'sync'" class="me" :title="state.sync?.url">
          {{ state.sync?.me ? `Вы: ${state.sync.me.name}` : 'Подключение…' }}
        </span>
      </div>

      <template v-if="state.songs.length">
        <input v-model="query" class="search" placeholder="Номер или название" />
        <div class="filters">
          <button v-for="f in filters" :key="f.key" :class="{ active: filter === f.key }" @click="filter = f.key">
            {{ f.title }}
          </button>
        </div>
        <ul class="songs">
          <li
            v-for="s in visibleSongs"
            :key="s.name"
            :class="{ active: s.name === state.currentName }"
            @click="openSong(s.name)"
          >
            <span class="num">{{ s.number }}</span>
            <span class="title">{{ s.title }}</span>
            <span v-if="s.text !== s.original" class="mark edited" title="Есть несданные правки">●</span>
            <template v-if="state.mode === 'sync'">
              <span v-if="s.status === 'claimed' && s.mine" class="mark mine" title="У вас в работе">✎</span>
              <span v-else-if="s.status === 'claimed'" class="mark taken" :title="`В работе: ${s.assignee}`">{{ initials(s.assignee) }}</span>
              <!-- Сданная — галочка (книжка, если уже в песеннике) и кто сдал последним -->
              <template v-else-if="s.status === 'submitted'">
                <span v-if="published(s)" class="mark done published" :title="`В песеннике · сдана: ${s.assignee}`">
                  <svg viewBox="0 0 24 24" aria-label="В песеннике"><path d="M2 4h6a4 4 0 0 1 4 4v12a3 3 0 0 0-3-3H2z" /><path d="M22 4h-6a4 4 0 0 0-4 4v12a3 3 0 0 1 3-3h7z" /></svg>
                </span>
                <span v-else class="mark done" :title="`Сдана: ${s.assignee}${published(s) === false ? ' · ждёт выгрузки в песенник' : ''}`">✓</span>
                <span class="mark taken" :title="`Сдана: ${s.assignee}`">{{ initials(s.assignee) }}</span>
              </template>
            </template>
            <span v-else-if="s.hasChords" class="mark done" title="Есть аккорды">✓</span>
          </li>
        </ul>
      </template>

      <!-- Нижняя строка — всегда: тема нужна и до загрузки песен -->
      <div class="sidebar-foot">
        <div v-if="state.songs.length" class="progress">
          <template v-if="state.mode === 'sync'">
            Сдано: {{ stats.submitted }} из {{ stats.total }}<template v-if="state.songbook"> · в песеннике: {{ stats.published }}</template> · у вас в работе: {{ stats.mine }}
          </template>
          <template v-else>
            С аккордами: {{ stats.withChords }} из {{ stats.total }} · изменено: {{ stats.edited }}
          </template>
        </div>
        <!-- Открыть другой бандл — редкое действие, поэтому не в шапке -->
        <label v-if="fileMode && state.mode === 'file' && state.songs.length" class="file-link" title="Открыть другой файл песен (или перетащите его в окно)">
          Другой файл…
          <input type="file" accept=".txt,text/plain" hidden @change="onPick" />
        </label>
        <button
          class="theme-button"
          :title="`Тема: ${THEME_LABELS[themePref]} — нажмите, чтобы сменить`"
          :aria-label="`Тема: ${THEME_LABELS[themePref]}`"
          @click="setTheme(nextTheme(themePref))"
        >{{ THEME_ICONS[themePref] }}</button>
      </div>
    </aside>

    <main class="main">
      <div v-if="state.error" class="error">{{ state.error }}</div>
      <div v-if="state.notice" class="notice" :class="state.notice.kind" role="status" @click="state.notice = null">{{ state.notice.text }} <span class="close" aria-label="Закрыть">×</span></div>

      <template v-if="currentSong">
        <header class="toolbar">
          <!-- Только на телефоне: список и песня там — два отдельных экрана -->
          <button class="back" @click="backToList">← Песни</button>
          <h1>#{{ currentSong.number }} {{ currentSong.title }}</h1>
          <template v-if="state.mode === 'sync'">
            <span class="status" :class="{ mine: editable }">{{ statusText(currentSong) }}</span>
            <button v-if="canClaim(currentSong)" class="primary" :disabled="state.sync.busy" @click="onClaim(currentSong)">
              {{ isFix(currentSong) ? 'Взять на исправление' : 'Взять в работу' }}
            </button>
            <template v-if="editable">
              <button class="icon-button" :disabled="!canUndo" title="Отменить последнее действие (Ctrl+Z)" aria-label="Отменить последнее действие" @click="undo">↶</button>
              <button class="icon-button" :disabled="!canRedo" title="Повторить отменённое (Ctrl+Shift+Z)" aria-label="Повторить отменённое" @click="redo">↷</button>
              <button
                :disabled="state.sync.busy"
                title="Вернуть песню в общий список — её сможет взять другой помощник. Неотправленные аккорды пропадут"
                @click="releaseSong(currentSong.name)"
              >Освободить песню</button>
              <button
                class="primary"
                :disabled="state.sync.busy || !currentSong.hasChords"
                title="Отправить в общую таблицу: аккорды увидят все. Поправить можно, снова взяв песню в работу; другой помощник тоже сможет взять её на исправление"
                @click="submitSong(currentSong.name)"
              >Готово — отправить</button>
            </template>
          </template>
          <template v-else>
            <button class="icon-button" :disabled="!canUndo" title="Отменить последнее действие (Ctrl+Z)" aria-label="Отменить последнее действие" @click="undo">↶</button>
            <button class="icon-button" :disabled="!canRedo" title="Повторить отменённое (Ctrl+Shift+Z)" aria-label="Повторить отменённое" @click="redo">↷</button>
            <button class="primary" @click="download">
              Сохранить файл<span class="wide-only"> для отправки</span>
            </button>
          </template>
          <span class="saved">{{ savedText }}</span>
        </header>
        <div v-if="!editable" class="readonly-banner">
          Только просмотр — {{ readonlyReason(currentSong) }}
        </div>
        <SongSheet
          :key="currentSong.name"
          :text="currentSong.text"
          :readonly="!editable"
          @change="(text, group) => setSongText(currentSong.name, text, group)"
        />
      </template>

      <div v-else-if="fileMode && state.mode === 'file'" class="empty">
        <label class="open-button">
          Открыть файл песен…
          <input type="file" accept=".txt,text/plain" hidden @change="onPick" />
        </label>
        <p>или перетащите его сюда (songs-bundle.txt).</p>
        <p>Работа сохраняется в этом браузере сама. Когда закончите — «Сохранить файл для отправки» и пришлите файл.</p>
      </div>
      <div v-else-if="state.mode === 'file'" class="empty">
        <p><strong>Откройте редактор по своей ссылке</strong></p>
        <p>Ссылку с вашим ключом выдаёт администратор — по ней загружаются песни из общей таблицы.</p>
      </div>
      <div v-else class="empty"><p>Загружаю песни из таблицы…</p></div>
    </main>
  </div>
</template>

<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import SongSheet from './SongSheet.vue'
import {
  state, currentSong, stats, canEdit, loadBundle, restoreDraft, persistNow,
  setSongText, undo, redo, canUndo, canRedo, exportBundle,
  startSync, claimSong, releaseSong, submitSong, published,
} from './state.js'
import { syncConfigFromUrl } from './sync.js'
import { themePref, setTheme, nextTheme, THEME_LABELS, THEME_ICONS } from './theme.js'
import { parseViewHash, viewHash } from './viewState.js'

const FILE_FILTERS = [
  { key: 'all', title: 'Все' },
  { key: 'todo', title: 'Без аккордов' },
  { key: 'done', title: 'С аккордами' },
  { key: 'edited', title: 'Изменённые' },
]
const SYNC_FILTERS = [
  { key: 'all', title: 'Все' },
  { key: 'free', title: 'Свободные' },
  { key: 'mine', title: 'Мои' },
  { key: 'submitted', title: 'Сданные' },
  // Сданные, чьих аккордов нет в опубликованном песеннике: их пора забирать
  { key: 'pending', title: 'Ждут выгрузки' },
]

/**
 * Работа с файлом (бандл songs:pack, «Сохранить файл») — только на
 * дев-сервере. В опубликованной сборке редактор работает лишь с таблицей по
 * личной ссылке: файл в обход таблицы нельзя ни сдать, ни отследить, кто его
 * правит. В сборке Vite подставляет false: разметка файлового режима в
 * файле остаётся, но не показывается, а черновик из файла не читается.
 */
const fileMode = import.meta.env.DEV

const query = ref('')
/**
 * Телефон: список песен и песня — два экрана. Флаг «показана песня»; на
 * широком экране обе колонки видны всегда, и он ни на что не влияет.
 * Открытие песни кладёт запись в историю — системная «назад» возвращает к
 * списку, а не уводит со страницы.
 */
const showSong = ref(false)
const phoneMain = computed(() => !state.songs.length || (showSong.value && Boolean(currentSong.value)))

function openSong(name) {
  state.currentName = name
  if (!showSong.value && window.matchMedia?.('(max-width: 760px)').matches) pushSongEntry()
  showSong.value = true
}
/** Запись экрана песни поверх записи списка — та помечена, чтобы «назад» узнавалась. */
function pushSongEntry() {
  history.replaceState({ ...(history.state || {}), editorList: true }, '')
  history.pushState({ editorSong: true }, '', location.href)
}
function backToList() {
  if (history.state?.editorSong) history.back()
  else showList()
}
function onPopState(e) {
  // Без наших меток и с другим фрагментом — это переход по ссылке в той же
  // вкладке (вставили адрес с другой песней), а не «назад» к списку
  if (!e.state && location.hash !== currentHash()) {
    applyView(parseViewHash(location.hash, filters.value.map((f) => f.key)))
    return
  }
  showList()
}
/**
 * Экран списка. Запись истории помечается: после перезагрузки на ней
 * остаётся список, а не открывается песня из адреса — пустое состояние
 * записи значит «ссылку только что открыли». Адрес у записи списка —
 * на момент ухода с неё, песня в нём прежняя: обновляем.
 */
async function showList() {
  showSong.value = false
  history.replaceState({ ...(history.state || {}), editorList: true }, '')
  writeHash()
  // Пока была открыта песня, список был скрыт (display: none) и потерял
  // прокрутку — без этого открытую песню в длинном списке пришлось бы искать
  await nextTick()
  scrollToActive()
}
const scrollToActive = () => document.querySelector('.songs li.active')?.scrollIntoView({ block: 'nearest' })
const filter = ref('all')
const dropping = ref(false)

/**
 * Открытая песня, фильтр и поиск — во фрагменте адреса (viewState.js): у
 * каждой вкладки свои, перезагрузка их возвращает. Пока песни не загружены,
 * адрес не трогаем — иначе состояние из него затёрлось бы умолчаниями.
 */
let pendingView = null
const currentHash = () => viewHash({ song: state.currentName, filter: filter.value, query: query.value })
function writeHash() {
  if (pendingView) return
  const url = location.pathname + location.search + currentHash()
  // replaceState, а не новая запись: каждая буква поиска стала бы шагом «назад».
  // history.state сохраняем — в нём метка экрана песни на телефоне
  if (url !== location.pathname + location.search + location.hash) history.replaceState(history.state, '', url)
}
watch(() => [state.currentName, filter.value, query.value], writeHash)

/** Первая загрузка песен — применить то, что было в адресе. */
watch(() => state.songs, (songs) => {
  const view = pendingView
  if (!view || !songs.length) return
  pendingView = null
  applyView(view)
})

/** Показать состояние из адреса; песни, которой нет в списке, — не трогать выбор. */
async function applyView(view) {
  const valid = filters.value.map((f) => f.key)
  filter.value = valid.includes(view.filter) ? view.filter : 'all'
  query.value = view.query
  if (view.song && state.songs.some((s) => s.name === view.song)) {
    state.currentName = view.song
    // Телефон: песня из адреса — сразу экраном песни; запись истории под
    // ним — список, чтобы «назад» вела к нему, а не со страницы
    if (window.matchMedia?.('(max-width: 760px)').matches && !history.state?.editorList) {
      if (!history.state?.editorSong) pushSongEntry()
      showSong.value = true
    }
  }
  writeHash()
  await nextTick()
  scrollToActive()
}

const filters = computed(() => (state.mode === 'sync' ? SYNC_FILTERS : FILE_FILTERS))
const editable = computed(() => canEdit(currentSong.value))

const visibleSongs = computed(() => {
  const q = query.value.trim().toLowerCase()
  return state.songs.filter((s) => {
    switch (filter.value) {
      case 'todo': if (s.hasChords) return false; break
      case 'done': if (!s.hasChords) return false; break
      case 'edited': if (s.text === s.original) return false; break
      case 'free': if (s.status !== 'free') return false; break
      case 'mine': if (!s.mine) return false; break
      case 'submitted': if (s.status !== 'submitted') return false; break
      case 'pending': if (published(s) !== false) return false; break
    }
    if (!q) return true
    return /^\d+$/.test(q) ? String(s.number).startsWith(q) : s.title.toLowerCase().includes(q)
  })
})

/** Сданную песню может взять любой помощник — чужую, чтобы исправить ошибку. */
const canClaim = (s) => s.status === 'free' || s.status === 'submitted'
const isFix = (s) => s.status === 'submitted' && !s.mine

function onClaim(s) {
  if (isFix(s) && !confirm(`Песню сдал(а) ${s.assignee}. Взять на исправление? Пока вы правите, песня числится за вами, а в списке — ваше имя.`)) return
  claimSong(s.name)
}

function statusText(s) {
  if (s.status === 'free') return 'Свободна'
  if (s.status === 'claimed') return s.mine ? 'У вас в работе' : `В работе: ${s.assignee}`
  const where = { true: ' · в песеннике', false: ' · ждёт выгрузки' }[published(s)] || ''
  return (s.mine ? 'Сдана вами' : `Сдана: ${s.assignee}`) + where
}

function readonlyReason(s) {
  if (s.status === 'free') return 'возьмите песню в работу, чтобы ставить аккорды'
  if (s.status === 'claimed') return `песню размечает ${s.assignee}`
  return s.mine ? 'песня сдана; чтобы поправить, возьмите её снова' : `песню сдал(а) ${s.assignee}; нашли ошибку — возьмите на исправление`
}

const initials = (name) => (name || '?').slice(0, 2)

const savedText = computed(() => {
  if (!state.savedAt) return ''
  const t = state.savedAt
  return `черновик сохранён в ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`
})

async function openFile(file) {
  const raw = await file.text()
  if (state.songs.some((s) => s.text !== s.original)
    && !confirm('В редакторе есть несохранённая в файл работа. Открыть новый файл вместо неё?')) return
  if (loadBundle(raw)) persistNow()
}

function onPick(e) {
  const file = e.target.files?.[0]
  if (file) openFile(file)
  e.target.value = ''
}

function onDrop(e) {
  dropping.value = false
  if (!fileMode || state.mode !== 'file') return
  const file = e.dataTransfer?.files?.[0]
  if (file) openFile(file)
}

function download() {
  const blob = new Blob([exportBundle()], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const d = new Date()
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  a.href = url
  a.download = `songs-bundle-${stamp}.txt`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function onKey(e) {
  if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return
  if (e.target.closest?.('input, textarea')) return
  e.preventDefault()
  if (e.shiftKey) redo()
  else undo()
}

onMounted(() => {
  // Фильтр проверяется при применении: до загрузки режим ещё не известен
  pendingView = parseViewHash(location.hash, [...new Set([...FILE_FILTERS, ...SYNC_FILTERS].map((f) => f.key))])
  const config = syncConfigFromUrl()
  if (config) startSync(config)
  else if (fileMode) restoreDraft()
  window.addEventListener('keydown', onKey)
  window.addEventListener('popstate', onPopState)
})
onUnmounted(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('popstate', onPopState)
})
</script>

<style>
body { margin: 0; }
.back, .phone-only { display: none; }
/* Поля ввода, полосы прокрутки и прочие встроенные элементы — в тон теме */
html.dark { color-scheme: dark; }
.app {
  display: grid;
  grid-template-columns: 20rem 1fr;
  height: 100vh;
  font-family: Arial, sans-serif;
}
.app.dropping { outline: 4px dashed var(--primary); outline-offset: -4px; }
.sidebar {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid var(--border-color);
  background: var(--bg-secondary);
}
.sidebar-head { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; padding: 0.75rem; }
.theme-button {
  flex: none;
  width: 1.75rem;
  height: 1.75rem;
  padding: 0;
  border: 1px solid var(--border-color);
  border-radius: 999px;
  background: var(--bg);
  color: var(--text);
  font-size: 0.95rem;
  line-height: 1;
  cursor: pointer;
}
.theme-button:hover { border-color: var(--primary); }
/* Отменить / повторить — значки: словами они путались с «Освободить песню» */
.toolbar .icon-button { min-width: 2rem; padding-left: 0.4rem; padding-right: 0.4rem; font-size: 1.05rem; line-height: 1.2; }
.file-link { flex: none; cursor: pointer; font-size: 0.8rem; color: var(--primary); white-space: nowrap; }
.file-link:hover { text-decoration: underline; }
.open-button {
  display: inline-block;
  margin-bottom: 0.5rem;
  padding: 0.6rem 1.4rem;
  border-radius: 0.5rem;
  background: var(--primary);
  color: var(--on-primary);
  font-size: 1rem;
  font-weight: 600;
  cursor: pointer;
}
.open-button:hover { filter: brightness(1.08); }
.me { font-size: 0.85rem; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.search {
  margin: 0 0.75rem 0.5rem;
  padding: 0.4rem 0.5rem;
  border: 1px solid var(--border-color);
  border-radius: 0.375rem;
}
.filters { display: flex; flex-wrap: wrap; gap: 0.25rem; padding: 0 0.75rem 0.5rem; }
.filters button, .toolbar button {
  font: inherit;
  font-size: 0.8rem;
  padding: 0.25rem 0.5rem;
  border: 1px solid var(--border-color);
  border-radius: 0.375rem;
  background: var(--bg);
  cursor: pointer;
}
.filters button.active { border-color: var(--primary); color: var(--primary); }
.songs { list-style: none; margin: 0; padding: 0; overflow-y: auto; flex: 1; }
.songs li {
  display: flex;
  gap: 0.5rem;
  align-items: baseline;
  padding: 0.3rem 0.75rem;
  cursor: pointer;
  font-size: 0.875rem;
}
.songs li:hover { background: var(--bg); }
.songs li.active { background: var(--primary); color: var(--on-primary); }
.num { width: 2.5rem; text-align: right; color: var(--text-secondary); flex-shrink: 0; }
.songs li.active .num { color: inherit; }
.title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mark.done { color: #16a34a; }
.mark.published svg {
  width: 0.95em;
  height: 0.95em;
  vertical-align: -0.12em;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.mark.mine { color: var(--primary); }
.mark.taken {
  font-size: 0.65rem;
  padding: 0 0.25rem;
  border-radius: 0.25rem;
  background: var(--border-color);
  color: var(--text-secondary);
}
.mark.edited { color: var(--chord-color); font-size: 0.7rem; }
.songs li.active .mark { color: inherit; }
.sidebar-foot {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-top: auto;
  padding: 0.4rem 0.75rem;
  border-top: 1px solid var(--border-color);
}
.progress { flex: 1; min-width: 0; font-size: 0.8rem; color: var(--text-secondary); }
.sidebar-foot .theme-button { margin-left: auto; }
.main { overflow-y: auto; min-width: 0; }
.toolbar {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  gap: 0.5rem;
  align-items: center;
  padding: 0.6rem 1rem;
  background: var(--bg);
  border-bottom: 1px solid var(--border-color);
}
.toolbar h1 { font-size: 1.1rem; margin: 0 auto 0 0; }
.toolbar button:disabled { opacity: 0.4; cursor: default; }
.toolbar .primary { background: var(--primary); color: var(--on-primary); border-color: var(--primary); }
.status { font-size: 0.8rem; color: var(--text-secondary); }
/* Высота строки держится и пустой: на телефоне статус — отдельный ряд шапки,
   и его появление после первой правки сдвигало весь лист */
.saved { font-size: 0.75rem; line-height: 1.2; min-height: 1.2em; color: var(--text-secondary); min-width: 11rem; }
.readonly-banner {
  margin: 0.75rem 1rem 0;
  padding: 0.5rem 0.75rem;
  border-radius: 0.375rem;
  background: var(--bg-secondary);
  color: var(--text-secondary);
  font-size: 0.85rem;
}
.empty { max-width: 32rem; margin: 20vh auto; text-align: center; color: var(--text-secondary); line-height: 1.6; }
/* Плашки — смесь цвета с фоном: читаются и в светлой, и в тёмной теме */
.error { margin: 1rem; padding: 0.75rem; background: color-mix(in srgb, #dc2626 15%, var(--bg)); color: color-mix(in srgb, #dc2626 70%, var(--text)); border-radius: 0.375rem; }
.notice { margin: 1rem; padding: 0.75rem; border-radius: 0.375rem; cursor: pointer; }
/* Зелёное — только успех («сдана»); о потерянных правках — жёлтым предупреждением */
.notice.success { background: color-mix(in srgb, #16a34a 15%, var(--bg)); color: color-mix(in srgb, #16a34a 70%, var(--text)); }
.notice.warning { background: color-mix(in srgb, #d97706 16%, var(--bg)); color: color-mix(in srgb, #b45309 55%, var(--text)); border: 1px solid color-mix(in srgb, #d97706 45%, var(--bg)); }
.notice .close { float: right; }

/* ---------------- Телефон ----------------
   Две колонки не помещаются: список и песня — отдельные экраны (класс
   phone-main у .app — показана песня или пустой экран загрузки) */
@media (max-width: 760px) {
  /* minmax(0, …): иначе колонка растянулась бы по самому длинному названию */
  .app { grid-template-columns: minmax(0, 1fr); height: 100dvh; }
  .wide-only { display: none; }
  .phone-only { display: inline; }
  .app .main { display: none; }
  .app.phone-main .sidebar { display: none; }
  .app.phone-main .main { display: block; }
  .sidebar { border-right: none; }
  .songs li { padding-top: 0.55rem; padding-bottom: 0.55rem; }
  .back { display: inline-block; flex: none; }
  .toolbar { flex-wrap: wrap; padding: 0.5rem 0.75rem; gap: 0.4rem; }
  .toolbar h1 { flex: 1 1 calc(100% - 6rem); font-size: 1rem; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .saved { min-width: 0; flex-basis: 100%; }
  /* «У вас в работе» на телефоне видно по кнопкам — строка нужна им */
  .status.mine { display: none; }
  .readonly-banner { margin: 0.5rem 0.75rem 0; }
  .empty { margin: 15vh 1rem; }
}
</style>
