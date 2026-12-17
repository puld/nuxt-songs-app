import { describe, it, expect } from 'vitest'
import { resolveSyncConfig, SYNC_ENV_FILE } from './sync-config.mjs'

const FILE = 'CHORD_SYNC_URL=https://example.test/exec\n# комментарий\nCHORD_SYNC_KEY="file-key"\n'

describe('resolveSyncConfig', () => {
  it('окружение главнее файла — файл тогда не читается', () => {
    const read = () => { throw new Error('файл читать не нужно') }
    expect(resolveSyncConfig({ CHORD_SYNC_URL: 'http://mock', CHORD_SYNC_KEY: 'env-key' }, read))
      .toEqual({ url: 'http://mock', key: 'env-key', source: 'env' })
  })

  it('без окружения — из sync.env, кавычки и комментарии понимаются', () => {
    expect(resolveSyncConfig({}, () => FILE))
      .toEqual({ url: 'https://example.test/exec', key: 'file-key', source: 'file' })
  })

  it('одна переменная из окружения перекрывает строку файла', () => {
    expect(resolveSyncConfig({ CHORD_SYNC_URL: 'http://127.0.0.1:3102' }, () => FILE))
      .toMatchObject({ url: 'http://127.0.0.1:3102', key: 'file-key' })
  })

  it('нет ни окружения, ни файла — ошибка с подсказкой, где создать файл', () => {
    const r = resolveSyncConfig({}, () => null)
    expect(r.error).toContain(SYNC_ENV_FILE)
  })

  it('в файле нет ключа — ошибка называет, чего не хватает, но не печатает значения', () => {
    const r = resolveSyncConfig({}, () => 'CHORD_SYNC_URL=https://secret.test/exec\n')
    expect(r.error).toContain('CHORD_SYNC_KEY')
    expect(r.error).not.toContain('secret.test')
  })
})
