/* @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SmartCameraStage from './SmartCameraStage.jsx'
import { NatureGalleryViewer } from './NatureGalleryViewer.jsx'
import { setNatureScanBusy } from './natureScanActivity.js'
import { getFeatureFlags } from '../../featureRegistry.js'

afterEach(() => {
  cleanup()
  setNatureScanBusy(false)
})

const flags = { ...getFeatureFlags(), smartCamera: true }

function renderStage(onClose) {
  return render(<SmartCameraStage featureFlags={flags} initialMode="nature" onClose={onClose} />)
}

describe('Scan header', () => {
  it('shows Scan and Back to Home on one row, and Back to Home leaves when nothing is running', () => {
    const onClose = vi.fn()
    renderStage(onClose)
    const bar = document.querySelector('.smart-camera-stage-bar')
    expect(bar.querySelector('h1').textContent).toBe('Scan')
    fireEvent.click(screen.getByRole('button', { name: 'Back to Home' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('asks Cancel scan? while the analysis runs; Continue scanning keeps the scan going', () => {
    const onClose = vi.fn()
    renderStage(onClose)
    setNatureScanBusy(true)
    fireEvent.click(screen.getByRole('button', { name: 'Back to Home' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Cancel scan?' })
    expect(dialog).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Continue scanning' }))
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.queryByRole('alertdialog')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Back to Home' }))
    const homeButtons = screen.getAllByRole('button', { name: 'Back to Home' })
    fireEvent.click(homeButtons[homeButtons.length - 1])
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('Reference gallery navigation', () => {
  const items = [
    { kind: 'photo', url: 'blob:photo' },
    { kind: 'reference', url: 'https://img.example/1.jpg', image: { url: 'https://img.example/1.jpg', creator: 'A. Person', licenseLabel: 'CC BY', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', sourceUrl: 'https://example.org/1', sourceName: 'iNaturalist' } },
  ]

  it('has Back to result above the image, hides Back to Home while open, and returns to the result', () => {
    const onClose = vi.fn()
    const { unmount } = render(<NatureGalleryViewer items={items} index={1} name="Goji berry" onIndexChange={() => {}} onClose={onClose} />)
    const gallery = document.body.querySelector('.nature-gallery')
    const back = screen.getByRole('button', { name: 'Back to result' })
    const image = gallery.querySelector('img')
    expect(back.compareDocumentPosition(image) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(document.body.classList.contains('nature-gallery-open')).toBe(true)
    expect(gallery.textContent).toContain('2/2')
    expect(gallery.textContent).toContain('Source & license')
    fireEvent.click(back)
    expect(onClose).toHaveBeenCalledTimes(1)
    unmount()
    expect(document.body.classList.contains('nature-gallery-open')).toBe(false)
  })
})
