import { resolveConfirmationEmailLocale } from './auth/confirmationEmail.js'
import { marketAccessUserData } from './marketAccess.js'
import { getConfirmationRedirectUrl } from './auth/authLinkError.js'
import { appLinkOrigin } from '../native/platform.js'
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
    error: new Error('Could not confirm the session right now.'),
  }
}

function getAuthUnavailableResult() {
  return {
    data: null,
    error: new Error('Supabase Auth is not configured yet.'),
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
    return 'Something went wrong with signing in.'
  }

  if (message.includes('invalid login credentials')) {
    return 'Incorrect email address or password.'
  }

  if (message.includes('email not confirmed')) {
    return 'You need to confirm your email address before you can sign in.'
  }

  if (
    message.includes('new password should be different') ||
    message.includes('same password') ||
    message.includes('password is the same') ||
    message.includes('different from the old password')
  ) {
    return 'You cannot reuse your current password. Choose a new password.'
  }

  if (message.includes('password')) {
    return 'The password must be at least 6 characters.'
  }

  if (message.includes('already registered') || message.includes('already exists')) {
    return 'An account with that email address already exists.'
  }

  // Supabase Auth could not reach or use the signup hook (timeout, outage,
  // misconfiguration). Our own block message never contains "hook".
  if (String(error?.code || '').startsWith('hook_') || message.includes('error running hook') || message.includes('hook timed out') || message.includes('hook payload')) {
    return 'Sign-up is temporarily unavailable. Try again in a moment.'
  }

  if (message.includes('rate limit')) {
    return 'Too many attempts right now. Wait a moment and try again.'
  }

  if (message.includes('supabase auth is not configured') || message.includes('supabase auth är inte konfigurerat')) {
    return 'Sign-in is not available right now.'
  }

  return error?.message || 'Something went wrong with signing in.'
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

export async function signUpWithEmail({ email, password, languageCode, country, region } = {}) {
  if (!supabase) {
    return getAuthUnavailableResult()
  }

  const locale = resolveConfirmationEmailLocale(languageCode)

  return supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: getConfirmationRedirectUrl(),
      data: {
        locale,
        ...marketAccessUserData({ country, region }),
      },
    },
  })
}

export async function saveMarketAccess({ country, region } = {}) {
  if (!supabase) {
    return getAuthUnavailableResult()
  }

  return supabase.auth.updateUser({
    data: marketAccessUserData({ country, region }),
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
      ? `${appLinkOrigin()}/?passwordRecovery=1`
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
