/* @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../services/supabaseClient.js', () => ({ supabase: { auth: { resend: vi.fn() } } }))
vi.mock('./billing/BillingCountryPicker.jsx', () => ({ default: () => null }))

const { default: AuthPanel } = await import('./AuthPanel.jsx')

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let container
let root

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function click(element) {
  act(() => element.dispatchEvent(new MouseEvent('click', { bubbles: true })))
}

describe('password fields', () => {
  it('have their own eye buttons, start hidden and drop the old Show password button', () => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    act(() => root.render(<AuthPanel authStatus={{ authEnabled: true, configured: true }} onSignIn={() => {}} />))
    click([...container.querySelectorAll('button')].find((b) => b.textContent === 'Create account'))

    const inputs = () => [...container.querySelectorAll('.password-input > input')]
    const eyes = () => [...container.querySelectorAll('.password-input > .password-eye')]
    expect(inputs()).toHaveLength(2)
    expect(inputs().map((i) => i.type)).toEqual(['password', 'password'])
    expect([...container.querySelectorAll('button')].some((b) => b.textContent === 'Show password')).toBe(false)

    click(eyes()[0])
    expect(inputs().map((i) => i.type)).toEqual(['text', 'password'])
    click(eyes()[1])
    expect(inputs().map((i) => i.type)).toEqual(['text', 'text'])
    click(eyes()[0])
    expect(inputs().map((i) => i.type)).toEqual(['password', 'text'])
    expect(eyes()[1].getAttribute('aria-label')).toBe('Hide confirm password')
  })

  it('show a crossed-out eye while hidden and an open eye while visible', () => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    act(() => root.render(<AuthPanel authStatus={{ authEnabled: true, configured: true }} onSignIn={() => {}} />))
    const eye = () => container.querySelector('.password-input > .password-eye')
    const crossed = () => Boolean(eye().querySelector('path[d="M4 4l16 16"]'))
    expect(container.querySelector('.password-input > input').type).toBe('password')
    expect(crossed()).toBe(true)
    click(eye())
    expect(container.querySelector('.password-input > input').type).toBe('text')
    expect(crossed()).toBe(false)
  })
})
