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

  it('gives every text field at least 16px on touch screens so iOS does not zoom on focus', () => {
    const block = css.match(/@media \(hover: none\) and \(pointer: coarse\) \{([\s\S]*?)\n\}/)?.[1] || ''
    expect(block).toMatch(/input:not\(\[type='checkbox'\]\)/)
    expect(block).toMatch(/\bselect,/)
    expect(block).toMatch(/\btextarea \{/)
    expect(block).toMatch(/font-size:\s*max\(16px, 1em\) !important;/)
  })

  it('keeps the password eye centred without a transform that hover could change', () => {
    const accountCss = readFileSync(join(root, 'src/components/AccountCreated.css'), 'utf8')
    const rule = accountCss.match(/\.password-input > \.password-eye,\n\.welcome-card \.password-input > \.password-eye \{([^}]*)\}/)?.[1] || ''
    expect(rule).toMatch(/top: 0;/)
    expect(rule).toMatch(/bottom: 0;/)
    expect(rule).toMatch(/margin: auto 0;/)
    expect(rule).toMatch(/transform: none !important;/)
    expect(rule.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/transform: translateY/)
  })

  it('shows the dark app background, not the light-blue Home fill, while Home is starting', () => {
    const rule = appCss.match(/#app-section-home\.is-active:has\(\.start-plan-pending\),\n#app-section-home\.is-active:has\(> \.home-start-pending\) \{([^}]*)\}/)?.[1] || ''
    expect(rule).toMatch(/background-image: none;/)
    expect(rule).toMatch(/background-color: transparent;/)
  })

  it('stops sideways sliding where overflow: clip is not supported', () => {
    expect(css).toMatch(/@supports not \(overflow-x: clip\) \{\s*html,\s*body \{\s*overflow-x: hidden;/)
  })
  it('gives Settings and Subscription the full app width on wide screens', () => {
    expect(appCss).toMatch(/\.content-grid > #app-section-more\.is-active\s*\{\s*grid-column: 1 \/ -1;/)
  })
  it('keeps the Scan card flower full-frame on short screens instead of a cropped strip', () => {
    expect(appCss).toMatch(/@media \(max-height: 760px\) \{\s*\.discover-categories \{ gap: 8px; \}/)
    expect(appCss).not.toMatch(/calc\(100svh - 480px\)/)
    expect(appCss).toMatch(/\.discover-hero::after \{[\s\S]*?linear-gradient\(/)
  })
})
