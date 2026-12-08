import { useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { billingCountryOptions, filterBillingCountries } from '../../services/billing/billingCountries.js'

/**
 * Sökbar landlista. Namnen visas på appens språk (Intl.DisplayNames) och kan
 * sökas på det språket, på svenska eller med ISO-kod. Alla länder visas;
 * de där betalning ännu inte är öppen är markerade.
 */
export default function BillingCountryPicker({ language = 'sv', onChange, value = '' }) {
  const id = useId()
  const { t } = useTranslation('settings')
  const [query, setQuery] = useState('')
  const options = useMemo(() => billingCountryOptions(language), [language])
  const visible = useMemo(() => {
    const filtered = filterBillingCountries(options, query, language)
    // Det valda landet ligger kvar i listan även när sökningen inte träffar det.
    if (value && !filtered.some((option) => option.code === value)) {
      const selected = options.find((option) => option.code === value)
      return selected ? [selected, ...filtered] : filtered
    }
    return filtered
  }, [language, options, query, value])
  const selected = options.find((option) => option.code === value) || null

  return (
    <div className="plan-compare-country">
      <label htmlFor={`${id}-country`}>{t('billing.countryLabel')}</label>
      <input
        aria-controls={`${id}-country`}
        aria-label={t('billing.searchCountryAria')}
        autoComplete="country-name"
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t('billing.searchCountry')}
        type="search"
        value={query}
      />
      <select id={`${id}-country`} value={value} onChange={(event) => onChange?.(event.target.value)}>
        <option value="">{t('billing.chooseCountry')}</option>
        {visible.map((option) => (
          <option key={option.code} value={option.code}>
            {option.enabled ? option.name : t('billing.countryPaymentUnavailable', { country: option.name })}
          </option>
        ))}
      </select>
      {query && visible.length === 0 ? <p role="status">{t('billing.noCountryMatch')}</p> : null}
      {selected && !selected.enabled ? (
        <p role="status">{t('billing.countryNotOpen', { country: selected.name })}</p>
      ) : null}
      <p>{t('billing.currencyNotice')}</p>
    </div>
  )
}
