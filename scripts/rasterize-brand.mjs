import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function svgPage(svg, width, height, background) {
  return `<!doctype html><html><head><style>
    html,body{margin:0;padding:0;width:${width}px;height:${height}px;background:${background};}
    svg{display:block;width:${width}px;height:${height}px;}
  </style></head><body>${svg.replace(/<\?xml[^>]*>/, '')}</body></html>`
}

async function rasterize(page, svgPath, outPath, width, height, background = '#ffffff') {
  const svg = readFileSync(join(root, svgPath), 'utf8')
  await page.setViewportSize({ width, height })
  await page.setContent(svgPage(svg, width, height, background), { waitUntil: 'load' })
  const buffer = await page.screenshot({ type: 'png', omitBackground: false })
  mkdirSync(dirname(join(root, outPath)), { recursive: true })
  writeFileSync(join(root, outPath), buffer)
}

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

const browser = await chromium.launch()
const page = await browser.newPage()

await rasterize(page, 'brand/infoonthego-icon.svg', 'public/pwa-icon-192.png', 192, 192)
await rasterize(page, 'brand/infoonthego-icon.svg', 'public/pwa-icon-512.png', 512, 512)
await rasterize(page, 'brand/infoonthego-icon.svg', 'brand/infoonthego-icon-1024.png', 1024, 1024)
await rasterize(page, 'brand/infoonthego-icon-maskable.svg', 'public/pwa-maskable-512.png', 512, 512)
await rasterize(page, 'brand/infoonthego-logo.svg', 'brand/infoonthego-logo-1840.png', 1840, 360)
await rasterize(page, 'brand/infoonthego-logo-on-dark.svg', 'brand/infoonthego-logo-on-dark-1840.png', 1840, 360, '#07111f')
await rasterize(page, 'brand/infoonthego-icon.svg', 'brand/favicon-32.png', 32, 32)

const faviconPng = readFileSync(join(root, 'brand/favicon-32.png'))
writeFileSync(join(root, 'public/favicon.ico'), pngToIco(faviconPng))

await browser.close()
console.log('Rasterized InfoOnTheGo Frame brand assets')
