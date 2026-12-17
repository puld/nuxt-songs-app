/**
 * Google Apps Script: веб-приложение синхронизации редактора аккордов.
 *
 * Вставляется в таблицу вместе с `sync-core.js` (Расширения → Apps Script),
 * инструкция — tools/chord-editor/SYNC.md. Здесь только чтение и запись
 * листов; решения принимает `syncHandle` из sync-core.js.
 *
 * Листы:
 *   songs   — name | status | assignee | rev | updatedAt | text | Помощник (создаётся сам;
 *             «Помощник» — формула: имя по ключу из assignee, скрипт её не пишет и не читает)
 *   users   — key | name | role | link | active (меню «Помощники»; role = helper или admin;
 *             link — ячейка-ссылка «Открыть как …», для чтения не используется;
 *             active — галочка: снята = доступ приостановлен, пустая = включён)
 *
 * Запросы — POST с телом JSON и Content-Type text/plain: такой запрос браузер
 * шлёт без предварительного OPTIONS, на который Apps Script ответить не умеет.
 */

var SONGS_SHEET = 'songs'
var HELPERS_SHEET = 'users'
/** Прежнее имя листа: onOpen переименует его в `users`, а до тех пор он читается как есть. */
var LEGACY_HELPERS_SHEET = 'helpers'
var SONG_COLUMNS = 6
var READ_ONLY_ACTIONS = ['whoami', 'list', 'export']
var HELPERS_COLUMNS = 5

/**
 * Имя помощника по ключу — одна формула на всю колонку G. ARRAY_CONSTRAIN
 * обрезает результат числом песен: голая ARRAYFORMULA заполнила бы пустыми
 * строками лист до конца, и getLastRow() считал бы их содержимым — новые
 * песни уехали бы вниз. Синтаксис формулы — английский: setFormula его ждёт
 * независимо от языка таблицы.
 */
var ASSIGNEE_NAME_FORMULA =
  '=ARRAY_CONSTRAIN(ARRAYFORMULA(IF(C2:C="", "", IFERROR(VLOOKUP(C2:C, ' + HELPERS_SHEET +
  '!A:B, 2, FALSE), "(отозван)"))), COUNTA(A2:A), 1)'

function doGet(e) {
  return syncRespond(syncParse(e && e.parameter && e.parameter.q))
}

function doPost(e) {
  return syncRespond(syncParse(e && e.postData && e.postData.contents))
}

function syncParse(raw) {
  try {
    return JSON.parse(raw || '{}')
  } catch (err) {
    return null
  }
}

function syncRespond(req) {
  var out
  if (!req || !req.action) {
    out = { ok: false, code: 'bad-request', error: 'Пустой или испорченный запрос' }
  } else {
    // Чтения идут без блокировки: их много (обновление списка), а писать
    // одновременно двоим нельзя — иначе вторая запись затрёт первую
    var writes = READ_ONLY_ACTIONS.indexOf(req.action) === -1
    var lock = LockService.getScriptLock()
    if (writes) lock.waitLock(20000)
    try {
      var store = syncLoad()
      var result = syncHandle(store.db, req, new Date().toISOString())
      if (writes) syncSave(store, result)
      out = result.response
    } catch (err) {
      out = { ok: false, code: 'server', error: String(err && err.message || err) }
    } finally {
      if (writes) lock.releaseLock()
    }
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON)
}

function syncSongsSheet(ss) {
  var sheet = ss.getSheetByName(SONGS_SHEET)
  if (sheet) return sheet
  sheet = ss.insertSheet(SONGS_SHEET)
  sheet.getRange(1, 1, 1, SONG_COLUMNS).setValues([['name', 'status', 'assignee', 'rev', 'updatedAt', 'text']])
  // Текстовый формат колонок: иначе таблица превратит «0003.txt» и время ISO
  // в свои типы, а текст песни, начавшийся с «=», — в формулу
  sheet.getRange('A:C').setNumberFormat('@')
  sheet.getRange('E:F').setNumberFormat('@')
  sheet.setFrozenRows(1)
  syncSongsLayout(sheet)
  return sheet
}

/** Колонка «Помощник» — заводится и на уже залитом листе (из onOpen). */
function syncSongsLayout(sheet) {
  if (!String(sheet.getRange(1, 7).getValue()).trim()) sheet.getRange(1, 7).setValue('Помощник')
  if (sheet.getRange(2, 7).getFormula() !== ASSIGNEE_NAME_FORMULA) sheet.getRange(2, 7).setFormula(ASSIGNEE_NAME_FORMULA)
}

