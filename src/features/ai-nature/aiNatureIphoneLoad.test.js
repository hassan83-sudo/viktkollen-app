import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const read = (path) => readFileSync(join(root, path), 'utf8')

describe('AI Natur iPhone module load', () => {
  it('does not dynamically import the person detector from the nature panel', () => {
    const panel = read('src/features/ai-nature/components/AiNaturePanel.jsx')
    expect(panel).toMatch(/import \{ assertNoPersonInImage \} from ['"][^'"]*localPersonDetection\.js['"]/)
    expect(panel).not.toMatch(/import\(['"][^'"]*localPersonDetection\.js['"]\)/)
  })

  it('keeps person-check messages off the main rollup chunk', () => {
    const vite = read('vite.config.js')
    expect(vite).toContain("personPolicy.js")
    expect(vite).toContain("'person-policy'")
  })

  it('shows the close label on one horizontal line', () => {
    const css = read('src/App.css')
    expect(css).toMatch(/\.ai-nature-close\s*\{[\s\S]*white-space:\s*nowrap;[\s\S]*writing-mode:\s*horizontal-tb;/)
    expect(read('src/features/ai-nature/components/AiNaturePanel.jsx')).toContain('className="ai-nature-close"')
  })

  it('lets MediaPipe WASM glue and module scripts skip the service worker cache', () => {
    const sw = read('public/sw.js')
    expect(sw).toContain("destination === 'script'")
    expect(sw).toContain('vision_wasm')
    expect(sw).toContain('text/html')
    expect(sw).toContain('javascript')
  })
})
