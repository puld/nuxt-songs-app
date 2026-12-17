import { defineConfig } from '@playwright/test'

/**
 * E2E редактора аккордов (tools/chord-editor) — отдельно от песенника.
 *
 * Тесты «чёрного ящика»: действия пользователя (мышь, палец, клавиатура) и
 * проверка по файлу «Сохранить файл» — точному тексту песни с аккордами.
 * Дев-сервер редактора: файловый режим работает только на нём.
 */
export default defineConfig({
  testDir: './test/e2e-editor',
  testMatch: /.*\.spec\.js$/,
  timeout: 30000,
  expect: { timeout: 3000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:3110',
    headless: true,
    actionTimeout: 5000,
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'laptop', use: { browserName: 'chromium', viewport: { width: 1280, height: 900 } } },
  ],
  webServer: {
    command: 'npm --prefix tools/chord-editor run dev -- --port 3110 --strictPort',
    port: 3110,
    reuseExistingServer: true,
    timeout: 60000,
  },
})