function syncLoad() {
  var ss = SpreadsheetApp.getActiveSpreadsheet()
  var sheet = syncSongsSheet(ss)
  var last = sheet.getLastRow()
  var values = last > 1 ? sheet.getRange(2, 1, last - 1, SONG_COLUMNS).getValues() : []
  var songs = values.map(function (r, i) {
    return {
      name: String(r[0]),
      status: String(r[1] || 'free'),
      assignee: String(r[2] || ''),
      rev: Number(r[3]) || 1,
      updatedAt: r[4] instanceof Date ? r[4].toISOString() : String(r[4] || ''),
      text: String(r[5]),
      _row: i + 2,
    }
  }).filter(function (song) {
    // Строка без имени песни — не песня (пустая строка, чужая правка листа)
    return song.name.trim() !== ''
  })

  var helpers = syncReadHelpers(syncUsersSheet(ss))
  var base = PropertiesService.getScriptProperties().getProperty('base') || ''
  return { sheet: sheet, db: { songs: songs, helpers: helpers, meta: { base: base } } }
}

function syncRow(song) {
  return [song.name, song.status, song.assignee, song.rev, song.updatedAt, song.text]
}

function syncSave(store, result) {
  if (result.metaChanged) {
    PropertiesService.getScriptProperties().setProperty('base', store.db.meta.base || '')
  }
  if (!result.changed.length) return
  var changed = {}
  result.changed.forEach(function (name) { changed[name] = true })

  var added = []
  store.db.songs.forEach(function (song) {
    if (!changed[song.name]) return
    if (song._row) store.sheet.getRange(song._row, 1, 1, SONG_COLUMNS).setValues([syncRow(song)])
    else added.push(syncRow(song))
  })
  // Новые строки (заливка) — одной записью: полторы тысячи построчных
  // вызовов не уложились бы в лимит времени выполнения
  if (added.length) {
    store.sheet.getRange(store.sheet.getLastRow() + 1, 1, added.length, SONG_COLUMNS).setValues(added)
  }
}

/**
 * Лист помощников — `users`, а пока таблицу не открывали после переименования,
 * старый `helpers`: веб-приложение работает и без визита администратора.
 */
function syncUsersSheet(ss) {
  return ss.getSheetByName(HELPERS_SHEET) || ss.getSheetByName(LEGACY_HELPERS_SHEET)
}

function syncReadHelpers(sheet) {
  if (!sheet || sheet.getLastRow() < 2) return []
  var columns = Math.min(HELPERS_COLUMNS, sheet.getMaxColumns())
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, columns).getValues()
    .map(function (r, i) {
      return {
        key: String(r[0]).trim(),
        name: String(r[1]).trim(),
        role: String(r[2] || 'helper').trim(),
        // Только явно снятая галочка выключает: пустая ячейка — строка из
        // листа, заведённого до появления колонки
        active: r[4] !== false,
        _row: i + 2,
      }
    })
    .filter(function (h) { return h.key })
}

/* ---------------- Меню «Помощники» ----------------
 * Видно только тем, кому открыта сама таблица, — то есть администратору.
 * Веб-приложение помощников не получает отсюда ни одного нового действия.
 */

var EDITOR_URL = 'https://puld.github.io/songs-chord-editor/'

function onOpen() {
  // Колонки «Помощник» и active на листах, заведённых раньше них. Ошибка
  // здесь не должна оставить таблицу без меню
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet()
    // Переименование — до колонки «Помощник»: формулу со ссылкой на
    // старое имя листа таблица при переименовании поправит сама
    if (syncUsersSheet(ss)) helpersSheet(ss)
    var songs = ss.getSheetByName(SONGS_SHEET)
    if (songs) syncSongsLayout(songs)
  } catch (err) {
    console.error(err)
  }
  SpreadsheetApp.getUi().createMenu('Помощники')
    .addItem('Добавить помощника…', 'helpersAdd')
    .addItem('Ссылка для выделенного помощника', 'helpersShowLink')
    .addItem('Отозвать доступ выделенного помощника', 'helpersRevoke')
    .addItem('Вернуть выделенную песню в свободные', 'helpersFreeSong')
    .addSeparator()
    .addItem('Обновить ссылки в таблице', 'helpersRefreshLinks')
    .addItem('Сменить адрес веб-приложения…', 'helpersResetExecUrl')
    .addToUi()
}

function helpersSheet(ss) {
  var sheet = ss.getSheetByName(HELPERS_SHEET)
  if (!sheet) {
    sheet = ss.getSheetByName(LEGACY_HELPERS_SHEET)
    if (sheet) sheet.setName(HELPERS_SHEET)
    else sheet = ss.insertSheet(HELPERS_SHEET)
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HELPERS_COLUMNS).setValues([['key', 'name', 'role', 'link', 'active']])
    sheet.setFrozenRows(1)
  } else {
    if (!String(sheet.getRange(1, 4).getValue()).trim()) sheet.getRange(1, 4).setValue('link')
    if (!String(sheet.getRange(1, 5).getValue()).trim()) sheet.getRange(1, 5).setValue('active')
  }
  helpersCheckboxes(sheet)
  // Текстовый формат: ключ из цифр и «e» таблица прочла бы как число
  sheet.getRange('A:C').setNumberFormat('@')
  return sheet
}

