/* @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { signUp } = vi.hoisted(() => ({ signUp: vi.fn() }))
vi.mock('../services/supabaseClient.js', () => ({ supabase: { auth: { signUp, resend: vi.fn() } } }))
vi.mock('../services/marketTestSignup.js', () => ({ signupTestCountry: () => Promise.resolve('') }))

const { default: AuthPanel } = await import('./AuthPanel.jsx')
globalThis.IS_REACT_ACT_ENVIRONMENT = true
let container
let root

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  signUp.mockReset()
})

function changeInput(input, value) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  act(() => {
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function startSignup() {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(<AuthPanel authStatus={{ authEnabled: true }} onSignIn={() => {}} />))
  await act(async () => [...container.querySelectorAll('button')].find((b) => b.textContent === 'Create account').click())
  expect(container.querySelector('.welcome-card--signup')).not.toBeNull()
  changeInput(container.querySelector('input[type="email"]'), 'signup@example.com')
  await act(async () => {})
  const passwords = container.querySelectorAll('input[type="password"]')
  changeInput(passwords[0], 'example-password')
  changeInput(passwords[1], 'example-password')
  act(() => container.querySelector('input[type="checkbox"]').click())
  act(() => {
    const country = container.querySelector('select')
    country.value = 'SE'
    country.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(container.querySelector('.signup-submit-progress')).toBeNull()
  await act(async () => container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  expect(signUp).toHaveBeenCalledTimes(1)
  expect(container.querySelector('.signup-submit').disabled).toBe(true)
  expect(container.querySelector('.signup-submit').getAttribute('aria-busy')).toBe('true')
  expect(container.querySelector('.signup-submit-progress')).not.toBeNull()
  expect(container.querySelector('[role="status"]').textContent).toBe('Creating account…')
}

describe('registration loading', () => {
  it('only shows a loading bar while the signup request is pending and then shows confirmation', async () => {
    let finish
    signUp.mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    await startSignup()
    await act(async () => container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(signUp).toHaveBeenCalledTimes(1)
    await act(async () => finish({ data: { session: null }, error: null }))
    expect(container.querySelector('.signup-submit-progress')).toBeNull()
    expect(container.textContent).toContain('Account created!')
  })

  it('clears loading and allows retry after a rejected signup request', async () => {
    let fail
    signUp.mockImplementation(() => new Promise((_, reject) => { fail = reject }))
    await startSignup()
    await act(async () => fail(new Error('Network error')))
    expect(container.querySelector('.signup-submit-progress')).toBeNull()
    expect(container.querySelector('.signup-submit').disabled).toBe(false)
    expect(container.querySelector('[role="alert"]')).not.toBeNull()
  })
})
