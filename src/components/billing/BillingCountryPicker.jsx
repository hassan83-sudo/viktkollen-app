import { useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { billingCountryOptions, billingRegionOptions, filterBillingCountries } from '../../services/billing/billingCountries.js'

/**
 * Sökbar landlista. Namnen visas på appens språk (Intl.DisplayNames) och kan
 * sökas på det språket, på svenska eller med ISO-kod. Alla länder visas;
 * de där betalning ännu inte är öppen är markerade. För USA och Kanada väljs
 * även delstat, provins eller territorium (officiella engelska namn).
 */
export default function BillingCountryPicker({ language = 'sv', onChange, onRegionChange, region = '', value = '' }) {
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
  const regions = selected?.enabled ? billingRegionOptions(value) : []
  const selectedRegion = regions.find((option) => option.code === region) || null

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
      {regions.length ? (
        <>
          <label htmlFor={`${id}-region`}>{t(value === 'US' ? 'billing.regionStateLabel' : 'billing.regionProvinceLabel')}</label>
          <select id={`${id}-region`} value={selectedRegion ? region : ''} onChange={(event) => onRegionChange?.(event.target.value)}>
            <option value="">{t(value === 'US' ? 'billing.regionChooseState' : 'billing.regionChooseProvince')}</option>
            {regions.map((option) => (
              <option key={option.code} value={option.code}>
                {option.enabled ? option.name : `${option.name} – ${t('billing.regionPaymentUnavailable')}`}
              </option>
            ))}
          </select>
          {selectedRegion && !selectedRegion.enabled ? (
            <p role="status">{t('billing.regionNotOpen', { region: selectedRegion.name })}</p>
          ) : null}
        </>
      ) : null}
      <p>{t('billing.currencyNotice')}</p>
    </div>
  )
}