/**
 * Галочки active у всех строк с ключом. Пустая ячейка сначала получает
 * true: галочка поверх пустоты показалась бы снятой, а пустота значит
 * «включён» — иначе появление колонки молча выключило бы всех.
 */
function helpersCheckboxes(sheet) {
  var last = sheet.getLastRow()
  if (last < 2) return
  var range = sheet.getRange(2, 1, last - 1, HELPERS_COLUMNS)
  var values = range.getValues()
  values.forEach(function (r, i) {
    if (String(r[0]).trim() && r[4] === '') sheet.getRange(i + 2, 5).setValue(true)
  })
  sheet.getRange(2, 5, last - 1, 1).insertCheckboxes()
}

/**
 * Адрес …/exec спрашивается один раз и хранится в свойствах скрипта:
 * определить его изнутри скрипта надёжно нельзя — у проекта бывает несколько
 * развёртываний, а в репозиторий адрес не кладём.
 */
function helpersExecUrl(ui) {
  var props = PropertiesService.getScriptProperties()
  var url = props.getProperty('execUrl')
  if (syncIsExecUrl(url)) return url
  var answer = ui.prompt('Адрес веб-приложения',
    'Вставьте адрес развёртывания вида https://script.google.com/macros/s/…/exec\n' +
    '(Начать развертывание → Управление развертываниями → URL веб-приложения)',
    ui.ButtonSet.OK_CANCEL)
  if (answer.getSelectedButton() !== ui.Button.OK) return ''
  url = answer.getResponseText().trim()
  if (!syncIsExecUrl(url)) {
    ui.alert('Это не адрес веб-приложения: он должен заканчиваться на /exec')
    return ''
  }
  props.setProperty('execUrl', url)
  return url
}

function helpersResetExecUrl() {
  PropertiesService.getScriptProperties().deleteProperty('execUrl')
  // Старые ссылки в колонке link вели на прежний адрес — пересобираем сразу
  if (helpersExecUrl(SpreadsheetApp.getUi())) helpersRefreshLinks()
}

/**
 * Ячейка-ссылка «Открыть как <имя>»: клик открывает редактор от лица
 * помощника — удобно проверить, что видит он, или скопировать ссылку
 * (правый клик → «Копировать ссылку»).
 */
function helpersWriteLink(sheet, row, name, link) {
  var cell = SpreadsheetApp.newRichTextValue().setText('Открыть как ' + name).setLinkUrl(link).build()
  sheet.getRange(row, 4).setRichTextValue(cell)
}

function helpersRefreshLinks() {
  var ui = SpreadsheetApp.getUi()
  var execUrl = helpersExecUrl(ui)
  if (!execUrl) return
  var sheet = helpersSheet(SpreadsheetApp.getActiveSpreadsheet())
  var helpers = syncReadHelpers(sheet)
  helpers.forEach(function (h) { helpersWriteLink(sheet, h._row, h.name, syncHelperLink(EDITOR_URL, execUrl, h.key)) })
  ui.alert('Ссылки обновлены: ' + helpers.length)
}

/** Окно со ссылкой и ключом: текст выделяется кликом, есть кнопка «Скопировать». */
function helpersShowDialog(title, name, link, key) {
  var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;') }
  var html =
    '<div style="font:14px sans-serif">' +
    '<p>Ссылка для <b>' + esc(name) + '</b> — отправьте её лично, по ней открывается редактор:</p>' +
    '<textarea id="l" readonly style="width:100%;height:90px" onclick="this.select()">' + esc(link) + '</textarea>' +
    '<p><button onclick="var t=document.getElementById(\'l\');t.select();navigator.clipboard.writeText(t.value).then(function(){document.getElementById(\'s\').textContent=\'Скопировано\'})">Скопировать</button> <span id="s"></span></p>' +
    '<p style="color:#666">Ключ (нужен только администратору для songs:sheet-push/pull):<br>' +
    '<code style="word-break:break-all">' + esc(key) + '</code></p></div>'
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(560).setHeight(320), title)
}

