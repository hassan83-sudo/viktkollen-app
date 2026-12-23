import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const css = readFileSync(join(root, 'src/index.css'), 'utf8')
const appCss = readFileSync(join(root, 'src/App.css'), 'utf8')
const html = readFileSync(join(root, 'index.html'), 'utf8')

describe('layout stability on phones', () => {
  it('keeps manual zoom available for accessibility', () => {
    const viewport = html.match(/<meta name="viewport" content="([^"]+)"/)?.[1] || ''
    expect(viewport).toContain('width=device-width')
    expect(viewport).toContain('initial-scale=1')
    expect(viewport).not.toMatch(/maximum-scale|user-scalable\s*=\s*(no|0)/)
  })

  it('turns off double-tap zoom and iOS text inflation but not pinch zoom', () => {
    const rule = css.match(/\nhtml \{([^}]*)\}/)?.[1] || ''
    expect(rule).toMatch(/touch-action:\s*manipulation;/)
    expect(rule).toMatch(/-webkit-text-size-adjust:\s*100%;/)
    expect(rule).toMatch(/\btext-size-adjust:\s*100%;/)
    expect(rule).not.toMatch(/touch-action:\s*(none|pan-x|pan-y)\b/)
  })

  it('stops sideways sliding where overflow: clip is not supported', () => {
    expect(css).toMatch(/@supports not \(overflow-x: clip\) \{\s*html,\s*body \{\s*overflow-x: hidden;/)
  })
  it('gives Settings and Subscription the full app width on wide screens', () => {
    expect(appCss).toMatch(/\.content-grid > #app-section-more\.is-active\s*\{\s*grid-column: 1 \/ -1;/)
  })
  it('keeps the Scan button above the bottom menu on short portrait screens', () => {
    const short = appCss.match(/@media \(max-height: 760px\) and \(orientation: portrait\), \(max-height: 760px\) and \(min-height: 601px\) \{([\s\S]*?)\n\}/)?.[1] || ''
    expect(short).toMatch(/width: 100%/)
    expect(short).toMatch(/max-height: max\(96px, calc\(100svh - 520px\)\)/)
    expect(short).toMatch(/max-height: max\(96px, calc\(100vh - 520px\)\)/)
    expect(appCss).toMatch(/@media \(max-height: 760px\) \{\s*\.discover-categories \{ gap: 8px; \}/)
  })
})
