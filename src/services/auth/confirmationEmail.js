import { defaultLanguageCode, getLanguageDefinition, normalizeLanguageCode } from '../../i18n/languages.js'

export const CONFIRMATION_EMAIL_LOCALES = Object.freeze(['sv', 'en', 'ar', 'es', 'zh-CN', 'zh-TW'])
export const CONFIRMATION_EMAIL_LOGO_URL = 'https://infoonthego.vercel.app/icons/infoonthego-v20261223-192.png'
export const CONFIRMATION_EMAIL_ACCENT = '#7C3AED'
export const CONFIRMATION_EMAIL_BACKGROUND = '#0B1020'
export const CONFIRMATION_EMAIL_SUPPORT = 'support@appsonthego.se'
export const CONFIRMATION_EMAIL_FOOTER = '© 2026 AppsOnTheGo'
export const CONFIRMATION_URL_PLACEHOLDER = '{{ .ConfirmationURL }}'

const COPY = Object.freeze({
  sv: {
    subject: 'Bekräfta din e-post till InfoOnTheGo',
    heading: 'Bekräfta din e-post',
    welcome: 'Välkommen till InfoOnTheGo!',
    body: 'Bekräfta din e-postadress för att aktivera ditt konto och börja använda InfoOnTheGo.',
    button: 'Bekräfta e-post',
    footer: 'Om du inte skapade det här kontot kan du lugnt ignorera mejlet.',
    help: 'Behöver du hjälp?',
  },
  en: {
    subject: 'Confirm your email for InfoOnTheGo',
    heading: 'Confirm your email',
    welcome: 'Welcome to InfoOnTheGo!',
    body: 'Confirm your email address to activate your account and start using InfoOnTheGo.',
    button: 'Confirm email',
    footer: 'If you did not create this account, you can safely ignore this email.',
    help: 'Need help?',
  },
  ar: {
    subject: 'أكد بريدك الإلكتروني في InfoOnTheGo',
    heading: 'أكد بريدك الإلكتروني',
    welcome: 'مرحبًا بك في InfoOnTheGo!',
    body: 'أكد عنوان بريدك الإلكتروني لتفعيل حسابك والبدء في استخدام InfoOnTheGo.',
    button: 'تأكيد البريد الإلكتروني',
    footer: 'إذا لم تُنشئ هذا الحساب، يمكنك تجاهل هذه الرسالة بأمان.',
    help: 'هل تحتاج إلى مساعدة؟',
  },
  es: {
    subject: 'Confirma tu correo de InfoOnTheGo',
    heading: 'Confirma tu correo',
    welcome: '¡Bienvenido a InfoOnTheGo!',
    body: 'Confirma tu dirección de correo para activar tu cuenta y empezar a usar InfoOnTheGo.',
    button: 'Confirmar correo',
    footer: 'Si no creaste esta cuenta, puedes ignorar este correo con tranquilidad.',
    help: '¿Necesitas ayuda?',
  },
  'zh-CN': {
    subject: '确认你的 InfoOnTheGo 邮箱',
    heading: '确认你的邮箱',
    welcome: '欢迎使用 InfoOnTheGo！',
    body: '确认你的电子邮箱地址，以激活账户并开始使用 InfoOnTheGo。',
    button: '确认邮箱',
    footer: '如果你没有创建此账户，可以放心忽略这封邮件。',
    help: '需要帮助？',
  },
  'zh-TW': {
    subject: '確認你的 InfoOnTheGo 電子郵件',
    heading: '確認你的電子郵件',
    welcome: '歡迎使用 InfoOnTheGo！',
    body: '確認你的電子郵件地址，以啟用帳戶並開始使用 InfoOnTheGo。',
    button: '確認電子郵件',
    footer: '如果你沒有建立此帳戶，可以放心忽略這封郵件。',
    help: '需要協助嗎？',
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
  const safeUrl = confirmationUrl === CONFIRMATION_URL_PLACEHOLDER
    ? CONFIRMATION_URL_PLACEHOLDER
    : escapeHtml(confirmationUrl)

  // Table layout with inline styles and bgcolor attributes for Outlook and Gmail.
  // Everything important is text, so the mail reads the same when images are blocked.
  const font = "font-family:Arial,'Helvetica Neue',Helvetica,sans-serif;"
  return `<!DOCTYPE html>
<html lang="${escapeHtml(locale)}" dir="${direction}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="dark light" />
  <meta name="supported-color-schemes" content="dark light" />
  <title>${escapeHtml(copy.subject)}</title>
</head>
<body style="margin:0;padding:0;background:${CONFIRMATION_EMAIL_BACKGROUND};" bgcolor="${CONFIRMATION_EMAIL_BACKGROUND}">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(copy.body)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${CONFIRMATION_EMAIL_BACKGROUND}" style="background:${CONFIRMATION_EMAIL_BACKGROUND};">
    <tr>
      <td align="center" style="padding:32px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#151C2F" style="max-width:560px;background:#151C2F;border:1px solid #2A3550;border-radius:24px;">
          <tr>
            <td align="center" dir="${direction}" style="padding:36px 28px 32px;text-align:center;${font}color:#FFFFFF;">
              <img src="${CONFIRMATION_EMAIL_LOGO_URL}" width="56" height="56" alt="InfoOnTheGo" style="display:block;margin:0 auto 12px;width:56px;height:56px;border:0;border-radius:14px;${font}font-size:12px;color:#C4B5FD;" />
              <p style="margin:0 0 24px;${font}font-size:28px;line-height:34px;font-weight:700;color:#FFFFFF;">InfoOnTheGo</p>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto 22px;">
                <tr>
                  <td width="72" height="72" align="center" valign="middle" bgcolor="#2A1F4D" style="width:72px;height:72px;border-radius:36px;background:#2A1F4D;${font}font-size:32px;line-height:72px;color:#C4B5FD;">&#9993;</td>
                </tr>
              </table>
              <h1 style="margin:0 0 14px;${font}font-size:28px;line-height:34px;font-weight:700;color:#FFFFFF;">${escapeHtml(copy.heading)}</h1>
              <p style="margin:0 0 10px;${font}font-size:19px;line-height:26px;font-weight:700;color:#E2E8F0;">${escapeHtml(copy.welcome)}</p>
              <p style="margin:0 0 28px;${font}font-size:16px;line-height:24px;color:#E2E8F0;">${escapeHtml(copy.body)}</p>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;">
                <tr>
                  <td align="center" bgcolor="${CONFIRMATION_EMAIL_ACCENT}" style="border-radius:12px;background:${CONFIRMATION_EMAIL_ACCENT};">
                    <a href="${safeUrl}" target="_blank" style="display:inline-block;padding:16px 36px;${font}font-size:17px;line-height:20px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:12px;">${escapeHtml(copy.button)}</a>
                  </td>
                </tr>
              </table>
              <p style="margin:24px 0 0;${font}font-size:14px;line-height:21px;color:#CBD5E1;">${escapeHtml(copy.footer)}</p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 20px;">
                <tr><td height="1" bgcolor="#2A3550" style="height:1px;line-height:1px;font-size:1px;background:#2A3550;">&nbsp;</td></tr>
              </table>
              <p style="margin:0 0 10px;${font}font-size:15px;line-height:22px;color:#A5C8FF;">${escapeHtml(copy.help)} <a href="mailto:${CONFIRMATION_EMAIL_SUPPORT}" style="color:#A5C8FF;text-decoration:underline;">${CONFIRMATION_EMAIL_SUPPORT}</a></p>
              <p style="margin:0;${font}font-size:13px;line-height:20px;color:#94A3B8;">${escapeHtml(CONFIRMATION_EMAIL_FOOTER)}</p>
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
