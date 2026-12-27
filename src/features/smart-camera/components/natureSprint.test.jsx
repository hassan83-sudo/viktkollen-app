/** @vitest-environment jsdom */
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { NatureResult } from './NatureScanResult.jsx'

afterEach(() => cleanup())

const image = (n) => ({ url: `https://img.example/${n}.jpg`, creator: 'A. Person', licenseLabel: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', sourceUrl: `https://src.example/${n}`, sourceName: 'GBIF' })
const plant = (riskLevel, toxicity = 'Mildly irritating sap.') => ({
  state: 'identified', kind: 'species', category: 'plant', name: 'Oxeye daisy', latin: 'Leucanthemum vulgare',
  detail: 'A white daisy.', facts: toxicity ? { toxicity } : {}, riskLevel,
})

describe('Your photo and reference images', () => {
  it('shows the customer photo next to the reference photo and keeps the extra reference images', () => {
    const reference = { status: 'ready', image: image(1), images: [image(1), image(2), image(3), image(4), image(5)] }
    const { container } = render(<NatureResult decision={plant('low')} reference={reference} photoUrl="blob:local-photo" />)
    const card = container.querySelector('.nature-compare')
    expect(card.textContent).toContain('Your photo')
    expect(card.textContent).toContain('Reference images')
    expect(card.querySelector('img.nature-compare-photo').getAttribute('src')).toBe('blob:local-photo')
    expect(card.querySelector('.nature-ref-thumb.is-large img').getAttribute('src')).toBe(image(1).url)
    expect(card.querySelector('details.nature-more-refs summary').textContent).toBe('More reference images')
    expect(card.querySelector('.nature-compare-credit').textContent).toBe('Source & license')
    // The reference photo is not repeated in the header.
    expect(container.querySelectorAll('.nature-result-head .nature-ref-thumb')).toHaveLength(0)
  })

  it('keeps every reference image with its photographer, licence and source', () => {
    const reference = { status: 'ready', image: image(1), images: [image(1), image(2), image(3), image(4), image(5)] }
    const { container } = render(<NatureResult decision={plant('low')} reference={reference} photoUrl="blob:local-photo" splitDetails />)
    const details = container.querySelector('details.nature-more-refs')
    act(() => { details.open = true; details.dispatchEvent(new Event('toggle')) })
    const extra = [...container.querySelectorAll('.nature-more-refs-list li')]
    expect(extra.map((li) => li.querySelector('img').getAttribute('src'))).toEqual([image(2).url, image(3).url, image(4).url, image(5).url])
    for (const li of extra) {
      expect(li.textContent).toContain('A. Person')
      expect(li.querySelector('a[href="https://creativecommons.org/licenses/by/4.0/"]').textContent).toBe('CC BY 4.0')
      expect(li.querySelector('a[href^="https://src.example/"]')).toBeTruthy()
    }
    // The full credit for the main reference photo stays below the facts.
    expect(container.querySelector('.nature-result-details').textContent).toContain('Reference photo: A. Person, CC BY 4.0')
  })

  it('shows the customer photo with "No reference image available" when there is no reference', () => {
    const { container } = render(<NatureResult decision={plant('low')} reference={{ status: 'none' }} photoUrl="blob:local-photo" />)
    expect(container.querySelector('.nature-compare img.nature-compare-photo')).toBeTruthy()
    expect(container.querySelector('.nature-compare').textContent).toContain('No reference image available')
  })

  it('keeps the old header thumbnail when there is no local photo', () => {
    const reference = { status: 'ready', image: image(1), images: [image(1)] }
    const { container } = render(<NatureResult decision={plant('low')} reference={reference} />)
    expect(container.querySelector('.nature-compare')).toBeNull()
    expect(container.querySelectorAll('.nature-result-head .nature-ref-thumb')).toHaveLength(1)
  })
})

describe('risk levels in the safety box', () => {
  it.each([
    ['low', 'Low risk', 'is-risk-low'],
    ['moderate', 'Moderate risk', 'is-risk-moderate'],
    ['high', 'High risk', 'is-risk-high'],
  ])('%s', (level, label, className) => {
    const { container } = render(<NatureResult decision={plant(level)} reference={{ status: 'none' }} />)
    const box = container.querySelector('.nature-fact.is-danger')
    expect(box.classList.contains(className)).toBe(true)
    expect(box.querySelector('.nature-risk-level').textContent).toBe(label)
  })

  it('never shows an unclear or missing level as low risk', () => {
    for (const level of ['unknown', undefined, 'LOW?', 'constructor']) {
      const { container } = render(<NatureResult decision={plant(level)} reference={{ status: 'none' }} />)
      const box = container.querySelector('.nature-fact.is-danger')
      expect(box.classList.contains('is-risk-unknown')).toBe(true)
      expect(box.textContent).toContain('Risk level not determined')
      cleanup()
    }
    // Without a safety text, low is not trusted either.
    const { container } = render(<NatureResult decision={plant('low', '')} reference={{ status: 'none' }} />)
    expect(container.querySelector('.nature-fact.is-danger').classList.contains('is-risk-unknown')).toBe(true)
  })

  it('keeps the general AI warning red', () => {
    const { container } = render(<NatureResult decision={plant('low')} reference={{ status: 'none' }} />)
    expect(container.querySelector('.nature-warning')).toBeTruthy()
  })

})
