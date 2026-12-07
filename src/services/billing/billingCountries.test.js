import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  BILLING_COUNTRY_CODES,
  billingCountryName,
  billingCountryOptions,
  EU_OTHER_COUNTRY_CODES,
  filterBillingCountries,
  isPaymentCountryEnabled,
  normalizeCountryCode,
  PAYMENT_COUNTRY_CODES,
  salesRegion,
  suggestedBillingCountry,
} from './billingCountries.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const ledger = readFileSync(join(root, 'supabase/migrations/20261207140000_international_sales_tax_ledger.sql'), 'utf8')
const triggers = readFileSync(join(root, 'supabase/migrations/20261207140100_international_sales_log_triggers.sql'), 'utf8')

describe('betalningsländer', () => {
  it('öppnar Sverige, övriga EU, Norge och Schweiz men inte länder med oklara skatteregler', () => {
    expect(EU_OTHER_COUNTRY_CODES).toHaveLength(26)
    expect(EU_OTHER_COUNTRY_CODES).not.toContain('SE')
    for (const code of PAYMENT_COUNTRY_CODES) expect(isPaymentCountryEnabled(code)).toBe(true)
    for (const code of ['GB', 'US', 'IS', 'CA', 'AU', 'JP', 'XX', '', null]) expect(isPaymentCountryEnabled(code)).toBe(false)
    expect(isPaymentCountryEnabled(' se ')).toBe(true)
    expect(normalizeCountryCode('de')).toBe('DE')
    expect(normalizeCountryCode('ZZ')).toBe('')
  })

  it('delar in försäljningen i Sverige, Övriga EU och Utanför EU', () => {
    expect(salesRegion('SE')).toBe('SE')
    expect(salesRegion('FI')).toBe('EU')
    expect(salesRegion('NO')).toBe('NON_EU')
    expect(salesRegion('US')).toBe('NON_EU')
    expect(salesRegion('')).toBeNull()
  })

  it('har samma öppna länder och EU-lista som databasen', () => {
    const single = [...ledger.matchAll(/\('([A-Z]{2})',\s*true/g)].map((match) => match[1])
    const euBlock = ledger.match(/from unnest\(array\[([^\]]+)\]\) as code/)[1]
    const eu = [...euBlock.matchAll(/'([A-Z]{2})'/g)].map((match) => match[1])
    expect([...eu].sort()).toEqual([...EU_OTHER_COUNTRY_CODES].sort())
    expect([...single, ...eu].sort()).toEqual([...PAYMENT_COUNTRY_CODES].sort())
    for (const code of EU_OTHER_COUNTRY_CODES) expect(ledger).toContain(`'${code}'`)
    expect(ledger).toMatch(/9968000/)
  })

  it('ger bara servicerollen åtkomst till försäljningsdata och nya funktioner', () => {
    for (const table of ['payment_countries', 'checkout_sale_context', 'customer_tax_residence', 'sale_records', 'sale_record_failures']) {
      expect(ledger).toMatch(new RegExp(`alter table billing\\.${table} enable row level security`))
      expect(ledger).toMatch(new RegExp(`revoke all on (table )?billing\\.${table} from [^;]*anon[^;]*authenticated`))
    }
    expect(ledger).not.toMatch(/grant [^;]* to (anon|authenticated|public)/i)
    expect(triggers).not.toMatch(/grant [^;]* to (anon|authenticated|public)/i)
    expect(triggers).not.toMatch(/drop trigger/i)
  })
})

describe('landsnamn och sökning', () => {
  it('visar hela landlistan på appens språk', () => {
    for (const [locale, name] of [['sv', 'Tyskland'], ['en', 'Germany'], ['de', 'Deutschland'], ['fr', 'Allemagne'], ['es', 'Alemania'], ['no', 'Tyskland'], ['fi', 'Saksa']]) {
      expect(billingCountryName('DE', locale)).toBe(name)
    }
    const options = billingCountryOptions('en')
    expect(options).toHaveLength(BILLING_COUNTRY_CODES.length)
    expect(options.find((option) => option.code === 'US')).toMatchObject({ enabled: false, name: 'United States' })
    expect(options.find((option) => option.code === 'SE')).toMatchObject({ enabled: true, name: 'Sweden' })
  })

  it('söker på namn, accentlöst, ISO-kod och svenska namn', () => {
    const fr = billingCountryOptions('fr')
    expect(filterBillingCountries(fr, 'suede', 'fr').map((option) => option.code)).toContain('SE')
    expect(filterBillingCountries(fr, 'no', 'fr').map((option) => option.code)).toContain('NO')
    expect(filterBillingCountries(fr, 'Sverige', 'fr').map((option) => option.code)).toEqual(['SE'])
    expect(filterBillingCountries(fr, '', 'fr')).toBe(fr)
  })

  it('föreslår Sverige för svenska kunder och annars språkets region', () => {
    expect(suggestedBillingCountry({ language: 'sv', navigatorLanguages: ['en-US'] })).toBe('SE')
    expect(suggestedBillingCountry({ language: 'de', navigatorLanguages: ['de-AT'] })).toBe('AT')
    expect(suggestedBillingCountry({ language: 'en', navigatorLanguages: ['en'] })).toBe('')
  })
})
