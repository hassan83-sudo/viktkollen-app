import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../../..')
const css = readFileSync(join(root, 'src/App.css'), 'utf8')
const scan = readFileSync(join(root, 'src/features/smart-camera/components/NatureScan.jsx'), 'utf8')

describe('Scan again colour', () => {
  it('uses the Home Scan blue in every state', () => {
    const homeBlue = css.match(/#app-section-home\.is-active \.discover-scan-button \{[^}]*background: (#[0-9a-f]{6});/)?.[1]
    expect(homeBlue).toBe('#0654f5')
    const block = css.slice(css.indexOf('.nature-secondary-button.nature-scan-again,'))
    for (const state of [':hover', ':active', ':focus', ':focus-visible']) expect(block).toContain(`.nature-secondary-button.nature-scan-again${state}`)
    expect(block).toMatch(new RegExp(`background: ${homeBlue} !important;`))
  })

  it('applies to both Scan again buttons (identified and other results)', () => {
    expect(scan.match(/nature-secondary-button nature-scan-again/g)).toHaveLength(2)
  })
})
