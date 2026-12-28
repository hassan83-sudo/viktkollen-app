import { useId, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { billingCountryName, billingCountryOptions, billingRegionOptions } from '../../services/billing/billingCountries.js'

export default function BillingCountryPicker({
  extraCountries = [],
  language = 'en',
  moreCountriesNote = '',
  currencyNote = '',
  // compact: the Subscriptions page (28 Dec 2026). Label and select on one row,
  // short currency line for Sweden, the future-countries note hidden for now.
  // Other countries show the same short line; PlanComparison moves the full
  // exchange and bank fee notice into Purchase information.
  compact = false,
  onChange,
  onRegionChange,
  region = '',
  value = '',
}) {
  const id = useId()
  const { t } = useTranslation('settings')
  // extraCountries: a time-limited test exception for this account only.
  const extraKey = extraCountries.join(',')
  const options = useMemo(() => {
    const base = billingCountryOptions(language)
    const added = (extraKey ? extraKey.split(',') : [])
      .filter((code) => !base.some((option) => option.code === code))
      .map((code) => ({ code, enabled: true, name: billingCountryName(code, language) }))
    return [...added, ...base]
  }, [language, extraKey])
  const selected = options.find((option) => option.code === value) || null
  const regions = selected ? billingRegionOptions(value, { enabledOnly: true }) : []
  const selectedRegion = regions.find((option) => option.code === region) || null

  return (
    <div className={`plan-compare-country${compact ? ' plan-compare-country--compact' : ''}`}>
      <label htmlFor={`${id}-country`}>{t(compact ? 'billing.countryOfResidence' : 'billing.countryLabel')}</label>
      {/* autoComplete off: the browser must not restore an old choice into the
          page behind React's back (form state restore on iPhone). */}
      <select id={`${id}-country`} value={value} onChange={(event) => onChange?.(event.target.value)} required autoComplete="off">
        <option value="">{t('billing.chooseCountry')}</option>
        {options.map((option) => (
          <option key={option.code} value={option.code}>
            {option.name}
          </option>
        ))}
      </select>
      {regions.length ? (
        <>
          <label htmlFor={`${id}-region`}>{t(compact ? 'billing.stateOfResidence' : 'billing.regionStateLabel')}</label>
          <select id={`${id}-region`} value={selectedRegion ? region : ''} onChange={(event) => onRegionChange?.(event.target.value)} required autoComplete="off">
            <option value="">{t('billing.regionChooseState')}</option>
            {regions.map((option) => (
              <option key={option.code} value={option.code}>
                {option.name}
              </option>
            ))}
          </select>
        </>
      ) : null}
      {compact ? null : <p>{moreCountriesNote || t('billing.moreCountries')}</p>}
      {/* Customers in Sweden pay in their own currency: no exchange note. */}
      {/* Compact: the same short line for every country; the full exchange and
          bank fee information is shown in Purchase information instead. */}
      <p className="plan-compare-country-currency">{currencyNote || t(compact ? 'billing.currencyShortSek' : value === 'SE' ? 'billing.currencyNoticeSweden' : 'billing.currencyNotice')}</p>
    </div>
  )
}
