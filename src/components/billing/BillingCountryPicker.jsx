import { useId, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { billingCountryOptions, billingRegionOptions } from '../../services/billing/billingCountries.js'

export default function BillingCountryPicker({
  language = 'en',
  moreCountriesNote = '',
  onChange,
  onRegionChange,
  region = '',
  value = '',
}) {
  const id = useId()
  const { t } = useTranslation('settings')
  const options = useMemo(() => billingCountryOptions(language), [language])
  const selected = options.find((option) => option.code === value) || null
  const regions = selected ? billingRegionOptions(value, { enabledOnly: true }) : []
  const selectedRegion = regions.find((option) => option.code === region) || null

  return (
    <div className="plan-compare-country">
      <label htmlFor={`${id}-country`}>{t('billing.countryLabel')}</label>
      <select id={`${id}-country`} value={value} onChange={(event) => onChange?.(event.target.value)} required>
        <option value="">{t('billing.chooseCountry')}</option>
        {options.map((option) => (
          <option key={option.code} value={option.code}>
            {option.name}
          </option>
        ))}
      </select>
      {regions.length ? (
        <>
          <label htmlFor={`${id}-region`}>{t('billing.regionStateLabel')}</label>
          <select id={`${id}-region`} value={selectedRegion ? region : ''} onChange={(event) => onRegionChange?.(event.target.value)} required>
            <option value="">{t('billing.regionChooseState')}</option>
            {regions.map((option) => (
              <option key={option.code} value={option.code}>
                {option.name}
              </option>
            ))}
          </select>
        </>
      ) : null}
      <p>{moreCountriesNote || t('billing.moreCountries')}</p>
      <p>{t('billing.currencyNotice')}</p>
    </div>
  )
}
