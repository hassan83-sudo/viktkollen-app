import { createClient } from '@supabase/supabase-js'
import { noteSupabaseClientCreated } from './supabaseRequestTiming.js'
import { readMarketAccessMetadata } from '../../src/services/marketAccess.js'
import { previewMarketExceptionActive } from '../../src/services/previewMarketException.js'
import { aiRouteErrorCodes, makeSafeAiRouteError } from './aiRouteErrors.js'

const DEFAULT_AUTH_TIMEOUT_MS = 5000

function getHeader(request, name) {
  const headers = request?.headers || {}
  return headers[name] || headers[name.toLowerCase()] || ''
}

function getBearerToken(request) {
  const header = String(getHeader(request, 'authorization') || '').trim()
  if (!header) return { code: 'missingAuthorization' }
  const match = header.match(/^Bearer\s+(.+)$/i)
  if (!match) return { code: 'invalidAuthorization' }
  const token = match[1].trim()
  if (!token) return { code: 'invalidAuthorization' }
  return { token }
}

function timeoutPromise(ms) {
  return new Promise((resolve) => {
    setTimeout(() => resolve({ error: { code: 'authTimeout' } }), ms)
  })
}

function getSupabaseServerConfig(env = process.env) {
  return {
    anonKey: env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || '',
    url: env.SUPABASE_URL || env.VITE_SUPABASE_URL || '',
  }
}

function createSupabaseVerifier(env = process.env) {
  const config = getSupabaseServerConfig(env)
  if (!config.url || !config.anonKey) {
    return async () => ({ error: { code: 'authUnavailable' } })
  }

  const started = performance.now()
  const client = createClient(config.url, config.anonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  })
  // Diagnostic only: counts client creations during a timed request.
  noteSupabaseClientCreated(performance.now() - started)

  return async (token) => {
    const { data, error } = await client.auth.getUser(token)
    if (error) return { error }
    return { user: data?.user || null }
  }
}

let verifierOverride = null

export function setSupabaseAuthVerifierForTests(verifier = null) {
  verifierOverride = verifier
}

function mapAuthResult(error) {
  const text = String(error?.code || error?.message || '').toLowerCase()
  if (text.includes('timeout')) return 'authTimeout'
  if (text.includes('expired') || text.includes('jwt expired')) return 'expiredSession'
  if (text.includes('unavailable') || text.includes('fetch') || text.includes('network')) return 'authUnavailable'
  return 'invalidSession'
}

function withTestMarketAccessDefaults(user) {
  if (process.env.VITEST !== 'true' || !user?.id) return user
  const meta = user.user_metadata && typeof user.user_metadata === 'object'
    ? user.user_metadata
    : {}
  const explicitAge = meta.age_confirmed_18 === true || meta.age_confirmed_18 === false
    || user.ageConfirmed18 === true || user.ageConfirmed18 === false
  const hasResidenceCountryField = Object.prototype.hasOwnProperty.call(meta, 'residence_country')
    || user.residenceCountry !== undefined
  if (explicitAge && hasResidenceCountryField) return user
  return {
    ...user,
    user_metadata: {
      ...meta,
      ...(explicitAge ? {} : { age_confirmed_18: true }),
      ...(hasResidenceCountryField ? {} : { residence_country: 'ES' }),
    },
  }
}

function makeAuthError(code, requestId = '') {
  const mapping = {
    authTimeout: [aiRouteErrorCodes.AUTH_UNAVAILABLE, 503, true],
    authUnavailable: [aiRouteErrorCodes.AUTH_UNAVAILABLE, 503, true],
    expiredSession: [aiRouteErrorCodes.AUTH_EXPIRED, 401, false],
    invalidAuthorization: [aiRouteErrorCodes.AUTH_INVALID, 401, false],
    invalidSession: [aiRouteErrorCodes.AUTH_INVALID, 401, false],
    missingAuthorization: [aiRouteErrorCodes.AUTH_REQUIRED, 401, false],
  }
  const [safeCode, status, retryable] = mapping[code] || mapping.invalidSession
  return makeSafeAiRouteError({ code: safeCode, requestId, retryable, status })
}

export async function verifySupabaseUser(request, {
  env = process.env,
  requestId = '',
  timeoutMs = DEFAULT_AUTH_TIMEOUT_MS,
  verifier,
  allowBlocked = false,
} = {}) {
  const parsed = getBearerToken(request)
  if (!parsed.token) {
    return {
      authenticated: false,
      ...makeAuthError(parsed.code, requestId),
    }
  }

  const verify = verifier || verifierOverride || createSupabaseVerifier(env)
  const result = await Promise.race([
    verify(parsed.token),
    timeoutPromise(timeoutMs),
  ])
  if (result?.error) {
    return {
      authenticated: false,
      ...makeAuthError(mapAuthResult(result.error), requestId),
    }
  }

  if (!result?.user?.id) {
    return {
      authenticated: false,
      ...makeAuthError('invalidSession', requestId),
    }
  }

  // Server-owned app_metadata, freshly fetched from Supabase Auth. Never
  // trust client-editable user_metadata or cached token claims for this flag.
  if (!allowBlocked && result.user.app_metadata?.viktkollen_account_blocked === true) {
    return { authenticated: false, ...makeSafeAiRouteError({
      code: 'ACCOUNT_BLOCKED', status: 403, requestId,
      safeMessage: 'Account access is restricted. Contact customer support.',
    }) }
  }
  const authUser = withTestMarketAccessDefaults(result.user)
  const access = readMarketAccessMetadata(authUser)
  return {
    authenticated: true,
    user: {
      ageConfirmed18: access.ageConfirmed18,
      createdAt: typeof authUser.created_at === 'string' ? authUser.created_at.slice(0, 40) : '',
      email: typeof authUser.email === 'string' ? authUser.email.slice(0, 160) : '',
      emailConfirmed: Boolean(authUser.email_confirmed_at),
      id: String(authUser.id),
      // Staging-only test account exception; app_metadata comes from Supabase Auth.
      previewMarketException: previewMarketExceptionActive({
        appMetadata: result.user.app_metadata,
        residenceCountry: access.residenceCountry,
        supabaseUrl: getSupabaseServerConfig(env).url,
      }),
      residenceCountry: access.residenceCountry,
      residenceRegion: access.residenceRegion,
    },
  }
}

export const verifySupabaseUserInternals = {
  getBearerToken,
  getSupabaseServerConfig,
  mapAuthResult,
}
