// Short line above the buy button: price · period · VAT (where VAT is added),
// plus "renews automatically" when auto-renewal is chosen. It follows the
// chosen plan, country and payment option, in the country's own language,
// like the full purchase information below the button (CountryPurchaseNotice).
const WITH_VAT = {
  SE: ['30 dagar', 'Inklusive moms', 'Förnyas automatiskt'],
  ES: ['30 días', 'IVA incluido', 'Renovación automática'],
  PT: ['30 dias', 'IVA incluído', 'Renovação automática'],
  IT: ['30 giorni', 'IVA inclusa', 'Rinnovo automatico'],
  FR: ['30 jours', 'TVA incluse', 'Renouvellement automatique'],
  GR: ['30 ημέρες', 'Με ΦΠΑ', 'Αυτόματη ανανέωση'],
  CY: ['30 ημέρες', 'Με ΦΠΑ', 'Αυτόματη ανανέωση'],
  HR: ['30 dana', 'PDV uključen', 'Automatsko obnavljanje'],
  BG: ['30 дни', 'С ДДС', 'Автоматично подновяване'],
}
// No VAT or GST is added at checkout in these countries (see the purchase information).
const WITHOUT_VAT = {
  US: ['30 days', 'Renews automatically'],
  AU: ['30 days', 'Renews automatically'],
  NZ: ['30 days', 'Renews automatically'],
  AR: ['30 días', 'Renovación automática'],
}

export function purchaseSummary(country, price, autoRenewal = false) {
  if (!price) return ''
  const withVat = WITH_VAT[country]
  if (withVat) return [price, withVat[0], withVat[1], ...(autoRenewal ? [withVat[2]] : [])].join(' · ')
  const withoutVat = WITHOUT_VAT[country]
  if (withoutVat) return [price, withoutVat[0], ...(autoRenewal ? [withoutVat[1]] : [])].join(' · ')
  return ''
}
