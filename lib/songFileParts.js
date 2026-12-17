/**
 * Разбиение файла песни на варианты и части — **с позициями в файле**.
 *
 * Повторяет `parseSongFile` из `songs-data/parse.js` (то, что видит
 * приложение), но вместо склеенного текста части отдаёт диапазоны строк в
 * исходном тексте. Нужен редактору аккордов: каждый символ на экране должен
 * знать своё смещение в файле, чтобы клик ставил аккорд в нужное место, а
 * сохранение было просто сборкой файла обратно (`serialize` из
 * `lib/chordEditModel.js`) — заголовок, `@meta` и пробелы остаются как были.
 *
 * Работает по тексту **без аккордов** (`plain` из `parseChordText`): по нему же
 * считаются позиции аккордов. Правила — один в один с `parse.js`, и это
 * проверяется тестом на всём сборнике: разошедшееся разбиение показало бы
 * помощнику не ту вёрстку, что увидит читатель.
 *
 * Особенности оригинала, которые повторены сознательно:
 *   - строки обрезаются, пустые пропускаются — часть в приложении склеена из
 *     обрезанных строк через `\n`, а не взята куском файла;
 *   - `Припев(:|.)` — точка в оригинале значит «любой символ», не только точку;
 *   - текст до первого маркера куплета — куплет 1.
 */

const HEADER_RE = /^#(\d+)\s+(.+)$/
const VARIANT_BOUNDARY_RE = /(?:^|\n\s*\n)\(([^)]+)\)\s*(?=\d+\.|Припев[:\s])/gi
const VERSE_RE = /^(\d+)\.\s*/
const CHORUS_RE = /^Припев(:|.)\s*/i

/**
 * @param {string} plain — текст файла без аккордов
 * @returns {{
 *   number: number, title: string,
 *   variants: Array<{ label: string, parts: Array<{
 *     type: 'verse'|'chorus', n: number, lines: Array<{ start: number, end: number }>
 *   }> }>
 * } | null} `null` — нет заголовка `#N Название`
 */
export function songFileParts(plain) {
  const firstBreak = plain.indexOf('\n')
  const headerLine = firstBreak === -1 ? plain : plain.slice(0, firstBreak)
  const header = headerLine.match(HEADER_RE)
  if (!header) return null

  // Тело — после заголовка и одной пустой строки, как в оригинале
  let bodyStart = firstBreak === -1 ? plain.length : firstBreak + 1
  const secondBreak = plain.indexOf('\n', bodyStart)
  const secondLine = plain.slice(bodyStart, secondBreak === -1 ? plain.length : secondBreak)
  if (firstBreak !== -1 && secondBreak !== -1 && secondLine.trim() === '') bodyStart = secondBreak + 1

  // Мета-блок не вырезается, а заменяется пробелами той же длины: смещения
  // остаются файловыми, а пустые строки разбор частей и так пропускает
  let body = plain.slice(bodyStart)
  body = body.replace(/@meta\n[\s\S]*?\n@end\n?/, (m) => m.replace(/[^\n]/g, ' '))

  // Оригинал режет на варианты уже обрезанный текст: `^` в регулярке —
  // первый непробельный символ. Без этого сдвига первая метка «(а)» после
  // лишней пустой строки не нашлась бы
  const blanked = plain.slice(0, bodyStart) + body
  const lead = body.length - body.trimStart().length
  const trimmed = body.slice(lead)

  const chunks = splitVariantRanges(trimmed).map((chunk) => ({
    label: chunk.label,
    start: bodyStart + lead + chunk.start,
    end: bodyStart + lead + chunk.end,
  }))

  return {
    number: Number(header[1]),
    title: header[2].trim(),
    variants: chunks.map((chunk) => ({ label: chunk.label, parts: parseParts(blanked, chunk.start, chunk.end) })),
  }
}

/** `splitVariants` из `parse.js`, но диапазонами. */
function splitVariantRanges(text) {
  const matches = [...text.matchAll(VARIANT_BOUNDARY_RE)]
  if (!matches.length) return [{ label: '', start: 0, end: text.length }]

  const chunks = matches.map((match, i) => ({
    label: match[1],
    start: match.index + match[0].length,
    end: i < matches.length - 1 ? matches[i + 1].index : text.length,
  }))
  if (matches[0].index !== 0 && text.slice(0, matches[0].index).trim()) {
    chunks.unshift({ label: '', start: 0, end: matches[0].index })
  }
  return chunks
}

/**
 * `parseSongBody` из `parse.js`, но каждая строка части — диапазоном в файле.
 * `plain` здесь — текст с затёртым мета-блоком той же длины.
 */
function parseParts(plain, from, to) {
  const parts = []
  let current = null
  let pos = from

  while (pos < to) {
    let lineEnd = plain.indexOf('\n', pos)
    if (lineEnd === -1 || lineEnd > to) lineEnd = to
    const raw = plain.slice(pos, lineEnd)
    const lineStart = pos
    pos = lineEnd + 1

    const text = raw.trim()
    if (!text) continue
    let start = lineStart + (raw.length - raw.trimStart().length)
    const end = start + text.length

    const verse = text.match(VERSE_RE)
    const chorus = verse ? null : text.match(CHORUS_RE)
    if (verse || chorus) {
      if (current) parts.push(current)
      current = verse
        ? { type: 'verse', n: Number(verse[1]), lines: [] }
        : { type: 'chorus', n: parts.filter((p) => p.type === 'chorus').length + 1, lines: [] }
      start += (verse || chorus)[0].length
      if (start < end) current.lines.push({ start, end })
      continue
    }

    if (!current) current = { type: 'verse', n: 1, lines: [] }
    current.lines.push({ start, end })
  }
  if (current) parts.push(current)
  return parts
}

/** Текст части так, как его склеивает `parse.js`. */
export function partText(plain, part) {
  return part.lines.map(({ start, end }) => plain.slice(start, end)).join('\n')
}
