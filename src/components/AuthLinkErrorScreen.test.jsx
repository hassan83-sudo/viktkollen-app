/* @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

const resend = vi.fn(async () => ({ error: null }))
vi.mock('../services/supabaseClient.js', () => ({ supabase: { auth: { resend } } }))

const { default: AuthLinkErrorScreen } = await import('./AuthLinkErrorScreen.jsx')

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let container
let root

function render(props) {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root.render(<AuthLinkErrorScreen {...props} />))
  return container
}

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  resend.mockClear()
})

describe('confirmation link error screen', () => {
  it('says the link failed, keeps the signed-in account separate and never looks like a success', () => {
    const view = render({ error: { code: 'otp_expired', description: '' }, signedInEmail: 'other@example.com', onContinue: () => {} })
    expect(view.querySelector('h1').textContent).toBe('Confirmation link not valid')
    expect(view.textContent).toContain('has expired or has already been used')
    expect(view.textContent).toContain('You are still signed in as other@example.com')
    expect(view.textContent).not.toMatch(/Account created|confirmed successfully/i)
  })

  it('requests a new confirmation email that returns to the public address', async () => {
    const view = render({ error: { code: 'otp_expired' }, onContinue: () => {} })
    const input = view.querySelector('input[type="email"]')
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(input, 'new@example.com')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { view.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
    expect(resend).toHaveBeenCalledWith({ type: 'signup', email: 'new@example.com', options: { emailRedirectTo: 'http://localhost:3000/' } })
    expect(view.textContent).toContain('a new confirmation email is on its way')
  })
})
