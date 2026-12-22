import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const SOURCE = join(root, 'brand/infoonthego-app-icon-source.png')

function pngToIco(png) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(1, 4)
  const entry = Buffer.alloc(16)
  entry[0] = 32
  entry[1] = 32
  entry[2] = 0
  entry[3] = 0
  entry.writeUInt16LE(1, 4)
  entry.writeUInt16LE(32, 6)
  entry.writeUInt32LE(png.length, 8)
  entry.writeUInt32LE(22, 12)
  return Buffer.concat([header, entry, png])
}

function pageHtml(dataUrl, size) {
  return `<!doctype html><html><head><style>
    html,body{margin:0;padding:0;width:${size}px;height:${size}px;background:transparent;}
    img{display:block;width:${size}px;height:${size}px;}
  </style></head><body><img src="${dataUrl}" alt=""></body></html>`
}

async function raster(page, outPath, size) {
  const dataUrl = `data:image/png;base64,${readFileSync(SOURCE).toString('base64')}`
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(pageHtml(dataUrl, size), { waitUntil: 'load' })
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, await page.screenshot({ type: 'png', omitBackground: true }))
}

const browser = await chromium.launch()
const page = await browser.newPage()
const targets = [
  [join(root, 'brand/infoonthego-icon-1024.png'), 1024],
  [join(root, 'public/pwa-icon-192.png'), 192],
  [join(root, 'public/pwa-icon-512.png'), 512],
  [join(root, 'public/pwa-maskable-512.png'), 512],
  [join(root, 'brand/favicon-32.png'), 32],
]
for (const [outPath, size] of targets) {
  await raster(page, outPath, size)
}
writeFileSync(join(root, 'public/favicon.ico'), pngToIco(readFileSync(join(root, 'brand/favicon-32.png'))))
await browser.close()
console.log('Rasterized app icon from brand/infoonthego-app-icon-source.png')