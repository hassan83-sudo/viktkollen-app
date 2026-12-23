import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const publicFile = path => join(root, 'public', path.split('?')[0])
const html = readFileSync(join(root, 'index.html'), 'utf8')
const manifest = JSON.parse(readFileSync(join(root, 'public/manifest.webmanifest'), 'utf8'))
const sw = readFileSync(join(root, 'public/sw.js'), 'utf8')
const approved = readFileSync(join(root, 'public/pwa-icon-512.png'))

describe('approved app icon under versioned names', () => {
  it('points the manifest at versioned icons that exist and are the approved picture', () => {
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3)
    for (const icon of manifest.icons) {
      expect(icon.src).toMatch(/^\/icons\/infoonthego-v\d{8}-/)
      expect(existsSync(publicFile(icon.src))).toBe(true)
    }
    const large = manifest.icons.find(icon => icon.sizes === '512x512' && !icon.purpose)
    expect(readFileSync(publicFile(large.src)).equals(approved)).toBe(true)
    expect(manifest.icons.some(icon => icon.purpose === 'maskable')).toBe(true)
  })

  it('links favicon, apple-touch icon and manifest with versions, all present', () => {
    const hrefs = [...html.matchAll(/<link rel="(?:icon|apple-touch-icon|manifest)"[^>]*href="([^"]+)"/g)].map(match => match[1])
    expect(hrefs.length).toBeGreaterThanOrEqual(4)
    for (const href of hrefs) expect(existsSync(publicFile(href))).toBe(true)
    expect(html).toMatch(/rel="apple-touch-icon" sizes="180x180" href="\/icons\/infoonthego-v\d{8}-180\.png"/)
    expect(html).toMatch(/href="\/manifest\.webmanifest\?v=\d{8}"/)
    expect(html).toMatch(/href="\/favicon\.ico\?v=\d{8}"/)
  })

  it('bumps the service worker cache and precaches only files that exist', () => {
    expect(sw).not.toMatch(/CACHE_VERSION = 'v6'/)
    const block = sw.match(/const APP_SHELL_URLS = \[([\s\S]*?)\]/)?.[1] || ''
    const urls = [...block.matchAll(/'([^']+)'/g)].map(match => match[1]).filter(url => url !== '/')
    for (const url of urls) {
      if (url === '/index.html') continue
      expect(existsSync(publicFile(url))).toBe(true)
    }
    for (const icon of manifest.icons) expect(urls).toContain(icon.src)
  })
  it('uses the final handwritten I icon everywhere and keeps the InfoOnTheGo name', () => {
    const md5 = path => createHash('md5').update(readFileSync(join(root, path))).digest('hex')
    const retired = '6dd3463cf05c0f33bbb9bfc1d1b3da12' // the earlier "Info On The Go" text icon
    expect(existsSync(join(root, 'brand/infoonthego-app-icon-final-1254.png'))).toBe(true)
    for (const path of ['public/pwa-icon-512.png', 'public/pwa-maskable-512.png']) expect(md5(path)).not.toBe(retired)
    for (const icon of manifest.icons) expect(md5('public' + icon.src)).not.toBe(retired)
    expect(manifest.name).toBe('InfoOnTheGo')
    expect(manifest.short_name).toBe('InfoOnTheGo')
    expect(html).toContain('<meta name="apple-mobile-web-app-title" content="InfoOnTheGo" />')
  })
})
