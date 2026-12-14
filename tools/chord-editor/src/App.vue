<template>
  <div
    class="app"
    :class="{ dropping }"
    @dragover.prevent="state.mode === 'file' && (dropping = true)"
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
            @click="state.currentName = s.name"
          >
            <span class="num">{{ s.number }}</span>
            <span class="title">{{ s.title }}</span>
            <span v-if="s.text !== s.original" class="mark edited" title="Есть несданные правки">●</span>
            <template v-if="state.mode === 'sync'">
              <span v-if="s.status === 'claimed' && s.mine" class="mark mine" title="У вас в работе">✎</span>
              <span v-else-if="s.status === 'claimed'" class="mark taken" :title="`В работе: ${s.assignee}`">{{ initials(s.assignee) }}</span>
              <span v-else-if="s.status === 'submitted'" class="mark done" :title="`Сдана: ${s.assignee}`">✓</span>
            </template>
            <span v-else-if="s.hasChords" class="mark done" title="Есть аккорды">✓</span>
          </li>
        </ul>
      </template>

      <!-- Нижняя строка — всегда: тема нужна и до загрузки песен -->
      <div class="sidebar-foot">
        <div v-if="state.songs.length" class="progress">
          <template v-if="state.mode === 'sync'">
            Сдано: {{ stats.submitted }} из {{ stats.total }} · у вас в работе: {{ stats.mine }}
          </template>
          <template v-else>
            С аккордами: {{ stats.withChords }} из {{ stats.total }} · изменено: {{ stats.edited }}
          </template>
        </div>
        <!-- Открыть другой бандл — редкое действие, поэтому не в шапке -->
        <label v-if="state.mode === 'file' && state.songs.length" class="file-link" title="Открыть другой файл песен (или перетащите его в окно)">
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
      <div v-if="state.notice" class="notice" @click="state.notice = ''">{{ state.notice }} <span class="close">×</span></div>

      <template v-if="currentSong">
        <header class="toolbar">
          <h1>#{{ currentSong.number }} {{ currentSong.title }}</h1>
          <template v-if="state.mode === 'sync'">
            <span class="status">{{ statusText(currentSong) }}</span>
            <button v-if="canClaim(currentSong)" class="primary" :disabled="state.sync.busy" @click="claimSong(currentSong.name)">
              Взять в работу
            </button>
            <template v-if="editable">
              <button :disabled="!canUndo" title="Ctrl+Z" @click="undo">Отменить</button>
              <button :disabled="!canRedo" title="Ctrl+Shift+Z" @click="redo">Вернуть</button>
              <button :disabled="state.sync.busy" @click="releaseSong(currentSong.name)">Отказаться</button>
              <button class="primary" :disabled="state.sync.busy || !currentSong.hasChords" @click="submitSong(currentSong.name)">
                Сдать
              </button>
            </template>
          </template>
          <template v-else>
            <button :disabled="!canUndo" title="Ctrl+Z" @click="undo">Отменить</button>
            <button :disabled="!canRedo" title="Ctrl+Shift+Z" @click="redo">Вернуть</button>
            <button class="primary" @click="download">Сохранить файл для отправки</button>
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
          @change="setSongText(currentSong.name, $event)"
        />
      </template>

      <div v-else-if="state.mode === 'file'" class="empty">
        <label class="open-button">
          Открыть файл песен…
          <input type="file" accept=".txt,text/plain" hidden @change="onPick" />
        </label>
        <p>или перетащите его сюда (songs-bundle.txt).</p>
        <p>Работа сохраняется в этом браузере сама. Когда закончите — «Сохранить файл для отправки» и пришлите файл.</p>
      </div>
      <div v-else class="empty"><p>Загружаю песни из таблицы…</p></div>
    </main>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import SongSheet from './SongSheet.vue'
import {
  state, currentSong, stats, canEdit, loadBundle, restoreDraft, persistNow,
  setSongText, undo, redo, canUndo, canRedo, exportBundle,
  startSync, claimSong, releaseSong, submitSong,
} from './state.js'
import { syncConfigFromUrl } from './sync.js'
import { themePref, setTheme, nextTheme, THEME_LABELS, THEME_ICONS } from './theme.js'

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
]

const query = ref('')
const filter = ref('all')
const dropping = ref(false)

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
    }
    if (!q) return true
    return /^\d+$/.test(q) ? String(s.number).startsWith(q) : s.title.toLowerCase().includes(q)
  })
})

const canClaim = (s) => s.status === 'free' || (s.status === 'submitted' && s.mine)

function statusText(s) {
  if (s.status === 'free') return 'Свободна'
  if (s.status === 'claimed') return s.mine ? 'У вас в работе' : `В работе: ${s.assignee}`
  return s.mine ? 'Сдана вами' : `Сдана: ${s.assignee}`
}

function readonlyReason(s) {
  if (s.status === 'free') return 'возьмите песню в работу, чтобы ставить аккорды'
  if (s.status === 'claimed') return `песню размечает ${s.assignee}`
  return s.mine ? 'песня сдана; чтобы поправить, возьмите её снова' : `песню сдал(а) ${s.assignee}`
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
  if (state.mode !== 'file') return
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
  const config = syncConfigFromUrl()
  if (config) startSync(config)
  else restoreDraft()
  window.addEventListener('keydown', onKey)
})
onUnmounted(() => window.removeEventListener('keydown', onKey))
</script>

<style>
body { margin: 0; }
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
.saved { font-size: 0.75rem; color: var(--text-secondary); min-width: 11rem; }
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
.notice { margin: 1rem; padding: 0.75rem; background: color-mix(in srgb, #16a34a 15%, var(--bg)); color: color-mix(in srgb, #16a34a 70%, var(--text)); border-radius: 0.375rem; cursor: pointer; }
.notice .close { float: right; }
</style>
