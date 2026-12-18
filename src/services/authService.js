import { resolveConfirmationEmailLocale } from './auth/confirmationEmail.js'
import {
  getSupabaseStatus,
  isSupabaseConfigured,
  supabase,
} from './supabaseClient.js'

const AUTH_SESSION_TIMEOUT_MS = 5000
const PASSWORD_RECOVERY_EVENT = 'viktkollen:password-recovery'
const PASSWORD_RECOVERY_STORAGE_KEY = 'viktkollen.passwordRecovery'

function createAuthTimeoutResult() {
  return {
    data: { session: null },
    error: new Error('Kunde inte bekräfta sessionen just nu.'),
  }
}

function getAuthUnavailableResult() {
  return {
    data: null,
    error: new Error('Supabase Auth är inte konfigurerat ännu.'),
  }
}

function isPasswordRecoveryRequest() {
  if (typeof window === 'undefined') {
    return false
  }

  const search = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))

  return search.get('passwordRecovery') === '1' || hash.get('type') === 'recovery'
}

async function withTimeout(promise, timeoutMs) {
  let timeoutId

  const timeout = new Promise((resolve) => {
    timeoutId = window.setTimeout(() => {
      resolve(createAuthTimeoutResult())
    }, timeoutMs)
  })

  try {
    return await Promise.race([promise, timeout])
  } finally {
    window.clearTimeout(timeoutId)
  }
}

export function getAuthStatus() {
  return {
    ...getSupabaseStatus(),
    authEnabled: isSupabaseConfigured(),
  }
}

export function getAuthErrorMessage(error) {
  const message = String(error?.message || '').toLocaleLowerCase('sv-SE')

  if (!message) {
    return 'Något gick fel med autentiseringen.'
  }

  if (message.includes('invalid login credentials')) {
    return 'Fel e-post eller lösenord.'
  }

  if (message.includes('email not confirmed')) {
    return 'E-postadressen behöver bekräftas innan du kan logga in.'
  }

  if (
    message.includes('new password should be different') ||
    message.includes('same password') ||
    message.includes('password is the same') ||
    message.includes('different from the old password')
  ) {
    return 'Du kan inte använda ditt nuvarande lösenord igen. Välj ett nytt lösenord.'
  }

  if (message.includes('password')) {
    return 'Lösenordet behöver vara minst 6 tecken.'
  }

  if (message.includes('already registered') || message.includes('already exists')) {
    return 'Det finns redan ett konto med den e-postadressen.'
  }

  if (message.includes('rate limit')) {
    return 'För många försök just nu. Vänta en stund och försök igen.'
  }

  if (message.includes('supabase auth är inte konfigurerat')) {
    return 'Supabase Auth är inte konfigurerat ännu.'
  }

  return error?.message || 'Något gick fel med autentiseringen.'
}

export async function getCurrentAuthSession() {
  if (!supabase) {
    return getAuthUnavailableResult()
  }

  const result =
    typeof window === 'undefined'
      ? await supabase.auth.getSession()
      : await withTimeout(supabase.auth.getSession(), AUTH_SESSION_TIMEOUT_MS)

  if (isPasswordRecoveryRequest() && result?.data) {
    return {
      ...result,
      data: {
        ...result.data,
        session: null,
      },
    }
  }

  return result
}

const AUTH_SCOPE_CHANNEL = 'viktkollen-auth-scope'

function publishAuthScope(session) {
  if (typeof BroadcastChannel === 'undefined') return
  try {
    const channel = new BroadcastChannel(AUTH_SCOPE_CHANNEL)
    channel.postMessage({ userId: session?.user?.id || '' })
    channel.close()
  } catch {
    /* Keep auth working when BroadcastChannel is blocked. */
  }
}

export function subscribeToAuthChanges(onChange) {
  if (!supabase) {
    return () => {}
  }

  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY' || isPasswordRecoveryRequest()) {
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(PASSWORD_RECOVERY_STORAGE_KEY, '1')
        window.dispatchEvent(new Event(PASSWORD_RECOVERY_EVENT))
      }
      onChange(null)
      return
    }

    publishAuthScope(session)
    onChange(session)
  })

  let channel
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(AUTH_SCOPE_CHANNEL)
      channel.onmessage = async () => {
        const result = await getCurrentAuthSession()
        onChange(result?.data?.session ?? null)
      }
    } catch {
      channel = null
    }
  }

  return () => {
    data.subscription.unsubscribe()
    channel?.close()
  }
}

export async function signUpWithEmail({ email, password, languageCode } = {}) {
  if (!supabase) {
    return getAuthUnavailableResult()
  }

  const locale = resolveConfirmationEmailLocale(languageCode)

  return supabase.auth.signUp({
    email,
    password,
    options: {
      data: { locale },
    },
  })
}

export async function signInWithEmail({ email, password }) {
  if (!supabase) {
    return getAuthUnavailableResult()
  }

  return supabase.auth.signInWithPassword({
    email,
    password,
  })
}

export async function requestPasswordReset(email) {
  if (!supabase) {
    return getAuthUnavailableResult()
  }

  const redirectTo =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?passwordRecovery=1`
      : undefined

  return supabase.auth.resetPasswordForEmail(email, {
    redirectTo,
  })
}

export async function completePasswordRecovery(password) {
  if (!supabase) {
    return getAuthUnavailableResult()
  }

  const result = await supabase.auth.updateUser({ password })

  if (result.error) {
    return result
  }

  const signOutResult = await signOutAllSessions()

  if (signOutResult.error) {
    return signOutResult
  }

  return result
}

export async function signOut() {
  if (!supabase) {
    return getAuthUnavailableResult()
  }

  return supabase.auth.signOut({ scope: 'local' })
}

export async function signOutAllSessions() {
  if (!supabase) {
    return getAuthUnavailableResult()
  }

  return supabase.auth.signOut({ scope: 'global' })
}
