/**
 * Состояние редактора: песни, текущая песня, отмена/возврат, черновик и —
 * в режиме синхронизации — статусы песен в Google Таблице.
 *
 * Песня хранится строкой файла с разметкой аккордов — той же, что уходит в
 * экспорт или в таблицу. Модель (`lib/chordEditModel.js`) строится из строки
 * при показе, и каждая правка — это новая строка: отмена тогда просто прежняя
 * строка, а черновик и экспорт ничего не пересобирают.
 *
 * Два режима:
 *   file — песни из файла (бандла), результат — файл для отправки;
 *   sync — песни из таблицы; править можно только взятую в работу песню,
 *          результат сдаётся в таблицу по одной песне.
 */
import { reactive, computed, markRaw } from 'vue'
import { parseBundle, serializeBundle, hasChordMarkup, bundleNotation } from '../../../lib/songsBundle.js'
import { textToGerman } from '../../../lib/chordNotation.js'
import { loadDraft, saveDraft, clearDraft, FILE_DRAFT } from './persist.js'
import { staleReason, staleDraftNotice } from './draftNotice.js'
import { syncCall } from './sync.js'
import { inSongbook, loadSongbookIndex, songbookUrlFromUrl } from './songbook.js'

const TITLE_RE = /^#(\d+)\s+(.*)$/
const HISTORY_LIMIT = 200
const REFRESH_MS = 60_000

export const state = reactive({
  mode: 'file',
  /** Файловый режим: исходный текст бандла — для черновика и шапки экспорта. */
  bundleRaw: '',
  header: null,
  /** { name, number, title, original, text, hasChords, status?, assignee?, mine?, rev? } */
  songs: [],
  currentName: null,
  error: '',
  /** Сообщение над листом: { kind: 'success' | 'warning', text } или null. */
  notice: null,
  /** name → { undo: string[], redo: string[] } */
  history: {},
  savedAt: null,
  /** Режим синхронизации: { url, key, me: { name, role }, busy, refreshedAt } */
  sync: null,
  /**
   * Опубликованный песенник: Map «номер → разметка» (songbook.js) или null,
   * пока не загружен или не загрузился — тогда меток «в песеннике» нет.
   */
  songbook: null,
})

export const currentSong = computed(() => state.songs.find((s) => s.name === state.currentName) || null)

/** Можно ли править песню: в синхронизации — только свою, взятую в работу. */
export function canEdit(song) {
  if (!song) return false
  return state.mode === 'file' || (song.mine && song.status === 'claimed')
}

export const stats = computed(() => ({
  total: state.songs.length,
  withChords: state.songs.filter((s) => s.hasChords).length,
  edited: state.songs.filter((s) => s.text !== s.original).length,
  mine: state.songs.filter((s) => s.mine && s.status === 'claimed').length,
  submitted: state.songs.filter((s) => s.status === 'submitted').length,
  published: state.songs.filter((s) => published(s)).length,
}))

/**
 * Сданная песня уже в песеннике: true / false («ждёт выгрузки»); null — не
 * сдана или песенник не загружен. Сверяется сданный текст (`original`), а не
 * правки в редакторе.
 */
export function published(song) {
  if (song?.status !== 'submitted') return null
  return inSongbook(state.songbook, song.number, song.original)
}

function titleOf(text) {
  const m = text.split('\n', 1)[0].match(TITLE_RE)
  return m ? { number: Number(m[1]), title: m[2].trim() } : { number: 0, title: '' }
}

function toSong({ name, text }) {
  const { number, title } = titleOf(text)
  return { name, number, title: title || name, original: text, text, hasChords: hasChordMarkup(text) }
}

function setText(song, text) {
  song.text = text
  song.hasChords = hasChordMarkup(text)
}

// ---------------------------------------------------------------------------
// Черновик
// ---------------------------------------------------------------------------

const draftKey = () => (state.mode === 'sync' ? `sync:${state.sync.url}:${state.sync.key}` : FILE_DRAFT)

let saveTimer = null

