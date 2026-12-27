/* @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, waitFor } from '@testing-library/react'

const { updateUser } = vi.hoisted(() => ({ updateUser: vi.fn() }))
vi.mock('../../services/supabaseClient.js', () => ({ supabase: { auth: { updateUser } } }))
import { createPasswordSettings } from './passwordSettingsEnhancer.js'

function form(current = '') {
  const root = createPasswordSettings()
  document.body.append(root)
  root.querySelector('[data-password="current"]').value = current
  root.querySelector('[data-password="new"]').value = 'new-password'
  root.querySelector('[data-password="confirm"]').value = 'new-password'
  return { root, save: root.querySelector('[data-save]'), status: root.querySelector('[data-status]') }
}

describe('account password settings', () => {
  afterEach(() => { document.body.replaceChildren(); vi.resetAllMocks() })

  it('requires the current password and does not call Auth for a missing password', () => {
    const { save, status } = form()
    fireEvent.click(save)
    expect(status.textContent).toBe('Enter your current password.')
    expect(updateUser).not.toHaveBeenCalled()
  })

  it('sends both passwords to Supabase and displays a server rejection', async () => {
    updateUser.mockResolvedValue({ error: { code: 'current_password_mismatch' } })
    const { root, save, status } = form('wrong-password')
    fireEvent.click(save)
    await waitFor(() => expect(status.textContent).toBe('Your current password is incorrect.'))
    expect(updateUser).toHaveBeenCalledWith({ password: 'new-password', current_password: 'wrong-password' })
    expect(root.querySelector('[data-password="current"]').value).toBe('')
    expect(save.disabled).toBe(false)
  })

  it('reports success only after Auth accepts the change', async () => {
    updateUser.mockResolvedValue({ error: null })
    const { root, save, status } = form('current-password')
    fireEvent.click(save)
    await waitFor(() => expect(status.textContent).toBe('Your password has been changed.'))
    expect([...root.querySelectorAll('input')].every((input) => input.value === '')).toBe(true)
  })

  it('uses the sign-in eye icons instead of Show buttons: crossed-out while hidden, open while visible', () => {
    const root = createPasswordSettings()
    document.body.append(root)
    expect([...root.querySelectorAll('button')].some((button) => /^(Show|Hide)$/.test(button.textContent))).toBe(false)
    const eyes = [...root.querySelectorAll('.password-input > .password-eye')]
    expect(eyes).toHaveLength(3)
    const input = root.querySelector('[data-password="current"]')
    const crossed = () => Boolean(eyes[0].querySelector('path[d="M4 4l16 16"]'))
    expect(input.type).toBe('password')
    expect(crossed()).toBe(true)
    expect(eyes[0].getAttribute('aria-label')).toBe('Show current password')
    fireEvent.click(eyes[0])
    expect(input.type).toBe('text')
    expect(crossed()).toBe(false)
    expect(eyes[0].getAttribute('aria-pressed')).toBe('true')
    expect(eyes[0].getAttribute('aria-label')).toBe('Hide current password')
  })
})
