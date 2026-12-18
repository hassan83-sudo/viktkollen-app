import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  BILLING_COUNTRY_CODES,
  BILLING_REGIONS,
  billingRegionOptions,
  billingCountryName,
  billingCountryOptions,
  EU_OTHER_COUNTRY_CODES,
  filterBillingCountries,
  isPaymentCountryEnabled,
  isPaymentMarketEnabled,
  normalizeCountryCode,
  normalizeRegionCode,
  PAYMENT_COUNTRY_CODES,
  regionRequired,
  salesRegion,
  suggestedBillingCountry,
} from './billingCountries.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const ledger = readFileSync(join(root, 'supabase/migrations/20261207140000_international_sales_tax_ledger.sql'), 'utf8')
const triggers = readFileSync(join(root, 'supabase/migrations/20261207140100_international_sales_log_triggers.sql'), 'utf8')
const expansion = readFileSync(join(root, 'supabase/migrations/20261208120000_international_expansion_regions.sql'), 'utf8')

const US_OPEN = 'AL AK AZ CA CO DE FL ID IL IN IA KS KY LA ME MA MS MO MT NH NM NC ND OK OR PA SC SD TN TX UT WA WI WY'.split(' ')
const CA_OPEN = 'AB ON NS NB NL PE YT NU NT'.split(' ')

describe('betalningsländer', () => {
  it('öppnar verifierade marknader men inte länder med oklara skatteregler', () => {
    expect(EU_OTHER_COUNTRY_CODES).toHaveLength(26)
    expect(EU_OTHER_COUNTRY_CODES).not.toContain('SE')
    for (const code of PAYMENT_COUNTRY_CODES) expect(isPaymentCountryEnabled(code)).toBe(true)
    for (const code of ['IS', 'LI', 'UA', 'QA', 'KW', 'SG', 'MY', 'PH', 'TW', 'HK', 'ZA', 'BW', 'AU', 'NZ', 'US', 'CA']) {
      expect(isPaymentCountryEnabled(code)).toBe(true)
    }
    for (const code of ['GB', 'EG', 'NG', 'AR', 'PY', 'JP', 'TH', 'CN', 'IN', 'BR', 'XX', '', null]) {
      expect(isPaymentCountryEnabled(code)).toBe(false)
    }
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
    const single = [...ledger.matchAll(/\('([A-Z]{2})',\s*true/g), ...expansion.matchAll(/\('([A-Z]{2})',\s*true/g)]
      .map((match) => match[1])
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
    expect(options.find((option) => option.code === 'US')).toMatchObject({ enabled: true, name: 'United States' })
    expect(options.find((option) => option.code === 'JP')).toMatchObject({ enabled: false, name: 'Japan' })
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

describe('delstater och provinser', () => {
  it('kräver region för USA och Kanada och öppnar bara de beslutade', () => {
    expect(regionRequired('US')).toBe(true)
    expect(regionRequired('ca')).toBe(true)
    expect(regionRequired('SE')).toBe(false)
    expect(BILLING_REGIONS.US.filter((region) => region.enabled).map((region) => region.code.slice(3)).sort()).toEqual([...US_OPEN].sort())
    expect(BILLING_REGIONS.CA.filter((region) => region.enabled).map((region) => region.code.slice(3)).sort()).toEqual([...CA_OPEN].sort())
    expect(BILLING_REGIONS.US).toHaveLength(57)
    expect(billingRegionOptions('CA')).toHaveLength(13)
    expect(billingRegionOptions('SE')).toEqual([])
  })

  it('godkänner bara öppna regioner och ingen region utanför USA och Kanada', () => {
    expect(isPaymentMarketEnabled('US', 'US-TX')).toBe(true)
    expect(isPaymentMarketEnabled('US', 'TX')).toBe(true)
    for (const region of ['US-NY', 'US-DC', 'US-PR', 'US-ZZ', 'CA-ON', '', null]) expect(isPaymentMarketEnabled('US', region)).toBe(false)
    expect(isPaymentMarketEnabled('CA', 'CA-ON')).toBe(true)
    for (const region of ['CA-QC', 'CA-BC', 'CA-MB', 'CA-SK', 'US-TX', '']) expect(isPaymentMarketEnabled('CA', region)).toBe(false)
    expect(isPaymentMarketEnabled('SE', '')).toBe(true)
    expect(isPaymentMarketEnabled('SE', 'US-TX')).toBe(false)
    expect(isPaymentMarketEnabled('JP', '')).toBe(false)
    expect(normalizeRegionCode('US', 'tx')).toBe('US-TX')
    expect(normalizeRegionCode('US', 'CA-ON')).toBe('')
    expect(normalizeRegionCode('SE', 'TX')).toBe('')
  })

  it('har samma regioner som databasen', () => {
    for (const region of Object.values(BILLING_REGIONS).flat()) {
      const code = region.code.slice(3)
      expect(expansion).toContain(`('${code}', '${region.name}'`)
    }
    const caOpen = [...expansion.matchAll(/\('([A-Z]{2})', '[^']+', true,/g)].map((match) => match[1])
    expect(caOpen.sort()).toEqual([...CA_OPEN].sort())
  })

  it('migrationen spärrar beslutade länder och ger ingen kundroll åtkomst', () => {
    for (const code of ['EG', 'NG', 'AR', 'PY', 'JP', 'TH', 'CN', 'IN', 'BR']) expect(expansion).toMatch(new RegExp(`\\('${code}', false,`))
    expect(expansion).toMatch(/alter table billing\.payment_regions enable row level security/)
    expect(expansion).toMatch(/revoke all on billing\.payment_regions from public, anon, authenticated, service_role/)
    expect(expansion).not.toMatch(/grant [^;]* to (anon|authenticated|public)/i)
    expect(expansion).not.toMatch(/\b(drop table|drop column|delete from|truncate)\b/i)
    expect(expansion).toMatch(/raise exception 'renewal_attempt_conflict: market_tax_review_required'/)
  })
})