async function saveNow() {
  clearTimeout(saveTimer)
  saveTimer = null
  const edits = {}
  for (const song of state.songs) {
    if (song.text === song.original) continue
    // В синхронизации правка привязана к версии строки: если песню изменили в
    // таблице, черновик к ней больше не относится
    edits[song.name] = state.mode === 'sync' ? { text: song.text, rev: song.rev } : song.text
  }
  const draft = state.mode === 'sync' ? { edits } : { bundle: state.bundleRaw, edits }
  try {
    await saveDraft(draft, draftKey())
    state.savedAt = new Date()
  } catch (e) {
    state.error = `Черновик не сохранён: ${e.message}`
  }
}

function scheduleSave() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(saveNow, 300)
}

// Отложенное сохранение не должно терять последнюю правку, если вкладку
// закрыли в эти 300 мс: при уходе со страницы пишем сразу
if (typeof window !== 'undefined') {
  const flush = () => { if (saveTimer) saveNow() }
  window.addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush() })
}

/** Сохранить черновик — после загрузки нового файла. */
export function persistNow() {
  scheduleSave()
}

// ---------------------------------------------------------------------------
// Файловый режим
// ---------------------------------------------------------------------------

/**
 * Загружает бандл. Правки из черновика применяются, только если черновик
 * сделан с этого же бандла: иначе номера песен совпадут, а тексты — нет.
 */
export function loadBundle(raw, edits = {}) {
  const parsed = parseBundle(raw)
  if (!parsed.ok) {
    state.error = parsed.error
    return false
  }
  state.mode = 'file'
  state.error = ''
  state.bundleRaw = raw
  state.header = parsed.header
  // Редактор пишет по-немецки (B — си-бемоль, H — си). Разметка, взятая из
  // файлов песен как есть, — английская, её переводим при открытии
  const german = bundleNotation(parsed.header) === 'en'
    ? parsed.songs.map((song) => ({ ...song, text: textToGerman(song.text) }))
    : parsed.songs
  state.songs = german.map(toSong)
  for (const song of state.songs) {
    if (typeof edits[song.name] === 'string') setText(song, edits[song.name])
  }
  state.history = {}
  state.currentName = state.songs[0]?.name ?? null
  return true
}

/** Восстановление черновика файлового режима при открытии страницы. */
export async function restoreDraft() {
  try {
    const draft = await loadDraft(FILE_DRAFT)
    if (draft?.bundle) loadBundle(draft.bundle, draft.edits || {})
  } catch (e) {
    state.error = `Черновик не прочитан: ${e.message}`
  }
}

/** Файл для отправки обратно: тот же формат, шапка исходного бандла. */
export function exportBundle() {
  const { base, songsVersion, chords, dirty } = state.header || {}
  return serializeBundle(
    state.songs.map(({ name, text }) => ({ name, text })),
    { base, songsVersion: songsVersion ?? undefined, chords, notation: 'de', dirty },
  )
}

export async function resetAll() {
  await clearDraft(FILE_DRAFT)
  Object.assign(state, { bundleRaw: '', header: null, songs: [], currentName: null, history: {}, savedAt: null })
}

// ---------------------------------------------------------------------------
// Правка, отмена
// ---------------------------------------------------------------------------

/**
 * @param {string} [group] правки с одной меткой подряд — один шаг «Отменить»:
 *   всплывашка применяет аккорд на каждую букву, и отмена по букве была бы
 *   мучением. Отменяется к тексту до первой правки группы
 */
export function setSongText(name, text, group) {
  const song = state.songs.find((s) => s.name === name)
  if (!song || song.text === text || !canEdit(song)) return
  const h = (state.history[name] ||= { undo: [], redo: [] })
  if (!group || h.group !== group) {
    h.undo.push(song.text)
    if (h.undo.length > HISTORY_LIMIT) h.undo.shift()
  }
  h.group = group || null
  h.redo = []
  setText(song, text)
  scheduleSave()
}

function step(from, to) {
  const song = currentSong.value
  const h = song && state.history[song.name]
  if (!h || !h[from].length || !canEdit(song)) return
  h[to].push(song.text)
  h.group = null
  setText(song, h[from].pop())
  scheduleSave()
}

export const undo = () => step('undo', 'redo')
export const redo = () => step('redo', 'undo')
export const canUndo = computed(() => Boolean(state.history[state.currentName]?.undo.length))
export const canRedo = computed(() => Boolean(state.history[state.currentName]?.redo.length))

