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
})
