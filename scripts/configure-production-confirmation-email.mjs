import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import {
  buildConfirmationEmailHtmlTemplate,
  buildConfirmationEmailSubjectTemplate,
} from '../src/services/auth/confirmationEmail.js'

const PRODUCTION = 'bxmdlckrlwzdtcxnsqqr'
const STAGING = 'armtslzspuebmlysnooq'

function parseEnv(file) {
  const parsed = {}
  if (!existsSync(file)) return parsed
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim().replace(/^\uFEFF/, '')
    if (!t || t.startsWith('#') || !t.includes('=')) continue
    const i = t.indexOf('=')
    parsed[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^["']|["']$/g, '')
  }
  return parsed
}

function envValue(...names) {
  for (const name of names) {
    const value = typeof process.env[name] === 'string' ? process.env[name].trim() : ''
    if (value) return value
  }
  const files = ['.env.local', '.env.production.local']
  for (const file of files) {
    const env = parseEnv(file)
    for (const name of names) {
      const value = typeof env[name] === 'string' ? env[name].trim() : ''
      if (value) return value
    }
  }
  return ''
}

function loadCliAccessToken() {
  const files = [
    join(homedir(), '.supabase', 'access-token'),
    join(process.env.APPDATA || '', 'supabase', 'access-token'),
    join(process.env.LOCALAPPDATA || '', 'supabase', 'access-token'),
  ]
  for (const file of files) {
    if (!file || !existsSync(file)) continue
    const value = readFileSync(file, 'utf8').trim()
    if (value) return value
  }
  return ''
}

function projectRefFromUrl(url) {
  const match = String(url || '').match(/^https:\/\/([a-z0-9]+)\.supabase\.co/i)
  return match ? match[1].toLowerCase() : ''
}

async function request(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(`https://api.supabase.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: token,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const payload = await response.json().catch(() => ({}))
  return { ok: response.ok, status: response.status, payload }
}

const token = envValue('SUPABASE_ACCESS_TOKEN', 'SUPABASE_MANAGEMENT_TOKEN') || loadCliAccessToken()
const url = envValue('VITE_SUPABASE_URL', 'SUPABASE_URL', 'BILLING_PROD_SUPABASE_URL')
const ref = envValue('BILLING_PROD_PROJECT_REF') || projectRefFromUrl(url) || PRODUCTION

if (!token) {
  process.stdout.write('error: missing management token\n')
  process.exit(1)
}

if (ref === STAGING || ref !== PRODUCTION) {
  process.stdout.write(`error: refused non-production ref ${ref}\n`)
  process.exit(1)
}

const subject = buildConfirmationEmailSubjectTemplate()
const content = buildConfirmationEmailHtmlTemplate()

const current = await request(`/projects/${PRODUCTION}/config/auth`, { token })
if (!current.ok) {
  process.stdout.write(`error: read failed ${current.status}\n`)
  process.exit(1)
}

const updated = await request(`/projects/${PRODUCTION}/config/auth`, {
  token,
  method: 'PATCH',
  body: {
    mailer_subjects_confirmation: subject,
    mailer_templates_confirmation_content: content,
  },
})

if (!updated.ok) {
  process.stdout.write(`error: update failed ${updated.status}\n`)
  process.exit(1)
}

const verify = await request(`/projects/${PRODUCTION}/config/auth`, { token })
const savedSubject = verify.payload?.mailer_subjects_confirmation || ''
const savedContent = verify.payload?.mailer_templates_confirmation_content || ''
const ok = savedSubject === subject
  && savedContent.includes('{{ .ConfirmationURL }}')
  && savedContent.includes('dir="rtl"')
  && savedContent.includes('{{ if eq .Data.locale "ar" }}')
  && savedContent.includes('Välkommen till InfoOnTheGo!')

process.stdout.write(`project: ${PRODUCTION}\n`)
process.stdout.write(`status: ${ok ? 'configured' : 'mismatch'}\n`)
process.stdout.write(`confirmation_url: ${savedContent.includes('{{ .ConfirmationURL }}')}\n`)
process.stdout.write(`arabic_rtl: ${savedContent.includes('dir="rtl"')}\n`)
process.stdout.write(`swedish_fallback: ${savedContent.includes('Välkommen till InfoOnTheGo!')}\n`)
process.exit(ok ? 0 : 1)
