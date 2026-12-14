/**
 * Клиент синхронизации с Google Таблицей (веб-приложение Apps Script,
 * `apps-script/Code.gs`) или с мок-сервером (`apps-script/mock-server.mjs`).
 *
 * Включается ссылкой: `chord-editor.html?sync=<адрес …/exec>&key=<ключ>`.
 * Адрес можно вшить при сборке (`VITE_CHORD_SYNC_URL`) — тогда помощнику
 * достаточно `?key=…`.
 *
 * Тело — JSON с Content-Type text/plain: так запрос «простой», и браузер не
 * шлёт предварительный OPTIONS, на который Apps Script ответить не умеет.
 */
const BUILT_IN_URL = import.meta.env?.VITE_CHORD_SYNC_URL || ''

export function syncConfigFromUrl(search = location.search) {
  const params = new URLSearchParams(search)
  const url = params.get('sync') || BUILT_IN_URL
  const key = params.get('key')
  return url && key ? { url, key } : null
}

export async function syncCall(config, action, payload = {}) {
  let response
  try {
    response = await fetch(config.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, key: config.key, ...payload }),
      redirect: 'follow',
    })
  } catch (e) {
    throw Object.assign(new Error('Нет связи с таблицей — проверьте интернет'), { code: 'network' })
  }
  let data
  try {
    data = await response.json()
  } catch {
    throw Object.assign(new Error(`Таблица ответила не тем (HTTP ${response.status})`), { code: 'bad-response' })
  }
  if (!data.ok) throw Object.assign(new Error(data.error || data.code), { code: data.code })
  return data
}
