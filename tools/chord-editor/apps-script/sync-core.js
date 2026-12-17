/**
 * Синхронизация редактора аккордов через Google Таблицу — логика сервера.
 *
 * Файл двойного назначения: в Apps Script он вставляется как есть (там нет
 * модулей, функции глобальные), а в тестах и в мок-сервере подключается через
 * `require` — экспорт в конце файла срабатывает только там, где есть `module`.
 * Поэтому здесь нет ни Google API, ни `import`: только данные на входе и выходе.
 * Чтение и запись листов — `Code.gs`, локальный сервер для разработки —
 * `mock-server.mjs`.
 *
 * Единица работы — песня. Статусы:
 *   free      — свободна, взять может любой помощник
 *   claimed   — взята в работу (`assignee` — ключ помощника); править и сдавать может только он
 *   submitted — сдана (`assignee` — кто сдал); взять снова может любой помощник —
 *               автор доработать, другой исправить ошибку (решение пользователя)
 *
 * Каждая запись песни несёт `rev` — номер версии. Сдача указывает `rev`, с
 * которого человек начинал, и отклоняется, если строку успели изменить: чужая
 * работа не перезаписывается молча.
 *
 * Сдать можно только аккорды: текст без `{…}` обязан совпасть с текстом в
 * таблице. Редактор менять текст не даёт, но таблица — последний рубеж перед
 * мержем, и испорченная песня не должна в неё попасть.
 */

var SYNC_STATUSES = ['free', 'claimed', 'submitted']

/** Лимит ячейки Google Таблицы — 50 000 символов; запас на всякий случай. */
var SYNC_MAX_TEXT = 45000

/** Текст без разметки аккордов — как `ANY_RE` в lib/chordMarkup.js. */
function syncStripChords(text) {
  return String(text || '').replace(/\{[^}]*\}/g, '')
}

function syncError(code, error) {
  return { ok: false, code: code, error: error }
}

function syncFindHelper(db, key) {
  if (!key) return null
  for (var i = 0; i < db.helpers.length; i++) {
    if (db.helpers[i].key === key) return db.helpers[i]
  }
  return null
}

function syncFindSong(db, name) {
  for (var i = 0; i < db.songs.length; i++) {
    if (db.songs[i].name === name) return db.songs[i]
  }
  return null
}

function syncHelperName(db, key) {
  var helper = syncFindHelper(db, key)
  return helper ? helper.name : key ? '?' : ''
}

/** Песня для ответа: ключ исполнителя не раскрывается — только имя и «моя ли». */
function syncPublicSong(db, song, me, withText) {
  var out = {
    name: song.name,
    status: song.status,
    assignee: syncHelperName(db, song.assignee),
    mine: Boolean(me && song.assignee === me.key),
    rev: song.rev,
    updatedAt: song.updatedAt,
  }
  if (withText) out.text = song.text
  return out
}

/**
 * Обработка одного запроса.
 *
 * @param {{ songs: Array<{name, status, assignee, rev, updatedAt, text}>,
 *           helpers: Array<{key, name, role, active?: boolean}>,
 *           meta: { base?: string } }} db — мутируется на месте; `meta.base` —
 *   коммит, с которого песни залиты в таблицу (нужен мержу для переноса аккордов)
 * @param {{ action: string, key: string, name?: string, rev?: number,
 *           text?: string, songs?: Array<{name, text}> }} req
 * @param {string} now — время ISO, приходит снаружи ради тестов
 * @returns {{ response: object, changed: string[], metaChanged?: boolean }}
 *   `changed` — имена изменённых строк: обёртка перепишет только их
 */