// ---------------------------------------------------------------------------
// Синхронизация с таблицей
// ---------------------------------------------------------------------------

/** Статусы из ответа сервера — в песню; текст — только если своих правок нет. */
function applyRemote(song, remote) {
  song.status = remote.status
  song.assignee = remote.assignee
  song.mine = remote.mine
  song.rev = remote.rev
  if (typeof remote.text === 'string' && remote.text !== song.original) {
    const untouched = song.text === song.original
    song.original = remote.text
    if (untouched) setText(song, remote.text)
  }
}

async function withBusy(fn) {
  state.sync.busy = true
  state.error = ''
  try {
    return await fn()
  } catch (e) {
    state.error = e.message
    return null
  } finally {
    state.sync.busy = false
  }
}

let refreshTimer = null

/**
 * Вход в режим синхронизации: песни и статусы из таблицы, затем черновик —
 * только для своих взятых песен с той же версией строки.
 */
export async function startSync(config) {
  state.mode = 'sync'
  state.sync = { ...config, me: null, busy: false, refreshedAt: null }
  // Параллельно со списком и без ожидания: песенник — 3 МБ, а метки не
  // нужны, чтобы начать работу. markRaw — 1500 строк незачем делать реактивными
  loadSongbookIndex(songbookUrlFromUrl(location.search)).then((index) => {
    state.songbook = index ? markRaw(index) : null
  })
  await withBusy(async () => {
    const data = await syncCall(config, 'list')
    state.sync.me = data.me
    state.songs = data.songs.map((remote) => {
      const song = toSong({ name: remote.name, text: remote.text })
      applyRemote(song, remote)
      return song
    })
    state.sync.refreshedAt = new Date()
    state.currentName = state.songs.find((s) => s.mine && s.status === 'claimed')?.name ?? state.songs[0]?.name ?? null

    const draft = await loadDraft(draftKey()).catch(() => null)
    const stale = []
    for (const [name, edit] of Object.entries(draft?.edits || {})) {
      const song = state.songs.find((s) => s.name === name)
      const reason = staleReason(song, edit)
      if (!reason) setText(song, edit.text)
      else stale.push({ name, song, reason })
    }
    if (stale.length) {
      state.notice = { kind: 'warning', text: staleDraftNotice(stale) }
      // Неподставленное из черновика убрать: иначе то же предупреждение
      // повторялось бы при каждом открытии, а подставить его уже некуда
      scheduleSave()
    }
  })
  clearInterval(refreshTimer)
  refreshTimer = setInterval(refreshStatuses, REFRESH_MS)
}

/** Лёгкое обновление: статусы без текстов — видно, кто что взял. */
export async function refreshStatuses() {
  if (state.mode !== 'sync' || state.sync.busy) return
  try {
    const data = await syncCall(state.sync, 'list', { text: false })
    const byName = new Map(data.songs.map((s) => [s.name, s]))
    for (const song of state.songs) {
      const remote = byName.get(song.name)
      if (remote) applyRemote(song, remote)
    }
    state.sync.refreshedAt = new Date()
  } catch {
    // Фоновое обновление молчит: ошибка всплывёт при следующем действии
  }
}

export async function claimSong(name) {
  const song = state.songs.find((s) => s.name === name)
  await withBusy(async () => {
    const data = await syncCall(state.sync, 'claim', { name })
    applyRemote(song, data.song)
  })
}

export async function releaseSong(name) {
  const song = state.songs.find((s) => s.name === name)
  if (song.text !== song.original && !confirm('Освободить песню? Неотправленные аккорды этой песни пропадут.')) return
  await withBusy(async () => {
    const data = await syncCall(state.sync, 'release', { name })
    applyRemote(song, data.song)
    setText(song, song.original)
    delete state.history[name]
    scheduleSave()
  })
}

export async function submitSong(name) {
  const song = state.songs.find((s) => s.name === name)
  await withBusy(async () => {
    const data = await syncCall(state.sync, 'submit', { name, rev: song.rev, text: song.text })
    song.original = song.text
    applyRemote(song, data.song)
    delete state.history[name]
    state.notice = { kind: 'success', text: `Песня ${song.number} сдана` }
    scheduleSave()
  })
}
