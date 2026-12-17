/**
 * Корпус песен для тестов разбора аккордов.
 *
 * Аккорды из `songs-data/songs/` сняты — сборник размечается заново в
 * редакторе, а прежняя разметка лежит в `songs-data/chords-backup.txt`. Без
 * неё корпусные тесты остались бы зелёными, проверяя песни без единого аккорда.
 *
 * Поэтому каждая песня берётся из сборника, а неразмеченная — из бэкапа, если
 * её текст с тех пор не менялся: иначе сверка с `parse.js` упала бы не из-за
 * разбора, а из-за правки текста. Когда песни размечены заново, корпус сам
 * переходит на новую разметку.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseBundle } from '../../lib/songsBundle.js'
import { parseChordText } from '../../lib/chordEditModel.js'

const DATA_DIR = join(__dirname, '..', '..', 'songs-data')
export const SONGS_DIR = join(DATA_DIR, 'songs')
export const CHORDS_BACKUP = join(DATA_DIR, 'chords-backup.txt')

/** @returns {Array<{ name: string, text: string }>} песни по имени файла */
export function songCorpus() {
  const backup = parseBundle(readFileSync(CHORDS_BACKUP, 'utf8'))
  if (!backup.ok) throw new Error(`chords-backup.txt: ${backup.error}`)
  const saved = new Map(backup.songs.map((s) => [s.name, s.text]))

  return readdirSync(SONGS_DIR).filter((f) => f.endsWith('.txt')).sort().map((name) => {
    const text = readFileSync(join(SONGS_DIR, name), 'utf8')
    const old = saved.get(name)
    const model = parseChordText(text)
    if (model.chords.length || old === undefined) return { name, text }
    const oldModel = parseChordText(old)
    // Хвост файла — у сборника: в бандле перевод строки в конце не хранится
    if (oldModel.plain.replace(/\n+$/, '') !== model.plain.replace(/\n+$/, '')) return { name, text }
    return { name, text: old.replace(/\n+$/, '') + text.slice(text.replace(/\n+$/, '').length) }
  })
}
