import { readFileSync } from 'node:fs'

const flags = JSON.parse(readFileSync(new URL('./natureScanFlags.json', import.meta.url), 'utf8'))

const BLOCKED = {
  human: { state: 'blocked', detail: 'People are not identified.' },
  fungus: { state: 'excluded', detail: 'Fungi are not included.' },
  food: { state: 'blocked', detail: 'Processed foods are not identified.' },
}

export const NATURE_SCAN_PROMPT = [
  'You are the image analysis for a nature scanner. You receive an image and no answer key.',
  'Identify the main subject if it is clearly an animal, insect, bird, fish, plant, tree, flower, raw fruit, berry, vegetable, nut, seed, or a national flag.',
  'Block without naming anything if the main subject is a real person. Identify an animal even when the animal face or body is visible; do not block an animal as a person. Also block a fungus or a processed food.',
  'Processed food is cooked food, bread, pizza, candy, drinks, ready meals or packaged food.',
  'If the main subject is a flag and you are sure of the country, reply with status flag and iso as ISO 3166-1 alpha-2. Do not guess the country. If the flag is unclear or could belong to several countries, reply uncertain.',
  'For an animal or plant, name the most specific taxon you are sure of. Use rank species only when the photo is enough to be sure of the exact species; then give the English common name of that species and its accepted scientific binomial (Genus species), and make sure both names refer to the same species.',
  'Prefer the specific species name over a general name when you are sure, for example Atlantic salmon (Salmo salar), not Salmon.',
  'If you are only sure of a broader group (for example salmon, a butterfly, an oak), use rank group, give the group name and the genus or family in latin if you are sure, and never pick a species. Never guess a species.',
  'For raw fruit, vegetables, nuts and seeds, rank species requires the scientific binomial of the plant it comes from; otherwise use rank group.',
  'If you cannot name even a group with certainty, status must be uncertain and all text fields empty.',
  'category is animal (animals, birds, fish, insects), plant (plants, trees, flowers) or produce (raw fruit, berries, vegetables, nuts, seeds).',
  'Facts must be well-established and in plain English sentences. Leave a fact empty when you are not sure; never invent a fact.',
  'For rank group fill only about and the safety field; leave the other facts empty.',
  'Safety (animal and produce) and toxicity (plant) state known venom, toxicity, danger, look-alike risks and relevant allergens (for example peanut allergy). Never state that something is safe to eat, edible without risk, harmless or non-toxic.',
  'Use only the fact fields for the category: animal: habitat, distribution, size, lifespan, diet, safety, interestingFacts. plant: habitat, distribution, size, floweringSeason, lifespan, toxicity, interestingFacts. produce: origin, distribution, growingSeason, appearance, safety, interestingFacts.',
  'about is up to three sentences with description and key features. Each fact is up to two sentences.',
  'For flag: fill iso and flagFacts with one or two well-established, not time-sensitive facts about the country; leave everything else empty.',
  'For blocked: fill reason only. For uncertain: leave all text empty.',
  'Reply with JSON on one line only, no markdown:',
  '{"status":"identified|blocked|uncertain|flag","reason":"human|fungus|food|","iso":"","category":"animal|plant|produce","rank":"species|group","name":"","latin":"","about":"","facts":{"habitat":"","distribution":"","size":"","lifespan":"","diet":"","floweringSeason":"","toxicity":"","origin":"","growingSeason":"","appearance":"","safety":"","interestingFacts":""},"flagFacts":""}',
].join(' ')

export const NATURE_FACT_KEYS = Object.freeze({
  animal: ['habitat', 'distribution', 'size', 'lifespan', 'diet', 'safety', 'interestingFacts'],
  plant: ['habitat', 'distribution', 'size', 'floweringSeason', 'lifespan', 'toxicity', 'interestingFacts'],
  produce: ['origin', 'distribution', 'growingSeason', 'appearance', 'safety', 'interestingFacts'],
})

const SAFETY_KEYS = new Set(['safety', 'toxicity'])
// A claim that something is safe is never shown; the app shows its own caution instead.
const SAFETY_CLAIM = /\b(safe to (eat|consume|touch|handle)|completely safe|perfectly safe|totally safe|is safe|are safe|harmless|non-?toxic|not (poisonous|toxic|venomous|dangerous)|no known (toxicity|danger|risk))\b/i
const BINOMIAL = /^[A-Z][a-z]+ [a-z][a-z-]+$/

function cleanFact(key, value) {
  const text = textOf(value, key === 'about' ? 600 : 320)
  if (!text) return ''
  if (SAFETY_KEYS.has(key) && SAFETY_CLAIM.test(text)) return ''
  return text
}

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

export function flagDecision(iso, flagFacts = '') {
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
    continent: textOf(country.continent, 40),
    currency: textOf(country.currency, 80),
    facts: textOf(flagFacts, 320),
    source: 'Country population: World Bank, SP.POP.TOTL. City population: UN Statistics Division. The reference year is shown with each figure. Continent and currency: Unicode CLDR.',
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
  if (parsed.status === 'blocked') {
    const blocked = BLOCKED[reasonKey(parsed.reason || parsed.orsak)]
    if (!blocked) return uncertain()
    return { state: blocked.state, name: '', latin: '', detail: blocked.detail }
  }
  if (parsed.status === 'flag') return flagDecision(parsed.iso, parsed.flagFacts)
  if (parsed.status !== 'identified') return uncertain()
  const name = textOf(parsed.name || parsed.namn, 80)
  if (!name) return uncertain()
  const category = Object.hasOwn(NATURE_FACT_KEYS, parsed.category) ? parsed.category : ''
  if (!category) return uncertain()
  const latin = textOf(parsed.latin, 120).replace(/[^A-Za-z\s-]/g, '').replace(/\s+/g, ' ').trim()
  // Species-specific results need an accepted-looking binomial; otherwise they are a group.
  const species = parsed.rank === 'species' && BINOMIAL.test(latin)
  const facts = {}
  const rawFacts = parsed.facts && typeof parsed.facts === 'object' ? parsed.facts : {}
  for (const key of NATURE_FACT_KEYS[category]) {
    if (!species && !SAFETY_KEYS.has(key)) continue
    const value = cleanFact(key, rawFacts[key])
    if (value) facts[key] = value
  }
  return {
    state: 'identified',
    kind: species ? 'species' : 'group',
    category,
    name,
    latin: species ? latin : textOf(latin, 60),
    detail: cleanFact('about', parsed.about || parsed.description || parsed.beskrivning),
    facts,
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
        continent: decision.continent || '',
        currency: decision.currency || '',
        facts: decision.facts || '',
        source: decision.source,
      },
    }
  }
  if (decision?.state === 'identified' && decision.name) {
    return {
      ok: true,
      result: {
        state: 'identified',
        kind: decision.kind === 'species' ? 'species' : 'group',
        category: decision.category || '',
        name: decision.name,
        latin: decision.latin || '',
        detail: decision.detail || '',
        facts: decision.facts || {},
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
