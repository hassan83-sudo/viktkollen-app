import { defaultLanguageCode, getLanguageDefinition, normalizeLanguageCode } from '../../i18n/languages.js'

export const CONFIRMATION_EMAIL_LOCALES = Object.freeze(['sv', 'en', 'ar', 'es', 'zh-CN', 'zh-TW'])
export const CONFIRMATION_EMAIL_LOGO_URL = 'https://viktkollen-app.vercel.app/pwa-icon-192.png'
export const CONFIRMATION_EMAIL_ACCENT = '#168b9c'
export const CONFIRMATION_EMAIL_BACKGROUND = '#030711'
export const CONFIRMATION_URL_PLACEHOLDER = '{{ .ConfirmationURL }}'

const COPY = Object.freeze({
  sv: {
    subject: 'Bekräfta din e-post till InfoOnTheGo',
    heading: 'Välkommen till InfoOnTheGo',
    body: 'Klicka på knappen för att bekräfta din e-postadress och öppna appen.',
    button: 'Bekräfta e-post',
    footer: 'Om du inte skapade kontot kan du ignorera det här mejlet.',
  },
  en: {
    subject: 'Confirm your email for InfoOnTheGo',
    heading: 'Welcome to InfoOnTheGo',
    body: 'Tap the button to confirm your email address and open the app.',
    button: 'Confirm email',
    footer: 'If you did not create this account, you can ignore this email.',
  },
  ar: {
    subject: 'أكد بريدك الإلكتروني في InfoOnTheGo',
    heading: 'مرحبًا بك في InfoOnTheGo',
    body: 'اضغط على الزر لتأكيد بريدك الإلكتروني وفتح التطبيق.',
    button: 'تأكيد البريد الإلكتروني',
    footer: 'إذا لم تُنشئ هذا الحساب يمكنك تجاهل هذه الرسالة.',
  },
  es: {
    subject: 'Confirma tu correo de InfoOnTheGo',
    heading: 'Bienvenido a InfoOnTheGo',
    body: 'Pulsa el botón para confirmar tu correo electrónico y abrir la aplicación.',
    button: 'Confirmar correo',
    footer: 'Si no creaste esta cuenta, puedes ignorar este correo.',
  },
  'zh-CN': {
    subject: '确认你的 InfoOnTheGo 邮箱',
    heading: '欢迎使用 InfoOnTheGo',
    body: '点击按钮确认你的电子邮箱并打开应用。',
    button: '确认邮箱',
    footer: '如果你没有创建此账户，可以忽略这封邮件。',
  },
  'zh-TW': {
    subject: '確認你的 InfoOnTheGo 電子郵件',
    heading: '歡迎使用 InfoOnTheGo',
    body: '點選按鈕確認你的電子郵件並開啟應用程式。',
    button: '確認電子郵件',
    footer: '如果你沒有建立此帳戶，可以忽略這封郵件。',
  },
})

export function resolveConfirmationEmailLocale(input) {
  const code = normalizeLanguageCode(input)
  return CONFIRMATION_EMAIL_LOCALES.includes(code) ? code : defaultLanguageCode
}

export function getConfirmationEmailCopy(input) {
  return COPY[resolveConfirmationEmailLocale(input)]
}

function escapeHtml(value) {
  return String(value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

export function renderConfirmationEmailHtml({
  languageCode,
  confirmationUrl = CONFIRMATION_URL_PLACEHOLDER,
} = {}) {
  const locale = resolveConfirmationEmailLocale(languageCode)
  const copy = COPY[locale]
  const direction = getLanguageDefinition(locale).direction === 'rtl' ? 'rtl' : 'ltr'
  const align = direction === 'rtl' ? 'right' : 'left'
  const safeUrl = confirmationUrl === CONFIRMATION_URL_PLACEHOLDER
    ? CONFIRMATION_URL_PLACEHOLDER
    : escapeHtml(confirmationUrl)

  return `<!DOCTYPE html>
<html lang="${escapeHtml(locale)}" dir="${direction}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(copy.subject)}</title>
</head>
<body style="margin:0;padding:0;background:${CONFIRMATION_EMAIL_BACKGROUND};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CONFIRMATION_EMAIL_BACKGROUND};padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#09101f;border:1px solid rgba(22,139,156,0.35);border-radius:18px;overflow:hidden;">
          <tr>
            <td style="padding:28px 28px 16px;text-align:center;background:linear-gradient(180deg,#0c3a42, #09101f);">
              <img src="${CONFIRMATION_EMAIL_LOGO_URL}" width="72" height="72" alt="InfoOnTheGo" style="display:block;margin:0 auto 12px;border-radius:16px;" />
              <p style="margin:0;font:700 13px/1.4 Arial,sans-serif;letter-spacing:0.08em;color:${CONFIRMATION_EMAIL_ACCENT};">InfoOnTheGo</p>
            </td>
          </tr>
          <tr>
            <td dir="${direction}" style="padding:8px 28px 32px;font:16px/1.55 Arial,sans-serif;color:#fbfdff;text-align:${align};">
              <h1 style="margin:0 0 12px;font:700 24px/1.3 Arial,sans-serif;color:#fbfdff;">${escapeHtml(copy.heading)}</h1>
              <p style="margin:0 0 24px;color:rgba(225,233,255,0.86);">${escapeHtml(copy.body)}</p>
              <table role="presentation" cellpadding="0" cellspacing="0" align="${align}">
                <tr>
                  <td style="border-radius:12px;background:${CONFIRMATION_EMAIL_ACCENT};">
                    <a href="${safeUrl}" style="display:inline-block;padding:14px 22px;font:700 16px/1 Arial,sans-serif;color:#ffffff;text-decoration:none;">${escapeHtml(copy.button)}</a>
                  </td>
                </tr>
              </table>
              <p style="margin:24px 0 0;font:13px/1.5 Arial,sans-serif;color:rgba(225,233,255,0.62);">${escapeHtml(copy.footer)}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

export function buildConfirmationEmailSubjectTemplate() {
  const branches = CONFIRMATION_EMAIL_LOCALES.filter((code) => code !== defaultLanguageCode)
    .map((code) => `{{ if eq .Data.locale "${code}" }}${COPY[code].subject}{{ else }}`)
    .join('')
  const closes = '{{ end }}'.repeat(CONFIRMATION_EMAIL_LOCALES.length - 1)
  return `${branches}${COPY[defaultLanguageCode].subject}${closes}`
}

export function buildConfirmationEmailHtmlTemplate() {
  const branches = CONFIRMATION_EMAIL_LOCALES.filter((code) => code !== defaultLanguageCode)
    .map((code) => `{{ if eq .Data.locale "${code}" }}${renderConfirmationEmailHtml({ languageCode: code })}{{ else }}`)
    .join('')
  const closes = '{{ end }}'.repeat(CONFIRMATION_EMAIL_LOCALES.length - 1)
  return `${branches}${renderConfirmationEmailHtml({ languageCode: defaultLanguageCode })}${closes}`
}
