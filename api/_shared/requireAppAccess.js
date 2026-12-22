import { sendAppAccessDenied } from './appAccess.js'
import { verifySupabaseUser } from './verifySupabaseUser.js'

/** Verifies JWT and blocks requests without confirmed age 18 and approved country. */
export async function requireAppAccess(request, response, requestId = '') {
  const auth = await verifySupabaseUser(request, { requestId })
  if (!auth.authenticated) {
    response.status(auth.status).json({ ok: false, error: auth.error })
    return null
  }
  if (await sendAppAccessDenied(response, auth, requestId)) return null
  return auth
}