function syncHandle(db, req, now) {
  var changed = []
  var me = syncFindHelper(db, req && req.key)
  if (!me) return { response: syncError('auth', 'Неизвестный ключ — попросите ссылку заново'), changed: changed }
  // Выключенный ключ (галочка active на листе users) — пауза, а не отзыв:
  // песни остаются за помощником, имя видно, включение возвращает всё как было
  if (me.active === false) {
    return { response: syncError('disabled', 'Доступ приостановлен — обратитесь к администратору. Черновик сохранён в этом браузере'), changed: changed }
  }
  var admin = me.role === 'admin'
  var action = req.action

  if (action === 'whoami') {
    return { response: { ok: true, name: me.name, role: me.role || 'helper' }, changed: changed }
  }

  if (action === 'list') {
    var withText = req.text !== false
    var list = db.songs.map(function (s) { return syncPublicSong(db, s, me, withText) })
    return { response: { ok: true, me: { name: me.name, role: me.role || 'helper' }, songs: list }, changed: changed }
  }

  if (action === 'seed' || action === 'export') {
    if (!admin) return { response: syncError('forbidden', 'Только для администратора'), changed: changed }
    if (action === 'export') {
      var submitted = db.songs
        .filter(function (s) { return s.status === 'submitted' })
        .map(function (s) { return syncPublicSong(db, s, me, true) })
      return { response: { ok: true, base: (db.meta && db.meta.base) || '', songs: submitted }, changed: changed }
    }
    var metaChanged = false
    // Коммит заливки записывается один раз — первой заливкой. Досылка новых
    // песен позже не должна сдвинуть точку сверки для уже залитых
    if (req.base && !(db.meta && db.meta.base)) {
      db.meta = db.meta || {}
      db.meta.base = String(req.base)
      metaChanged = true
    }
    var added = 0
    ;(req.songs || []).forEach(function (incoming) {
      if (!incoming || !/^\d{4}\.txt$/.test(incoming.name)) return
      if (syncFindSong(db, incoming.name)) return
      db.songs.push({ name: incoming.name, status: 'free', assignee: '', rev: 1, updatedAt: now, text: String(incoming.text) })
      changed.push(incoming.name)
      added++
    })
    return { response: { ok: true, added: added, total: db.songs.length, base: db.meta && db.meta.base }, changed: changed, metaChanged: metaChanged }
  }

  if (['claim', 'release', 'submit'].indexOf(action) === -1) {
    return { response: syncError('bad-action', 'Неизвестное действие: ' + action), changed: changed }
  }
  var song = syncFindSong(db, req.name)
  if (!song) return { response: syncError('not-found', 'Такой песни нет в таблице'), changed: changed }
  var owner = song.assignee === me.key

  if (action === 'claim') {
    if (song.status === 'claimed' && owner) {
      return { response: { ok: true, song: syncPublicSong(db, song, me, true) }, changed: changed }
    }
    // Сданную берёт любой — исправить чужую ошибку; размечаемую прямо сейчас — нет
    if (song.status === 'claimed') {
      return { response: syncError('taken', 'Песню уже взял(а) ' + syncHelperName(db, song.assignee)), changed: changed }
    }
    song.status = 'claimed'
    song.assignee = me.key
    song.rev += 1
    song.updatedAt = now
    changed.push(song.name)
    return { response: { ok: true, song: syncPublicSong(db, song, me, true) }, changed: changed }
  }

  if (action === 'release') {
    if (!owner && !admin) return { response: syncError('forbidden', 'Песня не у вас в работе'), changed: changed }
    if (song.status === 'free') return { response: { ok: true, song: syncPublicSong(db, song, me, false) }, changed: changed }
    song.status = 'free'
    song.assignee = ''
    song.rev += 1
    song.updatedAt = now
    changed.push(song.name)
    return { response: { ok: true, song: syncPublicSong(db, song, me, false) }, changed: changed }
  }

  if (action === 'submit') {
    if (song.status !== 'claimed' || !owner) {
      return { response: syncError('forbidden', 'Сдать можно только песню, взятую вами в работу'), changed: changed }
    }
    if (Number(req.rev) !== song.rev) {
      return { response: syncError('conflict', 'Песню изменили, пока вы работали — обновите список'), changed: changed }
    }
    if (typeof req.text === 'string' && req.text.length > SYNC_MAX_TEXT) {
      return { response: syncError('too-long', 'Текст песни слишком длинный для ячейки таблицы'), changed: changed }
    }
    if (typeof req.text !== 'string' || syncStripChords(req.text) !== syncStripChords(song.text)) {
      return { response: syncError('text-changed', 'Изменён текст песни, а не только аккорды — сдача отклонена'), changed: changed }
    }
    song.text = req.text
    song.status = 'submitted'
    song.rev += 1
    song.updatedAt = now
    changed.push(song.name)
    return { response: { ok: true, song: syncPublicSong(db, song, me, false) }, changed: changed }
  }

  return { response: syncError('bad-action', 'Неизвестное действие: ' + action), changed: changed }
}

/*
 * Меню «Помощники» в таблице (`Code.gs`): добавить, выдать ссылку заново,
 * отозвать. Решения — здесь, окна и листы — там.
 */

