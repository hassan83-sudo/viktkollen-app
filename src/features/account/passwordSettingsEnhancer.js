import { supabase } from '../../services/supabaseClient.js'

const ROOT_ID = 'account-password-settings'

function createPasswordSettings() {
  const root = document.createElement('div')
  root.id = ROOT_ID
  root.className = 'app-information account-password-settings'
  root.innerHTML = `
    <h3>Security</h3>
    <p>Change the password for your Viktkollen account.</p>
    <label>New password
      <span class="account-password-input-row">
        <input data-password="new" type="password" autocomplete="new-password" minlength="6" placeholder="At least 6 characters" />
        <button data-toggle="new" class="secondary-button" type="button">Show</button>
      </span>
    </label>
    <label>Confirm new password
      <span class="account-password-input-row">
        <input data-password="confirm" type="password" autocomplete="new-password" minlength="6" placeholder="Enter the password again" />
        <button data-toggle="confirm" class="secondary-button" type="button">Show</button>
      </span>
    </label>
    <button data-save class="primary-button" type="button">Save new password</button>
    <p data-status class="account-password-status" role="status" aria-live="polite"></p>
  `

  const newInput = root.querySelector('[data-password="new"]')
  const confirmInput = root.querySelector('[data-password="confirm"]')
  const status = root.querySelector('[data-status]')
  const saveButton = root.querySelector('[data-save]')

  root.querySelectorAll('[data-toggle]').forEach((button) => {
    button.addEventListener('click', () => {
      const input = root.querySelector(`[data-password="${button.dataset.toggle}"]`)
      const show = input.type === 'password'
      input.type = show ? 'text' : 'password'
      button.textContent = show ? 'Hide' : 'Show'
    })
  })

  saveButton.addEventListener('click', async () => {
    const password = newInput.value
    const confirmation = confirmInput.value
    status.textContent = ''

    if (password.length < 6) {
      status.textContent = 'The password must be at least 6 characters.'
      return
    }
    if (password !== confirmation) {
      status.textContent = 'The passwords do not match.'
      return
    }
    if (!supabase) {
      status.textContent = 'Your account is not connected right now.'
      return
    }

    saveButton.disabled = true
    saveButton.textContent = 'Sparar…'
    const { error } = await supabase.auth.updateUser({ password })
    saveButton.disabled = false
    saveButton.textContent = 'Save new password'

    if (error) {
      status.textContent = error.message || 'The password could not be changed.'
      return
    }

    newInput.value = ''
    confirmInput.value = ''
    status.textContent = 'Your password has been changed.'
  })

  return root
}

function mountPasswordSettings() {
  const settings = document.querySelector('#installningar.account-settings-panel')
  if (!settings || settings.querySelector(`#${ROOT_ID}`)) return

  const slot = settings.querySelector('[data-password-slot]')
  if (slot) {
    const form = createPasswordSettings()
    form.querySelector('[data-password="confirm"]').placeholder = 'Repeat password'
    slot.append(form)
    return
  }
  const actions = settings.querySelector('.account-settings-actions')
  const passwordSettings = createPasswordSettings()
  if (actions) actions.before(passwordSettings)
  else settings.append(passwordSettings)
}

if (typeof window !== 'undefined') {
  const observer = new MutationObserver(mountPasswordSettings)
  const start = () => {
    mountPasswordSettings()
    observer.observe(document.body, { childList: true, subtree: true })
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true })
  else start()
}
