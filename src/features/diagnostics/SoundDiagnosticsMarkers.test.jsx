// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'

describe('SoundDiagnosticsMarkers', () => {
  it('shows Click heard and Green dot on top of the page when logging is switched on, and records a mark', async () => {
    window.localStorage.clear()
    vi.resetModules()
    const diag = await import('./soundDiagnostics.js')
    window.localStorage.setItem(diag.DIAG_FLAG_KEY, '1')
    diag.installSoundDiagnosticsIfEnabled()
    const { SoundDiagnosticsMarkers } = await import('./SoundDiagnosticsPanel.jsx')
    render(<SoundDiagnosticsMarkers />)
    const click = screen.getByRole('button', { name: 'Click heard' })
    expect(screen.getByRole('button', { name: 'Green dot' })).toBeTruthy()
    expect(click.closest('[data-sound-diagnostics-markers]').parentElement).toBe(document.body)
    fireEvent.click(click)
    expect(diag.getSoundDiagnosticsLog().map((e) => e.k)).toContain('mark.click-heard')
    cleanup()
  })

  it('shows nothing when logging is off', async () => {
    window.localStorage.clear()
    vi.resetModules()
    const { SoundDiagnosticsMarkers } = await import('./SoundDiagnosticsPanel.jsx')
    render(<SoundDiagnosticsMarkers />)
    expect(screen.queryByRole('button', { name: 'Click heard' })).toBeNull()
    cleanup()
  })
})
