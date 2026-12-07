import { useId, useMemo, useState } from 'react'
import { billingCountryOptions, filterBillingCountries } from '../../services/billing/billingCountries.js'

/**
 * Sökbar landlista. Namnen visas på appens språk (Intl.DisplayNames) och kan
 * sökas på det språket, på svenska eller med ISO-kod. Alla länder visas;
 * de där betalning ännu inte är öppen är markerade.
 */
export default function BillingCountryPicker({ language = 'sv', onChange, value = '' }) {
  const id = useId()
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
      <label htmlFor={`${id}-country`}>Vilket land bor du i?</label>
      <input
        aria-controls={`${id}-country`}
        aria-label="Sök land"
        autoComplete="country-name"
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Sök land"
        type="search"
        value={query}
      />
      <select id={`${id}-country`} value={value} onChange={(event) => onChange?.(event.target.value)}>
        <option value="">Välj land</option>
        {visible.map((option) => (
          <option key={option.code} value={option.code}>
            {option.enabled ? option.name : `${option.name} – betalning inte tillgänglig ännu`}
          </option>
        ))}
      </select>
      {query && visible.length === 0 ? <p role="status">Inget land matchar sökningen.</p> : null}
      {selected && !selected.enabled ? (
        <p role="status">Betalning från {selected.name} är inte öppen ännu. Vi öppnar fler länder när betalnings- och skattereglerna där är klarlagda.</p>
      ) : null}
      <p>Betalningen debiteras i svenska kronor (SEK). Din bank växlar automatiskt till din valuta och kan ta ut en valutaavgift, vanligtvis 0–3 %. Kontrollera villkoren hos din bank.</p>
    </div>
  )
}
