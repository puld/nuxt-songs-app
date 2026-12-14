/**
 * Черновик редактора в IndexedDB: исходный бандл и правленые песни.
 *
 * Не localStorage: бандл — полтора мегабайта текста, в UTF-16 это треть
 * лимита localStorage, и второй загруженный файл упёрся бы в квоту.
 *
 * Сохраняется после каждой правки: работа идёт часами, и закрытая по ошибке
 * вкладка не должна стоить ни одного поставленного аккорда.
 */
const DB_NAME = 'chord-editor'
const STORE = 'state'
/** Черновик файлового режима; у синхронизации — свой ключ на каждую таблицу. */
export const FILE_DRAFT = 'current'

function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function run(mode, fn) {
  const db = await open()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const request = fn(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(request?.result)
      tx.onerror = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

export const loadDraft = (key = FILE_DRAFT) => run('readonly', (store) => store.get(key))

export const saveDraft = (draft, key = FILE_DRAFT) => run('readwrite', (store) => store.put(draft, key))

export const clearDraft = (key = FILE_DRAFT) => run('readwrite', (store) => store.delete(key))