function helpersAdd() {
  var ui = SpreadsheetApp.getUi()
  var execUrl = helpersExecUrl(ui)
  if (!execUrl) return
  var answer = ui.prompt('Добавить помощника', 'Имя (его увидят остальные рядом с песнями в работе):', ui.ButtonSet.OK_CANCEL)
  if (answer.getSelectedButton() !== ui.Button.OK) return

  var key = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '')
  var lock = LockService.getScriptLock()
  lock.waitLock(20000)
  var result
  try {
    var sheet = helpersSheet(SpreadsheetApp.getActiveSpreadsheet())
    result = syncNewHelper(syncReadHelpers(sheet), answer.getResponseText(), key)
    if (result.ok) {
      var h = result.helper
      var row = sheet.getLastRow() + 1
      sheet.getRange(row, 1, 1, 3).setValues([[h.key, h.name, h.role]])
      helpersWriteLink(sheet, row, h.name, syncHelperLink(EDITOR_URL, execUrl, key))
      sheet.getRange(row, 5).setValue(true)
      sheet.getRange(row, 5).insertCheckboxes()
    }
  } finally {
    lock.releaseLock()
  }
  if (!result.ok) return ui.alert(result.error)
  helpersShowDialog('Помощник добавлен', result.helper.name, syncHelperLink(EDITOR_URL, execUrl, key), key)
}

/** Помощник в выделенной строке листа helpers — или null с объяснением. */
function helpersSelected(ui) {
  var ss = SpreadsheetApp.getActiveSpreadsheet()
  var sheet = ss.getActiveSheet()
  var row = sheet.getActiveRange() ? sheet.getActiveRange().getRow() : 0
  if ((sheet.getName() !== HELPERS_SHEET && sheet.getName() !== LEGACY_HELPERS_SHEET) || row < 2) {
    ui.alert('Выделите строку помощника на листе «' + HELPERS_SHEET + '»')
    return null
  }
  var key = String(sheet.getRange(row, 1).getValue()).trim()
  if (!key) {
    ui.alert('В выделенной строке нет ключа')
    return null
  }
  return { key: key, name: String(sheet.getRange(row, 2).getValue()).trim() }
}

function helpersShowLink() {
  var ui = SpreadsheetApp.getUi()
  var picked = helpersSelected(ui)
  if (!picked) return
  var execUrl = helpersExecUrl(ui)
  if (!execUrl) return
  helpersShowDialog('Ссылка помощника', picked.name, syncHelperLink(EDITOR_URL, execUrl, picked.key), picked.key)
}

function helpersRevoke() {
  var ui = SpreadsheetApp.getUi()
  var picked = helpersSelected(ui)
  if (!picked) return
  var sure = ui.alert('Отозвать доступ',
    'Отозвать доступ у «' + picked.name + '»? Его ссылка перестанет работать, взятые песни освободятся, сданные останутся.',
    ui.ButtonSet.YES_NO)
  if (sure !== ui.Button.YES) return

  var lock = LockService.getScriptLock()
  lock.waitLock(20000)
  var result
  try {
    var store = syncLoad()
    result = syncRevokeHelper(store.db, picked.key, new Date().toISOString())
    if (result.ok) {
      syncSave(store, { changed: result.freed })
      // Строка ищется по ключу заново, под блокировкой: пока висело
      // подтверждение, строки могли сдвинуться
      var sheet = syncUsersSheet(SpreadsheetApp.getActiveSpreadsheet())
      var rows = syncReadHelpers(sheet).filter(function (h) { return h.key === picked.key })
      rows.reverse().forEach(function (h) { sheet.deleteRow(h._row) })
    }
  } finally {
    lock.releaseLock()
  }
  if (!result.ok) return ui.alert(result.error)
  ui.alert('Доступ отозван у «' + result.name + '». Освобождено песен: ' + result.freed.length)
}

function helpersFreeSong() {
  var ui = SpreadsheetApp.getUi()
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet()
  var row = sheet.getActiveRange() ? sheet.getActiveRange().getRow() : 0
  if (sheet.getName() !== SONGS_SHEET || row < 2) return ui.alert('Выделите строку песни на листе «' + SONGS_SHEET + '»')
  var name = String(sheet.getRange(row, 1).getValue()).trim()
  if (!name) return ui.alert('В выделенной строке нет песни')

  var answer = ui.alert('Вернуть «' + name + '» в свободные',
    'Снять с песни и аккорды?\n\nДа — вернуть в свободные и снять аккорды\nНет — вернуть в свободные, аккорды оставить\nОтмена — ничего не делать',
    ui.ButtonSet.YES_NO_CANCEL)
  if (answer !== ui.Button.YES && answer !== ui.Button.NO) return

  var lock = LockService.getScriptLock()
  lock.waitLock(20000)
  var result
  try {
    var store = syncLoad()
    result = syncFreeSong(store.db, name, answer === ui.Button.YES, new Date().toISOString())
    if (result.ok && result.changed) syncSave(store, { changed: [name] })
  } finally {
    lock.releaseLock()
  }
  if (!result.ok) return ui.alert(result.error)
  ui.alert(result.changed
    ? '«' + name + '» свободна' + (result.stripped ? ', аккорды сняты' : '')
    : '«' + name + '» и так свободна, аккордов нет')
}