/** Имя без краевых и сдвоенных пробелов: «Анна » и «Анна» — один человек. */
function syncCleanName(name) {
  return String(name || '').replace(/\s+/g, ' ').trim()
}

/**
 * Строка нового помощника. Ключ приходит снаружи (в Apps Script —
 * `Utilities.getUuid`), чтобы функция оставалась проверяемой.
 *
 * Повтор имени — отказ: в списке песен помощник виден только по имени, и два
 * «Ивана» были бы неразличимы — чья песня, не понять.
 *
 * @returns {{ ok: true, helper: {key, name, role} } | { ok: false, code, error }}
 */
function syncNewHelper(helpers, name, key) {
  var clean = syncCleanName(name)
  if (!clean) return syncError('empty-name', 'Введите имя помощника')
  if (!key || String(key).length < 32) return syncError('weak-key', 'Ключ слишком короткий')
  for (var i = 0; i < helpers.length; i++) {
    if (syncCleanName(helpers[i].name).toLowerCase() === clean.toLowerCase()) {
      return syncError('duplicate-name', 'Помощник «' + clean + '» уже есть — выдайте его ссылку заново или выберите другое имя')
    }
    if (helpers[i].key === key) return syncError('duplicate-key', 'Совпал ключ — повторите')
  }
  return { ok: true, helper: { key: String(key), name: clean, role: 'helper', active: true } }
}

/** Адрес развёрнутого веб-приложения Apps Script — то, что вставляют в `?sync=`. */
function syncIsExecUrl(url) {
  return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(String(url || '').trim())
}

/** Ссылка, по которой помощник открывает редактор: адрес редактора + `sync` + `key`. */
function syncHelperLink(editorUrl, execUrl, key) {
  var base = String(editorUrl || '').trim().replace(/[?#].*$/, '')
  return base + '?sync=' + encodeURIComponent(String(execUrl).trim()) + '&key=' + encodeURIComponent(key)
}

/**
 * Отзыв доступа: удаляет помощника и освобождает взятые им песни — иначе
 * они остались бы «в работе» у человека, который больше не придёт.
 *
 * Сданные песни не трогаются: работа сделана, её заберёт `songs:sheet-pull`.
 *
 * @returns {{ ok: true, name, freed: string[] } | { ok: false, code, error }}
 *   `freed` — имена изменённых строк песен, их надо переписать в лист
 */
function syncRevokeHelper(db, key, now) {
  var helper = syncFindHelper(db, key)
  if (!helper) return syncError('not-found', 'Помощник с таким ключом не найден')
  var freed = []
  db.songs.forEach(function (song) {
    if (song.assignee !== key || song.status !== 'claimed') return
    song.status = 'free'
    song.assignee = ''
    song.rev += 1
    song.updatedAt = now
    freed.push(song.name)
  })
  db.helpers = db.helpers.filter(function (h) { return h.key !== key })
  return { ok: true, name: helper.name, freed: freed }
}

/**
 * Вернуть песню в свободные (меню администратора): сбросить статус и
 * исполнителя, по желанию снять аккорды — например, убрать пробную сдачу,
 * чтобы `songs:sheet-pull` её больше не забирал.
 *
 * `rev` растёт, если строка изменилась: у помощника с открытой песней сдача
 * будет отклонена, а не затрёт сброс.
 *
 * @returns {{ ok: true, changed: boolean, was: string, stripped: boolean } | { ok: false, code, error }}
 */
function syncFreeSong(db, name, stripChords, now) {
  var song = syncFindSong(db, name)
  if (!song) return syncError('not-found', 'Такой песни нет в таблице')
  var was = song.status
  var text = stripChords ? syncStripChords(song.text) : song.text
  var stripped = text !== song.text
  if (song.status === 'free' && !song.assignee && !stripped) {
    return { ok: true, changed: false, was: was, stripped: false }
  }
  song.status = 'free'
  song.assignee = ''
  song.text = text
  song.rev += 1
  song.updatedAt = now
  return { ok: true, changed: true, was: was, stripped: stripped }
}

if (typeof module !== 'undefined') {
  module.exports = {
    syncHandle: syncHandle,
    syncStripChords: syncStripChords,
    SYNC_STATUSES: SYNC_STATUSES,
    syncCleanName: syncCleanName,
    syncNewHelper: syncNewHelper,
    syncIsExecUrl: syncIsExecUrl,
    syncHelperLink: syncHelperLink,
    syncRevokeHelper: syncRevokeHelper,
    syncFreeSong: syncFreeSong,
  }
}
