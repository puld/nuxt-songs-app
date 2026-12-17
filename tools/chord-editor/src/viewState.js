/**
 * Что видно на экране редактора — открытая песня, фильтр и поиск в списке —
 * хранится во фрагменте адреса (`#song=0005.txt&filter=mine&q=…`).
 *
 * Фрагмент, а не localStorage: у каждой вкладки своё, и перезагрузка
 * возвращает ровно эту вкладку, а не то, что последней записала соседняя.
 * Часть `?sync=…&key=…` с ключом помощника не трогается, а фрагмент на сервер
 * не уходит.
 */

const SONG_RE = /^\d{4}\.txt$/

/**
 * @param {string} hash — `location.hash`
 * @param {string[]} filters — допустимые фильтры текущего режима; первый — умолчание
 * @returns {{ song: string|null, filter: string, query: string }}
 */
export function parseViewHash(hash, filters) {
  const params = new URLSearchParams(String(hash || '').replace(/^#/, ''))
  const song = params.get('song')
  const filter = params.get('filter')
  return {
    song: song && SONG_RE.test(song) ? song : null,
    filter: filter && filters.includes(filter) ? filter : filters[0],
    query: params.get('q') || '',
  }
}

/**
 * Фрагмент для адреса; умолчания не пишутся, пустое состояние — пустая строка.
 * @param {{ song: string|null, filter: string, query: string }} view
 */
export function viewHash({ song, filter, query }) {
  const params = new URLSearchParams()
  if (song) params.set('song', song)
  if (filter && filter !== 'all') params.set('filter', filter)
  if (query && query.trim()) params.set('q', query)
  const s = params.toString()
  return s ? `#${s}` : ''
}
