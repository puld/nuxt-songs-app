import { describe, it, expect } from 'vitest'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { songFileParts, partText } from './songFileParts'
import { parseChordText } from './chordEditModel'

/**
 * Эталон — `songs.json`, собранный настоящим `songs-data/parse.js` во временный
 * файл: тест сверяется с тем, что видит приложение, и не требует от сборщика
 * ни экспортов, ни иных правок.
 */
function buildReference() {
  const dir = mkdtempSync(join(tmpdir(), 'song-parts-'))
  try {
    const out = join(dir, 'songs.json')
    // Код 1 бывает и при годном файле (битые разделы, см. CLAUDE.md) — это не про
    // разбиение на части, поэтому читаем результат; нет файла — упадёт readFileSync.
    try {
      execFileSync(process.execPath, [join(__dirname, '..', 'songs-data', 'parse.js'), join(__dirname, '..', 'songs-data'), out], { stdio: 'ignore' })
    } catch { /* см. выше */ }
    return new Map(JSON.parse(readFileSync(out, 'utf8')).songs.map((s) => [s.n, s]))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const SONGS_DIR = join(__dirname, '..', 'songs-data', 'songs')

/** Строки части без аккордов и краевых пробелов — то, что разбиение обязано совпасть. */
const normalize = (text) => parseChordText(text).plain.split('\n').map((l) => l.trim()).join('\n')

describe('songFileParts', () => {
  it('заголовок, куплеты и припев с позициями в файле', () => {
    const plain = '#3 Боже\n\n1. Боже! Слышать\nТы позволил\n\nПрипев:\nДа\n\n@meta\nmeter: x\n@end'
    const song = songFileParts(plain)
    expect(song.number).toBe(3)
    expect(song.title).toBe('Боже')
    const [verse, chorus] = song.variants[0].parts
    expect(verse).toMatchObject({ type: 'verse', n: 1 })
    expect(partText(plain, verse)).toBe('Боже! Слышать\nТы позволил')
    expect(plain.slice(verse.lines[0].start, verse.lines[0].end)).toBe('Боже! Слышать')
    expect(chorus).toMatchObject({ type: 'chorus', n: 1 })
    expect(partText(plain, chorus)).toBe('Да')
  })

  it('@meta в части не попадает', () => {
    const song = songFileParts('#1 А\n\n1. да\n\n@meta\nrhyme: AB\n@end\n')
    expect(song.variants[0].parts).toHaveLength(1)
  })

  it('варианты по меткам', () => {
    const plain = '#9 А\n\n(а)\n1. раз\n\n(б)\n1. два'
    const song = songFileParts(plain)
    expect(song.variants.map((v) => v.label)).toEqual(['а', 'б'])
    expect(partText(plain, song.variants[1].parts[0])).toBe('два')
  })

  it('без заголовка — null', () => {
    expect(songFileParts('1. текст')).toBeNull()
  })

  it('весь сборник: разбиение совпадает с parse.js, и каждый аккорд на своей строке', () => {
    const reference = buildReference()
    const mismatched = []
    const orphans = []
    for (const file of readdirSync(SONGS_DIR).filter((f) => f.endsWith('.txt'))) {
      const path = join(SONGS_DIR, file)
      const model = parseChordText(readFileSync(path, 'utf8'))
      const mine = songFileParts(model.plain)
      const theirs = reference.get(mine.number)

      const a = mine.variants.map((v) => [v.label, v.parts.map((p) => [p.type, p.n, partText(model.plain, p)])])
      const b = theirs.variants.map((v) => [v.label, v.body.map((p) => [p.type, p.n, normalize(p.content)])])
      if (JSON.stringify(a) !== JSON.stringify(b) || mine.number !== theirs.n || mine.title !== theirs.title) {
        mismatched.push(file)
      }

      const ranges = mine.variants.flatMap((v) => v.parts.flatMap((p) => p.lines))
      const lost = model.chords.filter((c) => !ranges.some((r) => c.at >= r.start && c.at <= r.end))
      if (lost.length) orphans.push(file)
    }
    expect(mismatched).toEqual([])
    expect(orphans).toEqual([])
  })
})
