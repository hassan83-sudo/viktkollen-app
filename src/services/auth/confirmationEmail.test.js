import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { defaultLanguageCode, getLanguageDefinition, supportedLanguageCodes } from '../../i18n/languages.js'
import {
  CONFIRMATION_EMAIL_ACCENT,
  CONFIRMATION_EMAIL_BACKGROUND,
  CONFIRMATION_EMAIL_LOCALES,
  CONFIRMATION_EMAIL_LOGO_URL,
  CONFIRMATION_URL_PLACEHOLDER,
  buildConfirmationEmailHtmlTemplate,
  buildConfirmationEmailSubjectTemplate,
  renderConfirmationEmailHtml,
  resolveConfirmationEmailLocale,
} from './confirmationEmail.js'

describe('multilingual confirmation email', () => {
  it('reuses the language registry and falls back to Swedish', () => {
    for (const code of CONFIRMATION_EMAIL_LOCALES) {
      expect(supportedLanguageCodes).toContain(code)
      expect(resolveConfirmationEmailLocale(code)).toBe(code)
    }
    expect(resolveConfirmationEmailLocale('es-MX')).toBe('es')
    expect(resolveConfirmationEmailLocale('zh')).toBe('zh-CN')
    expect(resolveConfirmationEmailLocale('de')).toBe(defaultLanguageCode)
    expect(resolveConfirmationEmailLocale('')).toBe('sv')
    expect(getLanguageDefinition('ar').direction).toBe('rtl')
  })

  it('keeps one shared InfoOnTheGo layout, the confirmation link and Arabic RTL', () => {
    const arabic = renderConfirmationEmailHtml({ languageCode: 'ar' })
    const swedish = renderConfirmationEmailHtml({ languageCode: 'sv' })
    const english = renderConfirmationEmailHtml({
      languageCode: 'en',
      confirmationUrl: 'https://viktkollen-app.vercel.app/#access_token=example',
    })

    expect(arabic).toContain('dir="rtl"')
    expect(arabic).toContain('lang="ar"')
    expect(arabic).toContain('تأكيد البريد الإلكتروني')
    expect(swedish).toContain('dir="ltr"')
    expect(swedish).toContain(CONFIRMATION_URL_PLACEHOLDER)
    expect(english).toContain('https://viktkollen-app.vercel.app/#access_token=example')
    expect(english).not.toContain(CONFIRMATION_URL_PLACEHOLDER)

    for (const html of [arabic, swedish, english]) {
      expect(html).toContain(CONFIRMATION_EMAIL_LOGO_URL)
      expect(html).toContain(CONFIRMATION_EMAIL_ACCENT)
      expect(html).toContain(CONFIRMATION_EMAIL_BACKGROUND)
      expect(html).toContain('alt="InfoOnTheGo"')
      expect(html).not.toMatch(/betal|provperiod|kvot|payment|trial|quota/i)
    }
  })

  it('uses the dark purple design, readable without images, with a centred button and support footer', () => {
    const html = renderConfirmationEmailHtml({ languageCode: 'en' })
    expect(html).toContain('>Confirm your email</h1>')
    expect(html).toContain('Welcome to InfoOnTheGo!')
    expect(html).toContain('>InfoOnTheGo</p>')
    expect(html).toMatch(/<td align="center" bgcolor="#7C3AED"[^>]*>\s*<a href="\{\{ \.ConfirmationURL \}\}"[^>]*color:#FFFFFF[^>]*>Confirm email<\/a>/)
    expect(html.indexOf('Confirm email</a>')).toBeLessThan(html.indexOf('safely ignore this email'))
    expect(html).toContain('mailto:support@appsonthego.se')
    expect(html).toContain('© 2026 AppsOnTheGo')
    expect(html).not.toMatch(/supabase|resend/i)
  })

  it('builds a Go template with Swedish as the final fallback', () => {
    const html = buildConfirmationEmailHtmlTemplate()
    const subject = buildConfirmationEmailSubjectTemplate()

    expect(html).toContain('{{ if eq .Data.locale "en" }}')
    expect(html).toContain('{{ if eq .Data.locale "ar" }}')
    expect(html).toContain('{{ if eq .Data.locale "es" }}')
    expect(html).toContain('{{ if eq .Data.locale "zh-CN" }}')
    expect(html).toContain('{{ if eq .Data.locale "zh-TW" }}')
    expect(html).toContain('Välkommen till InfoOnTheGo')
    expect(html.match(/\{\{ \.ConfirmationURL \}\}/g)?.length).toBe(CONFIRMATION_EMAIL_LOCALES.length)
    expect(html.endsWith('{{ end }}{{ end }}{{ end }}{{ end }}{{ end }}')).toBe(true)
    expect(subject).toContain('Bekräfta din e-post till InfoOnTheGo')
    expect(subject).toContain('Confirm your email for InfoOnTheGo')
    expect(readFileSync(new URL('../../../supabase/templates/confirmation.html', import.meta.url), 'utf8')).toBe(html)
  })

  it('does not change billing, trial or quota source files', () => {
    const auth = readFileSync(new URL('../authService.js', import.meta.url), 'utf8')
    expect(auth).toContain('options: {')
    expect(auth).toContain('locale')
    expect(auth).not.toMatch(/planId|quota|trial|price_minor/)
  })
})
