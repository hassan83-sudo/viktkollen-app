import { defineConfig, devices } from '@playwright/test'

// Runs the real wardrobe photo encoding in Chromium and WebKit (iPhone).
export default defineConfig({
  testDir: './tests/wardrobe',
  timeout: 60000,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:4174' },
  webServer: {
    command: 'node ./node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4174 --strictPort',
    url: 'http://127.0.0.1:4174/body-scan-preview.html',
    reuseExistingServer: false,
    timeout: 60000,
  },
  projects: [
    { name: 'android-chromium', use: { ...devices['Pixel 5'] } },
    { name: 'iphone-webkit', use: { ...devices['iPhone 13'] } },
  ],
})
