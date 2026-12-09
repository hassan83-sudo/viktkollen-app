import { defineConfig, devices } from '@playwright/test'

// Runs the real wardrobe photo encoding in Chromium and WebKit (iPhone).
export default defineConfig({
  testDir: './tests/wardrobe',
  // .pw.js keeps vitest (which collects *.spec.js) from running this file.
  testMatch: '**/*.pw.js',
  timeout: 60000,
  workers: 1,
  reporter: [['list']],
  // The dev server uses a self-signed certificate (plugin-basic-ssl).
  use: { baseURL: 'https://127.0.0.1:4174', ignoreHTTPSErrors: true },
  webServer: {
    command: 'node ./node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4174 --strictPort',
    url: 'https://127.0.0.1:4174/body-scan-preview.html',
    ignoreHTTPSErrors: true,
    reuseExistingServer: false,
    timeout: 60000,
  },
  projects: [
    { name: 'android-chromium', use: { ...devices['Pixel 5'], ignoreHTTPSErrors: true } },
    { name: 'iphone-webkit', use: { ...devices['iPhone 13'], ignoreHTTPSErrors: true } },
  ],
})
