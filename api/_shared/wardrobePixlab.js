import { verifySupabaseUser } from './verifySupabaseUser.js'
import { createImageFingerprint, runDedupedAiRequest } from './aiRequestDeduper.js'

const PNG = Buffer.from([137,80,78,71,13,10,26,10])
const MAX_BYTES = 2 * 1024 * 1024
const buckets = new Map()

// Reuses the proven test's single multipart POST and inline image response.
// Never follows provider links, retries a paid call, or logs provider payloads.
export async function removePixlabBackground(bytes, mimeType, { key, fetchImpl = fetch } = {}) {
  const form = new FormData()
  form.append('file', new Blob([bytes], { type: mimeType }), 'garment.png')
  form.append('key', key)
  const response = await fetchImpl('https://api.pixlab.io/bgremove', {
    method: 'POST', body: form, signal: AbortSignal.timeout(25000), redirect: 'error',
  })
  if (!response.ok) throw new Error('pixlab_failed')
  const body = Buffer.from(await response.arrayBuffer())
  if (body.length > 12 * 1024 * 1024) throw new Error('pixlab_failed')
  let output = body
  if ((response.headers.get('content-type') || '').includes('application/json')) {
    const reply = JSON.parse(body.toString('utf8'))
    if (reply?.status !== 200 || typeof reply.imgData !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(reply.imgData)) throw new Error('pixlab_failed')
    output = Buffer.from(reply.imgData, 'base64')
  }
  if (!output.subarray(0,8).equals(PNG) || output.length > 8 * 1024 * 1024) throw new Error('pixlab_failed')
  return `data:image/png;base64,${output.toString('base64')}`
}

export function createWardrobePixlabHandler({ env = process.env, authenticate = verifySupabaseUser, remove = removePixlabBackground, now = Date.now, limits = buckets } = {}) {
  return async (request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    if (request.method !== 'POST') { response.setHeader('Allow', 'POST'); return response.status(405).json({error:'METHOD_NOT_ALLOWED'}) }
    // Each deployed environment needs its own explicit flag and server secret.
    if (!['preview', 'production'].includes(env.VERCEL_ENV) || env.WARDROBE_PIXLAB_ENABLED !== 'true') return response.status(503).json({error:'NOT_CONFIGURED'})
    const auth = await authenticate(request)
    if (!auth.authenticated) return response.status(auth.status || 401).json({error:'AUTH_REQUIRED'})
    if (!env.PIXLAB_API_KEY) return response.status(503).json({error:'NOT_CONFIGURED'})
    if (!String(request.headers?.['content-type'] || '').startsWith('application/json')) return response.status(415).json({error:'INVALID_IMAGE'})
    let data
    try {
      const raw = typeof request.body === 'string' ? request.body : JSON.stringify(request.body || {})
      if (raw.length > Math.ceil(MAX_BYTES * 4 / 3) + 1024) return response.status(413).json({error:'INVALID_IMAGE'})
      data = JSON.parse(raw)
    } catch { return response.status(400).json({error:'INVALID_IMAGE'}) }
    const match = typeof data.image === 'string' && data.image.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/)
    if (!match || data.personCheck !== 'passed') return response.status(400).json({error:'INVALID_IMAGE'})
    const bytes = Buffer.from(match[2], 'base64')
    const valid = match[1] === 'image/png' ? bytes.subarray(0,8).equals(PNG)
      : match[1] === 'image/jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
        : bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP'
    if (!valid || !bytes.length || bytes.length > MAX_BYTES) return response.status(400).json({error:'INVALID_IMAGE'})
    // Separate burst guard: never consumes or changes food/nature scan quotas.
    const time = now()
    for (const [id, entry] of limits) if (entry.reset <= time) limits.delete(id)
    const bucket = limits.get(auth.user.id) || {count:0, reset:time + 3600000}
    if (bucket.count >= 10) { response.setHeader('Retry-After', String(Math.ceil((bucket.reset-time)/1000))); return response.status(429).json({error:'RATE_LIMITED'}) }
    bucket.count++; limits.set(auth.user.id,bucket)
    try {
      const result = runDedupedAiRequest({route:'wardrobePixlab',userId:auth.user.id,fingerprint:createImageFingerprint({data:match[2],contentType:match[1]}),ttlMs:30000}, () => remove(bytes,match[1],{key:env.PIXLAB_API_KEY}))
      const image = await result.promise
      return response.status(200).json({image})
    } catch { return response.status(502).json({error:'BACKGROUND_REMOVAL_FAILED'}) }
  }
}
