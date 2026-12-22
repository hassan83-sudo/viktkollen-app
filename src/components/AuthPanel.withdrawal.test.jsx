/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import AuthPanel, { isArgentinaVisitor } from './AuthPanel.jsx'

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
})

function renderPanel() {
  return render(
    <AuthPanel
      authError=""
      authLoading={false}
      authNotice=""
      authStatus={{ authEnabled: true }}
      onSignIn={() => {}}
    />,
  )
}

it('keeps the withdrawal form closed and uses English for non-Argentina visitors', () => {
  vi.stubEnv('VITE_BILLING_WITHDRAWAL_PRODUCTION_ENABLED', 'true')
  Object.defineProperty(window.navigator, 'language', { configurable: true, value: 'en-US' })
  Object.defineProperty(window.navigator, 'languages', { configurable: true, value: ['en-US'] })
  renderPanel()
  const toggle = screen.getByRole('button', { name: /Withdraw from the contract/ })
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByLabelText('Your name')).toBeNull()
  fireEvent.click(toggle)
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  expect(toggle.textContent).toContain('▲')
  expect(screen.getByLabelText('Your name')).toBeTruthy()
})

it('uses Spanish copy for Argentina and closes the form when switching account tabs', () => {
  vi.stubEnv('VITE_BILLING_WITHDRAWAL_PRODUCTION_ENABLED', 'true')
  Object.defineProperty(window.navigator, 'language', { configurable: true, value: 'es-AR' })
  Object.defineProperty(window.navigator, 'languages', { configurable: true, value: ['es-AR'] })
  renderPanel()
  const toggle = screen.getByRole('button', { name: /Botón de Arrepentimiento/ })
  fireEvent.click(toggle)
  expect(screen.getByLabelText('Tu nombre')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
  expect(screen.queryByLabelText('Tu nombre')).toBeNull()
  expect(screen.getByRole('button', { name: /Botón de Arrepentimiento/ }).getAttribute('aria-expanded')).toBe('false')
})

it('uses US rather than USA in the create-account hosting note', () => {
  renderPanel()
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
  expect(screen.getByText(/EU and the US/)).toBeTruthy()
  expect(screen.queryByText(/the USA/)).toBeNull()
})

it('detects Argentina from es-AR but not from other Spanish locales', () => {
  expect(isArgentinaVisitor({ language: 'es-AR', languages: ['es-AR'] })).toBe(true)
  expect(isArgentinaVisitor({ language: 'es-ES', languages: ['es-ES'] })).toBe(false)
  expect(isArgentinaVisitor({ language: 'en-US', languages: ['en-US'] })).toBe(false)
})
