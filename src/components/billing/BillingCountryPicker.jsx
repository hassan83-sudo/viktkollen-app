import { useId, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { MORE_COUNTRIES_MESSAGE, approvedCountryOptions, approvedRegionOptions } from '../../services/billing/customerEligibility.js'

/**
 * Landval vid köp. Bara godkända länder och delstater visas (samma lista som
 * billing.payment_countries/regions på servern). Ingen sökruta; i stället
 * en kort rad om att fler länder kommer.
 */
export default function BillingCountryPicker({ language = 'sv', onChange, onRegionChange, region = '', value = '' }) {
  const id = useId()
  const { t } = useTranslation('settings')
  const options = useMemo(() => approvedCountryOptions(language), [language])
  const selected = options.find((option) => option.code === value) || null
  const regions = selected ? approvedRegionOptions(value) : []
  const selectedRegion = regions.find((option) => option.code === region) || null

  return (
    <div className="plan-compare-country">
      <label htmlFor={`${id}-country`}>{t('billing.countryLabel')}</label>
      <select id={`${id}-country`} value={selected ? value : ''} onChange={(event) => onChange?.(event.target.value)}>
        <option value="">{t('billing.chooseCountry')}</option>
        {options.map((option) => (
          <option key={option.code} value={option.code}>{option.name}</option>
        ))}
      </select>
      {regions.length ? (
        <>
          <label htmlFor={`${id}-region`}>{t(value === 'US' ? 'billing.regionStateLabel' : 'billing.regionProvinceLabel')}</label>
          <select id={`${id}-region`} value={selectedRegion ? region : ''} onChange={(event) => onRegionChange?.(event.target.value)}>
            <option value="">{t(value === 'US' ? 'billing.regionChooseState' : 'billing.regionChooseProvince')}</option>
            {regions.map((option) => (
              <option key={option.code} value={option.code}>{option.name}</option>
            ))}
          </select>
        </>
      ) : null}
      <p>{MORE_COUNTRIES_MESSAGE}</p>
      <p>{t('billing.currencyNotice')}</p>
    </div>
  )
}
