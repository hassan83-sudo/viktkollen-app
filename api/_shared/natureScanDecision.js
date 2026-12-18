import { readFileSync } from 'node:fs'

const flags = JSON.parse(readFileSync(new URL('./natureScanFlags.json', import.meta.url), 'utf8'))

const BLOCKED = {
  human: { state: 'blocked', detail: 'People are not identified.' },
  fungus: { state: 'excluded', detail: 'Fungi are not included.' },
  food: { state: 'blocked', detail: 'Processed foods are not identified.' },
}

export const NATURE_SCAN_PROMPT = [
  'You are the image analysis for a nature scanner. You receive an image and no answer key.',
  'Identify the main subject if it is clearly an animal, insect, bird, fish, plant, tree, flower, fruit, vegetable, nut, seed, or flag.',
  'Identify raw fruit, vegetables, nuts and seeds.',
  'Block without naming anything if the main subject is a real person. Identify an animal even when the animal face or body is visible; do not block an animal as a person. Also block a fungus or a processed food.',
  'If the main subject is a flag and you are sure of the country, reply with status flag and iso as ISO 3166-1 alpha-2. Do not guess the country. A flag is not a species and must not be blocked.',
  'If the flag is unclear or could belong to several countries, reply uncertain.',
  'Processed food is cooked food, bread, pizza, candy, drinks, ready meals or packaged food.',
  'If you are not sure of the species or variety of an animal or plant, status must be uncertain and name, latin and description must be empty. Never guess a species name.',
  'For flag: leave name, latin, description and reason empty and fill in iso only.',
  'Reply with JSON on one line only:',
  '{"status":"identified|blocked|uncertain|flag","name":"","latin":"","description":"","reason":"human|fungus|food|","iso":""}',
  'For identified: English common name, scientific name when widely known, and one short grammatically correct English sentence.',
  'For blocked or uncertain: leave name, latin and description empty.',
].join(' ')

function textOf(value, max) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max)
}

export function uncertain() {
  return { state: 'uncertain', name: '', latin: '', detail: 'Cannot be identified with certainty.' }
}

function reasonKey(value) {
  const text = textOf(value, 40).toLowerCase()
  if (text.includes('human') || text.includes('person') || text.includes('männ') || text.includes('mann')) return 'human'
  if (text.includes('fungus') || text.includes('svamp') || text.includes('mushroom')) return 'fungus'
  if (text.includes('food') || text.includes('livs') || text.includes('processed')) return 'food'
  return ''
}

export function flagDecision(iso) {
  const country = flags.countries?.[String(iso || '').trim().toUpperCase()]
  if (!country?.name || !country.capital || !Number.isFinite(country.population) || !Number.isFinite(country.populationYear)) {
    return uncertain()
  }
  const cities = Array.isArray(country.cities)
    ? country.cities.slice(0, 5).filter((city) => city?.name && Number.isFinite(city.population) && Number.isFinite(city.year))
    : []
  return {
    state: 'identified',
    kind: 'flag',
    name: country.name,
    latin: '',
    detail: '',
    flag: country.flag || '',
    capital: country.capital,
    population: country.population,
    populationYear: country.populationYear,
    cities,
    source: 'Country population: World Bank, SP.POP.TOTL. City population: UN Statistics Division. The reference year is shown with each figure.',
  }
}

export function decisionFromModel(text) {
  const start = String(text || '').indexOf('{')
  const end = String(text || '').lastIndexOf('}')
  if (start < 0 || end <= start) return uncertain()
  let parsed
  try {
    parsed = JSON.parse(text.slice(start, end + 1))
  } catch {
    return uncertain()
  }
  if (parsed.status === 'flag') return flagDecision(parsed.iso)
  if (parsed.status === 'blocked') {
    const blocked = BLOCKED[reasonKey(parsed.reason || parsed.orsak)]
    if (!blocked) return uncertain()
    return { state: blocked.state, name: '', latin: '', detail: blocked.detail }
  }
  if (parsed.status !== 'identified') return uncertain()
  const name = textOf(parsed.name || parsed.namn, 80)
  if (!name) return uncertain()
  return {
    state: 'identified',
    name,
    latin: textOf(parsed.latin, 120),
    detail: textOf(parsed.description || parsed.beskrivning, 280) || 'No further description.',
  }
}

export function publicNatureScanResult(decision) {
  if (decision?.kind === 'flag') {
    return {
      ok: true,
      result: {
        state: 'identified',
        kind: 'flag',
        name: decision.name,
        latin: '',
        detail: '',
        flag: decision.flag || '',
        capital: decision.capital,
        population: decision.population,
        populationYear: decision.populationYear,
        cities: decision.cities || [],
        source: decision.source,
      },
    }
  }
  if (decision?.state === 'identified' && decision.name) {
    return {
      ok: true,
      result: {
        state: 'identified',
        name: decision.name,
        latin: decision.latin || '',
        detail: decision.detail || '',
      },
    }
  }
  if (decision?.state === 'blocked' || decision?.state === 'excluded') {
    return {
      ok: true,
      result: {
        state: decision.state,
        name: '',
        latin: '',
        detail: decision.detail,
      },
    }
  }
  return {
    ok: true,
    result: uncertain(),
  }
}
