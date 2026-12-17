/**
 * Почему неотправленная правка из черновика не подставлена в песню — и что
 * сказать об этом человеку. Черновик хранит правку вместе с версией строки
 * таблицы (`rev`); подставляется он только в свою взятую песню той же версии.
 */

/** Причина для песни, к которой правка черновика больше не относится; '' — относится. */
export function staleReason(song, edit) {
  if (!song) return 'её больше нет в таблице'
  if (song.status === 'free') return 'песню вернули в свободные'
  if (song.status === 'submitted') return 'песня уже сдана'
  if (song.status === 'claimed' && !song.mine) return `песню размечает ${song.assignee}`
  if (edit.rev !== song.rev) return 'песню изменили в таблице'
  return ''
}

/**
 * Предупреждение о неподставленных правках: по песне на строку, с причиной и
 * с тем, что делать. Правки уже отброшены — сообщение говорит об этом прямо,
 * чтобы его не принимали за просьбу что-то починить.
 *
 * @param {Array<{ name: string, song?: object, reason: string }>} stale
 * @returns {string}
 */
export function staleDraftNotice(stale) {
  if (!stale.length) return ''
  const label = ({ name, song }) => (song ? `${song.number} «${song.title}»` : name)
  const head = stale.length === 1
    ? `Неотправленные аккорды песни ${label(stale[0])} не подставлены: ${stale[0].reason}.`
    : `Неотправленные аккорды ${stale.length} песен не подставлены: ${stale.map((s) => `${label(s)} — ${s.reason}`).join('; ')}.`
  return `${head} Эти аккорды не сохранились; чтобы разметить песню снова, возьмите её в работу.`
}
