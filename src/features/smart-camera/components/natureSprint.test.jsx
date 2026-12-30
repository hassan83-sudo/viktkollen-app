/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render } from '@testing-library/react'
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

describe('last mobile corrections', () => {
  const flag = {
    state: 'identified', kind: 'flag', name: 'Spain', latin: '', detail: '', flag: '🇪🇸', capital: 'Madrid', population: 49359198, populationYear: 2025,
    cities: [], continent: 'Europe', currency: 'Euro (EUR)', facts: '',
    flagImage: { url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Flag_of_Spain.svg?width=320', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Flag_of_Spain.svg', license: 'Public domain', licenseUrl: 'https://commons.wikimedia.org/wiki/File:Flag_of_Spain.svg' },
  }

  it('shows Your photo and the Commons flag picture for a national flag and keeps the emoji and facts', () => {
    const actions = <button type="button">Scan again</button>
    const { container } = render(<NatureResult decision={flag} photoUrl="blob:flag-photo" resultActions={actions} />)
    const card = container.querySelector('.nature-compare')
    expect(card.textContent).toContain('Your photo')
    expect(card.textContent).toContain('Reference image')
    expect(card.querySelector('.nature-ref-thumb.is-large img').getAttribute('src')).toBe(flag.flagImage.url)
    // The whole flag is shown in its own proportions, never cropped to a square.
    expect(card.querySelector('.nature-ref-thumb.is-large img').style.objectFit).toBe('contain')
    expect(card.querySelector('.nature-compare-credit a').getAttribute('href')).toBe(flag.flagImage.sourceUrl)
    expect(container.querySelector('.nature-flag-mark').textContent).toBe('🇪🇸')
    expect(container.textContent).toContain('Madrid')
    // Scan again comes straight after the comparison card.
    expect(card.nextElementSibling.textContent).toBe('Scan again')
  })

  it('puts feedback and Scan again right under the comparison for species too', () => {
    const actions = <div className="nature-actions"><button type="button">Scan again</button></div>
    const { container } = render(<NatureResult decision={plant('low')} reference={{ status: 'none' }} photoUrl="blob:x" splitDetails resultActions={actions} />)
    expect(container.querySelector('.nature-compare').nextElementSibling.textContent).toBe('Scan again')
  })

  it('keeps cover for plant and animal reference photos', () => {
    const img = { url: 'https://img.example/p.jpg', creator: 'A', licenseLabel: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', sourceUrl: 'https://src.example/p' }
    const { container } = render(<NatureResult decision={plant('low')} reference={{ status: 'ready', image: img, images: [img] }} photoUrl="blob:x" />)
    expect(container.querySelector('.nature-ref-thumb.is-large img').style.objectFit).toBe('')
  })

  it('enlarges your photo on tap', () => {
    const { getByRole } = render(<NatureResult decision={plant('low')} reference={{ status: 'none' }} photoUrl="blob:x" />)
    fireEvent.click(getByRole('button', { name: 'Enlarge your photo' }))
    const dialog = document.body.querySelector('.nature-gallery')
    expect(dialog.querySelector('img').getAttribute('src')).toBe('blob:x')
    expect(dialog.textContent).toContain('1/1')
    expect(getByRole('button', { name: '< Previous' }).disabled).toBe(true)
    expect(getByRole('button', { name: 'Next >' }).disabled).toBe(true)
  })

  it('opens one shared gallery from any thumbnail, with swipe and credits', () => {
    const reference = { status: 'ready', image: image(1), images: [image(1), image(2), image(3), image(4), image(5)] }
    const { container, getByRole } = render(<NatureResult decision={plant('low')} reference={reference} photoUrl="blob:local-photo" />)
    fireEvent.click(getByRole('button', { name: 'Enlarge your photo' }))
    let dialog = document.body.querySelector('.nature-gallery')
    expect(dialog.textContent).toContain('1/6')
    expect(dialog.querySelector('img').getAttribute('src')).toBe('blob:local-photo')
    expect(getByRole('button', { name: '< Previous' }).disabled).toBe(true)
    fireEvent.click(getByRole('button', { name: 'Next >' }))
    expect(dialog.textContent).toContain('2/6')
    expect(dialog.querySelector('img').getAttribute('src')).toBe(image(1).url)
    expect(dialog.textContent).toContain('A. Person')
    expect(dialog.textContent).toContain('CC BY 4.0')
    fireEvent.click(getByRole('button', { name: 'Back to result' }))
    expect(document.body.querySelector('.nature-gallery')).toBeNull()

    const details = container.querySelector('details.nature-more-refs')
    details.open = true
    fireEvent(details, new Event('toggle'))
    fireEvent.click(container.querySelector(`img[src="${image(3).url}"]`).closest('button'))
    dialog = document.body.querySelector('.nature-gallery')
    expect(dialog.textContent).toContain('4/6')
    expect(dialog.querySelector('img').getAttribute('src')).toBe(image(3).url)
    fireEvent.touchStart(dialog, { changedTouches: [{ clientX: 40 }] })
    fireEvent.touchEnd(dialog, { changedTouches: [{ clientX: 200 }] })
    expect(dialog.textContent).toContain('3/6')
    fireEvent.touchStart(dialog, { changedTouches: [{ clientX: 240 }] })
    fireEvent.touchEnd(dialog, { changedTouches: [{ clientX: 20 }] })
    expect(dialog.textContent).toContain('4/6')
  })

  it('opens the same reference after the thumbnail falls back, and the gallery can show the fallback', () => {
    const main = { ...image(1), fallbackUrl: 'https://img.example/1-large.jpg' }
    const extra = { ...image(2), fallbackUrl: 'https://img.example/2-large.jpg' }
    const reference = { status: 'ready', image: main, images: [main, extra] }
    const { container, getByRole } = render(<NatureResult decision={plant('low')} reference={reference} photoUrl="blob:local-photo" />)
    fireEvent.error(container.querySelector('.nature-ref-thumb.is-large img'))
    expect(container.querySelector('.nature-ref-thumb.is-large img').getAttribute('src')).toBe(main.fallbackUrl)
    fireEvent.click(getByRole('button', { name: /Enlarge reference photo/ }))
    const dialog = document.body.querySelector('.nature-gallery')
    expect(dialog.textContent).toContain('2/3')
    expect(dialog.querySelector('img').getAttribute('src')).toBe(main.url)
    fireEvent.error(dialog.querySelector('img'))
    expect(dialog.querySelector('img').getAttribute('src')).toBe(main.fallbackUrl)
    fireEvent.click(getByRole('button', { name: 'Back to result' }))

    const details = container.querySelector('details.nature-more-refs')
    details.open = true
    fireEvent(details, new Event('toggle'))
    fireEvent.error(container.querySelector(`.nature-more-refs-thumb img`))
    expect(container.querySelector('.nature-more-refs-thumb img').getAttribute('src')).toBe(extra.fallbackUrl)
    fireEvent.click(container.querySelector('.nature-more-refs-thumb'))
    expect(document.body.querySelector('.nature-gallery').textContent).toContain('3/3')
  })

  it('shows the gallery in Swedish when the page language is Swedish', () => {
    const previous = document.documentElement.lang
    document.documentElement.lang = 'sv'
    const reference = { status: 'ready', image: image(1), images: [image(1), image(2)] }
    const { getByRole, unmount } = render(<NatureResult decision={plant('low')} reference={reference} photoUrl="blob:local-photo" />)
    expect(getByRole('button', { name: 'Förstora din bild' })).toBeTruthy()
    fireEvent.click(getByRole('button', { name: 'Förstora din bild' }))
    expect(getByRole('button', { name: 'Tillbaka till resultatet' })).toBeTruthy()
    expect(getByRole('button', { name: '< Föregående' })).toBeTruthy()
    expect(getByRole('button', { name: 'Nästa >' })).toBeTruthy()
    unmount()
    document.documentElement.lang = previous
  })

  it('says that low risk is not confirmed safe', () => {
    const { container } = render(<NatureResult decision={plant('low')} reference={{ status: 'none' }} />)
    expect(container.querySelector('.nature-risk-note').textContent).toBe('Low risk does not mean that it is safe to eat, touch or handle.')
    cleanup()
    const high = render(<NatureResult decision={plant('high')} reference={{ status: 'none' }} />)
    expect(high.container.querySelector('.nature-risk-note')).toBeNull()
  })
})

describe('labelled risk parts', () => {
  it('shows each risk type on its own line, in the colour of the level', () => {
    const decision = { ...plant('high', ''), category: 'produce', name: 'Almond', latin: 'Prunus dulcis', facts: { safety: 'Eating: Bitter almonds release cyanide. Allergy: Nut allergy can cause severe reactions. Identification: The photo cannot show whether these are bitter almonds.' }, riskLevel: 'high' }
    const { container } = render(<NatureResult decision={decision} reference={{ status: 'none' }} />)
    const box = container.querySelector('.nature-fact.is-danger')
    expect(box.classList.contains('is-risk-high')).toBe(true)
    expect([...box.querySelectorAll('.nature-risk-part')].map((p) => p.textContent)).toEqual([
      'Eating: Bitter almonds release cyanide.',
      'Allergy: Nut allergy can cause severe reactions.',
      'Identification: The photo cannot show whether these are bitter almonds.',
    ])
    expect(container.querySelector('.nature-warning')).toBeTruthy()
  })

  it('keeps a plain safety text as one paragraph', () => {
    const { container } = render(<NatureResult decision={plant('low', 'Mild skin irritation is possible.')} reference={{ status: 'none' }} />)
    expect(container.querySelectorAll('.nature-risk-part')).toHaveLength(0)
    expect(container.querySelector('.nature-fact.is-danger').textContent).toContain('Mild skin irritation is possible.')
  })
})
