const localeFor = {
  sv: 'sv-SE',
  en: 'en-GB',
  es: 'es-ES',
  ar: 'ar',
  'zh-CN': 'zh-CN',
}

export function formatSupportDateTime(value, language = 'sv') {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const locale = localeFor[language] || language || 'sv-SE'
  const datePart = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date)
  const timePart = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date).replace(/:/g, '.')
  if (language === 'sv') return `${datePart}, kl. ${timePart}`
  return `${datePart}, ${timePart}`
}
