import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/guides',
  fullyParallel: true,
  workers: 2,
  retries: 0,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:5175', viewport: { width: 1280, height: 900 }, trace: 'retain-on-failure' },
  webServer: [
    { command: 'npm run demo:guide -- --port 5175', url: 'http://127.0.0.1:5175', reuseExistingServer: false },
    { command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 5176 --strictPort', url: 'http://127.0.0.1:5176/training.html', reuseExistingServer: false },
  ],
})
