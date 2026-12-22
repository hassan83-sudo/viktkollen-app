import { useId } from 'react'
import {
  MORE_COUNTRIES_MESSAGE,
  approvedCountryOptions,
  approvedRegionOptions,
  regionNeeded,
} from '../../services/billing/customerEligibility.js'

// Obligatorisk 18+-bekräftelse och landsval. Bara godkända länder och
// delstater visas; det finns ingen sökruta.
export default function EligibilityFields({ value, onChange, disabled = false, language = 'en' }) {
  const id = useId()
  const countries = approvedCountryOptions(language)
  const regions = regionNeeded(value.country) ? approvedRegionOptions(value.country) : []
  const update = (patch) => onChange({ ...value, ...patch })

  return (
    <div className="eligibility-fields">
      <label className="field" htmlFor={`${id}-country`}>
        <span>Country</span>
        <select
          id={`${id}-country`}
          required
          disabled={disabled}
          value={value.country}
          onChange={(event) => update({ country: event.target.value, region: '' })}
        >
          <option value="">Choose country</option>
          {countries.map((option) => <option key={option.code} value={option.code}>{option.name}</option>)}
        </select>
      </label>
      {regions.length ? (
        <label className="field" htmlFor={`${id}-region`}>
          <span>State</span>
          <select
            id={`${id}-region`}
            required
            disabled={disabled}
            value={value.region}
            onChange={(event) => update({ region: event.target.value })}
          >
            <option value="">Choose state</option>
            {regions.map((option) => <option key={option.code} value={option.code}>{option.name}</option>)}
          </select>
        </label>
      ) : null}
      <p className="welcome-note">{MORE_COUNTRIES_MESSAGE}</p>
      <label className="eligibility-age">
        <input
          type="checkbox"
          required
          disabled={disabled}
          checked={value.adultConfirmed === true}
          onChange={(event) => update({ adultConfirmed: event.target.checked })}
        />
        <span>I confirm that I am 18 years or older. Info on the go is only for adults.</span>
      </label>
    </div>
  )
}
