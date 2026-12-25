/* @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { NatureConsent, NatureResult } from './NatureScanResult.jsx'
import { natureResultCopy } from './natureResultCopy.js'

const robin = {
  state: 'identified',
  kind: 'species',
  category: 'animal',
  name: 'European robin',
  latin: 'Erithacus rubecula',
  detail: 'A small songbird.',
  facts: { habitat: 'Gardens.', diet: 'Insects.' },
}
const image = { url: 'https://example.org/robin.jpg', creator: 'A. Photographer', licenseLabel: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', sourceUrl: 'https://example.org/obs' }

afterEach(cleanup)

describe('Nature scan result', () => {
  it('shows a compact consent with Learn more and a way to cancel', () => {
    render(<NatureConsent hasPendingPhoto onAgree={() => {}} onCancel={() => {}} />)
    expect(screen.getByText('Your photo is sent to Google through Vercel AI Gateway for AI-powered identification.')).toBeTruthy()
    expect(screen.getByText('Learn more')).toBeTruthy()
    expect(screen.getByText(/Your photo is never sent to them/)).toBeTruthy()
    expect(screen.getByText(/iNaturalist and Wikidata\/Wikimedia Commons/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Agree and identify' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy()
    expect(screen.queryByText('What AI receives')).toBeNull()
  })

  it('links Learn more directly to the Privacy policy in Settings', () => {
    let opened = 0
    render(<NatureConsent hasPendingPhoto onAgree={() => {}} onCancel={() => {}} onOpenPrivacy={() => { opened += 1 }} />)
    const link = screen.getByRole('link', { name: 'Privacy policy' })
    expect(link.getAttribute('href')).toBe('#privacy-policy')
    fireEvent.click(link)
    expect(opened).toBe(1)
  })

  it('shows the reference photo next to the names, enlarges it and credits the licence', () => {
    render(<NatureResult decision={robin} reference={{ status: 'ready', image, facts: [{ label: 'Conservation status (IUCN)', value: 'Least Concern (LC)' }] }} />)
    expect(screen.getByRole('heading', { name: 'European robin' })).toBeTruthy()
    expect(screen.getByText('Erithacus rubecula')).toBeTruthy()
    expect(screen.getByText('Habitat')).toBeTruthy()
    expect(screen.getByText(/No verified safety information/)).toBeTruthy()
    expect(screen.getByText(/Least Concern/)).toBeTruthy()
    expect(screen.getByText(/A. Photographer/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: natureResultCopy.enlarge('European robin') }))
    expect(screen.getByRole('dialog', { name: 'Reference photo of European robin' })).toBeTruthy()
  })

  it('shows a loading indicator while the reference photo is fetched', () => {
    render(<NatureResult decision={robin} reference={{ status: 'loading' }} />)
    expect(screen.getByRole('status', { name: natureResultCopy.referenceLoading })).toBeTruthy()
  })

  it('keeps the existing species heading and thumbnail column as facts and photo load', () => {
    const { container, rerender } = render(<NatureResult decision={{ ...robin, facts: {}, detail: '' }} loadingFacts />)
    const heading = screen.getByRole('heading', { name: robin.name })
    const latin = screen.getByText(robin.latin)
    expect(container.querySelector('.nature-ref-thumb')).toBeTruthy()
    expect(screen.getByText('Loading facts…')).toBeTruthy()
    expect(screen.queryByText('Habitat')).toBeNull()

    rerender(<NatureResult decision={robin} reference={{ status: 'loading' }} />)
    expect(screen.getByRole('heading', { name: robin.name })).toBe(heading)
    expect(screen.getByText('Habitat')).toBeTruthy()
    expect(screen.getByText(robin.latin)).toBe(latin)
    expect(screen.queryByText('Loading facts…')).toBeNull()

    rerender(<NatureResult decision={robin} reference={{ status: 'ready', image }} />)
    expect(screen.getByRole('heading', { name: robin.name })).toBe(heading)
    expect(container.querySelector('.nature-ref-thumb')).toBeTruthy()
    rerender(<NatureResult decision={robin} reference={null} />)
    expect(screen.getByRole('heading', { name: robin.name })).toBe(heading)
    expect(container.querySelector('.nature-ref-thumb')).toBeTruthy()
  })

  it('shows the country heading first and preserves it when flag facts arrive', () => {
    const flag = { state: 'identified', kind: 'flag', name: 'Japan', flag: '🇯🇵', capital: 'Tokyo', population: 124000000, populationYear: 2024, cities: [], facts: 'A national flag.' }
    const { rerender } = render(<NatureResult decision={flag} loadingFacts />)
    const heading = screen.getByRole('heading', { name: 'Japan' })
    expect(screen.getByText('Loading facts…')).toBeTruthy()
    expect(screen.queryByText('Tokyo')).toBeNull()
    rerender(<NatureResult decision={flag} />)
    expect(screen.getByRole('heading', { name: 'Japan' })).toBe(heading)
    expect(screen.getByText('Tokyo')).toBeTruthy()
  })

  it('keeps the group heading and uncertainty warning while facts load', () => {
    const group = { ...robin, kind: 'group', name: 'Salmon', latin: 'Salmonidae', facts: {} }
    const { container, rerender } = render(<NatureResult decision={group} loadingFacts />)
    const heading = screen.getByRole('heading', { name: group.name })
    const warning = screen.getByText(natureResultCopy.groupOnly)
    expect(container.querySelector('.nature-ref-thumb')).toBeNull()
    rerender(<NatureResult decision={group} />)
    expect(screen.getByRole('heading', { name: group.name })).toBe(heading)
    expect(screen.getByText(natureResultCopy.groupOnly)).toBe(warning)
  })

  it('shows no species photo or facts for a group and marks the species as uncertain', () => {
    render(<NatureResult decision={{ ...robin, kind: 'group', name: 'Salmon', latin: 'Salmonidae', facts: {} }} reference={{ status: 'ready', image, facts: [] }} />)
    expect(screen.getByText(natureResultCopy.groupOnly)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Enlarge/ })).toBeNull()
    expect(screen.queryByText('Habitat')).toBeNull()
  })

  it.each([false, true])('labels a group example photo and its enlarged view (splitDetails=%s)', (splitDetails) => {
    const group = { ...robin, kind: 'group', name: 'Salmon', latin: 'Salmonidae', facts: { habitat: 'Species-specific habitat.' } }
    render(<NatureResult decision={group} reference={{ status: 'ready', example: true, image, facts: [] }} splitDetails={splitDetails} />)
    expect(screen.getByText(natureResultCopy.exampleImage)).toBeTruthy()
    expect(screen.getByText(natureResultCopy.neverRely)).toBeTruthy()
    expect(screen.queryByText('Habitat')).toBeNull()
    expect(screen.getByText(/A. Photographer/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Enlarge example photo of Salmon' }))
    const dialog = screen.getByRole('dialog', { name: 'Example photo of Salmon' })
    expect(dialog.textContent).toContain(natureResultCopy.exampleImage)
  })

  it('works without a reference photo and explains a name mismatch', () => {
    render(<NatureResult decision={robin} reference={{ status: 'mismatch' }} />)
    expect(screen.getByText(natureResultCopy.mismatch)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Enlarge/ })).toBeNull()
    expect(screen.getByText('Gardens.')).toBeTruthy()
  })

  it('shows uncertain results in their own wording and blocked results without a name', () => {
    const { rerender } = render(<NatureResult decision={{ state: 'uncertain', name: '', latin: '', detail: '' }} />)
    expect(screen.getByText(natureResultCopy.uncertainTitle)).toBeTruthy()
    rerender(<NatureResult decision={{ state: 'blocked', name: '', latin: '', detail: 'People are not identified.' }} />)
    expect(screen.getByText('People are not identified.')).toBeTruthy()
  })

  it('offers more reference images closed by default and loads them only when opened', () => {
    const more = [2, 3].map((n) => ({ ...image, url: `https://example.org/robin${n}.jpg`, creator: `Photographer ${n}`, sourceName: 'iNaturalist' }))
    const { container } = render(<NatureResult decision={robin} reference={{ status: 'ready', image: { ...image, sourceName: 'iNaturalist' }, images: [{ ...image, sourceName: 'iNaturalist' }, ...more], facts: [] }} />)
    const details = container.querySelector('details.nature-more-refs')
    expect(details).toBeTruthy()
    expect(details.open).toBe(false)
    expect(screen.getByText('More reference images')).toBeTruthy()
    expect(container.querySelector('img[src="https://example.org/robin2.jpg"]')).toBeNull()
    details.open = true
    fireEvent(details, new Event('toggle'))
    expect(container.querySelector('img[src="https://example.org/robin2.jpg"]')).toBeTruthy()
    expect(screen.getByText(/Photographer 3,/)).toBeTruthy()
    expect(screen.getAllByText(/via iNaturalist/).length).toBeGreaterThan(0)
  })

  it('places more reference images under the name and the scan time last, in both layouts', () => {
    const more = [2, 3].map((n) => ({ ...image, url: `https://example.org/robin${n}.jpg` }))
    const reference = { status: 'ready', image, images: [image, ...more], facts: [] }
    for (const splitDetails of [false, true]) {
      const { container, unmount } = render(<NatureResult decision={robin} reference={reference} elapsedMs={2400} splitDetails={splitDetails} />)
      const head = container.querySelector('.nature-result-head')
      const refs = container.querySelector('details.nature-more-refs')
      expect(head.nextElementSibling).toBe(refs)
      const all = [...container.querySelectorAll('section.nature-result > *')]
      expect(all.at(-1).textContent).toBe('Scan time: 2.4 s')
      expect(container.querySelector('.nature-warning').textContent).toBe(natureResultCopy.neverRely)
      expect(container.querySelector('.nature-ai-notice').textContent).toMatch(/^AI-generated results may be incorrect\./)
      unmount()
    }
  })

  it('shows no extra section when there is only one image', () => {
    const { container } = render(<NatureResult decision={robin} reference={{ status: 'ready', image, images: [image], facts: [] }} />)
    expect(container.querySelector('details.nature-more-refs')).toBeNull()
  })

  it('moves on to the next verified photo when one cannot be loaded', () => {
    const onImageFailed = vi.fn()
    const next = { ...image, url: 'https://example.org/next.jpg' }
    const { container } = render(<NatureResult decision={robin} reference={{ status: 'ready', image: { ...image, fallbackUrl: '' }, images: [image, next], onImageFailed, facts: [] }} />)
    fireEvent.error(container.querySelector('.nature-ref-thumb img'))
    expect(onImageFailed).toHaveBeenCalledWith(image.url)
  })

  it('shows CC BY-SA photos whole, without cropping', () => {
    const sa = { ...image, licenseLabel: 'CC BY-SA 4.0', shareAlike: true }
    const { container } = render(<NatureResult decision={robin} reference={{ status: 'ready', image: sa, images: [sa], facts: [] }} />)
    expect(container.querySelector('.nature-ref-thumb img').style.objectFit).toBe('contain')
  })

  it('says no reference image is available when none was verified, without using another image', () => {
    const { container, rerender } = render(<NatureResult decision={robin} reference={{ status: 'ready', image: null, images: [], facts: [] }} />)
    expect(screen.getByText('No reference image available.')).toBeTruthy()
    expect(container.querySelector('.nature-ref-thumb img')).toBeNull()
    rerender(<NatureResult decision={robin} reference={{ status: 'mismatch' }} />)
    expect(screen.getByText('No reference image available.')).toBeTruthy()
    rerender(<NatureResult decision={robin} reference={{ status: 'loading' }} />)
    expect(screen.queryByText('No reference image available.')).toBeNull()
  })

  it('says no reference image is available when the last verified photo cannot be loaded', () => {
    const { container } = render(<NatureResult decision={robin} reference={{ status: 'ready', image: { ...image, fallbackUrl: '' }, images: [image], facts: [] }} />)
    fireEvent.error(container.querySelector('.nature-ref-thumb img'))
    expect(screen.getByText('No reference image available.')).toBeTruthy()
  })
})
