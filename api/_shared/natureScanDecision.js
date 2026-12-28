import { readFileSync } from 'node:fs'

const flags = JSON.parse(readFileSync(new URL('./natureScanFlags.json', import.meta.url), 'utf8'))
const flagImages = JSON.parse(readFileSync(new URL('./natureScanFlagImages.json', import.meta.url), 'utf8')).flags

// Reference picture of a national flag from Wikimedia Commons (public domain or CC0).
// A fixed list, so no extra lookup or AI call is made; loaded like other reference photos.
export function flagImageOf(iso) {
  const entry = flagImages?.[String(iso || '').trim().toUpperCase()]
  if (!entry?.file || !/^Flag_of_[^/?#]+\.svg$/.test(entry.file)) return null
  const file = encodeURIComponent(entry.file)
  const license = entry.license === 'CC0' ? 'CC0' : 'Public domain'
  return {
    url: `https://commons.wikimedia.org/wiki/Special:FilePath/${file}?width=320`,
    sourceUrl: `https://commons.wikimedia.org/wiki/File:${file}`,
    license,
    licenseUrl: license === 'CC0' ? 'https://creativecommons.org/publicdomain/zero/1.0/' : `https://commons.wikimedia.org/wiki/File:${file}`,
  }
}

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
  'National flags are a supported category, including clean flat digital flag graphics, photos of flags, and flags waving outdoors. Identify a national flag when its design is recognizable; use status flag, category flag, and the uppercase ISO 3166-1 alpha-2 country code in iso. Leave rank, name and latin empty. If it is clearly a flag but the country cannot be distinguished, use status uncertain, category flag and empty iso; never guess.',
  'For an animal or plant, name the most specific taxon you are sure of. Use rank species only when the photo is enough to be sure of the exact species; then give the English common name of that species and its accepted scientific binomial (Genus species), and make sure both names refer to the same species.',
  'Prefer the specific species name over a general name when you are sure, for example Atlantic salmon (Salmo salar), not Salmon.',
  'If you are only sure of a broader group (for example salmon, a butterfly, an oak), use rank group, give the group name and the genus or family in latin if you are sure, and never pick a species. Never guess a species.',
  'For raw fruit, vegetables, nuts and seeds, rank species requires the scientific binomial of the plant it comes from; otherwise use rank group.',
  'If you cannot name even a group with certainty, status must be uncertain and all text fields empty, except category flag for a clearly visible but unidentified flag.',
  'category is animal (animals, birds, fish, insects), plant (plants, trees, flowers), produce (raw fruit, berries, vegetables, nuts, seeds), or flag (national flags).',
  'Facts must be well-established and in plain English sentences. Leave a fact empty when you are not sure; never invent a fact.',
  'For rank group fill only about and the safety field; leave the other facts empty.',
  'Safety (animal and produce) and toxicity (plant) describe the risks to people, kept apart by type. Use only the parts that apply, each starting with its label, in this order: "Eating:" risks from eating or tasting it; "Touch:" risks from touching, handling, bites, stings, spines or sap; "Allergy:" risks only for people with an allergy (for example nut or pollen allergy), stated as an allergy risk and never as a general toxicity; "Varieties:" risks that apply only to specific varieties, cultivars or closely related or look-alike species (for example bitter almonds contain amygdalin, which releases cyanide, while sweet almonds do not; nut allergy is a separate Allergy point); "Identification:" when the photo cannot rule out a more dangerous variety or look-alike, say so plainly. Never state that something is safe to eat, edible without risk, harmless or non-toxic. Describe only the risks: never give instructions or advice on how to eat, taste, prepare, cook, wash, peel or handle it, and never suggest that washing, cooking or any other preparation makes it safe.',
  'riskLevel rates the health risk to people in general described in the safety or toxicity field: low for minor health risks, mild irritation or a low risk of infection; moderate for significant health risks; high for serious health risks, for example dangerously poisonous plants, fungi or animals. An allergy risk on its own does not raise the level, because it is stated separately. When the photo cannot rule out a more dangerous variety or look-alike (for example sweet or bitter almonds), use the level of the more dangerous one and explain the uncertainty under Identification. Use unknown whenever the risk itself is not known; never choose low when unsure. Low never means that it is safe to eat or handle.',
  'Use only the fact fields for the category: animal: habitat, distribution, size, lifespan, diet, safety, interestingFacts. plant: habitat, distribution, size, floweringSeason, lifespan, toxicity, interestingFacts. produce: origin, distribution, growingSeason, appearance, safety, interestingFacts.',
  'about is up to three sentences with description and key features. Each fact is up to two sentences; safety and toxicity may use one short sentence per labelled part.',
  'For status flag: fill category with flag, iso with the country code, and flagFacts with one or two well-established, not time-sensitive facts about the country; leave other text fields empty.',
  'For blocked: fill reason only. For uncertain: leave text fields empty except category flag for an unidentified flag.',
  'Reply with JSON on one line only, no markdown:',
  '{"status":"identified|blocked|uncertain|flag","reason":"human|fungus|food|","iso":"","category":"animal|plant|produce|flag|","rank":"species|group|","name":"","latin":"","about":"","facts":{"habitat":"","distribution":"","size":"","lifespan":"","diet":"","floweringSeason":"","toxicity":"","origin":"","growingSeason":"","appearance":"","safety":"","interestingFacts":""},"riskLevel":"low|moderate|high|unknown","flagFacts":""}',
].join(' ')

export const NATURE_FACT_KEYS = Object.freeze({
  animal: ['habitat', 'distribution', 'size', 'lifespan', 'diet', 'safety', 'interestingFacts'],
  plant: ['habitat', 'distribution', 'size', 'floweringSeason', 'lifespan', 'toxicity', 'interestingFacts'],
  produce: ['origin', 'distribution', 'growingSeason', 'appearance', 'safety', 'interestingFacts'],
})

const SAFETY_KEYS = new Set(['safety', 'toxicity'])
const RISK_LEVELS = new Set(['low', 'moderate', 'high'])

/** low, moderate or high only with a safety text to back it; anything else is unknown, never low. */
export function riskLevelOf(value, facts = {}) {
  const level = String(value || '').trim().toLowerCase()
  const hasSafetyText = Boolean(facts.safety || facts.toxicity)
  return hasSafetyText && RISK_LEVELS.has(level) ? level : 'unknown'
}
// A claim that something is safe is never shown; the app shows its own caution instead.
// Matched per sentence and clause, so a concrete warning next to such a claim is kept.
const SAFETY_CLAIM = new RegExp([
  String.raw`\bsafe (?:to|for) (?:eat|eating|consume|consumption|touch|touching|handle|handling|pick|people|humans|pets|children)\b`,
  String.raw`\b(?:completely|perfectly|totally|entirely|generally|usually|mostly|largely|considered|is|are)\s+(?:safe|harmless|non-?toxic|non-?poisonous|non-?venomous)\b`,
  String.raw`\bharmless\b`,
  String.raw`\bnon-?(?:toxic|poisonous|venomous)\b`,
  String.raw`\bnot (?:known|considered|thought|believed|reported) (?:to be )?(?:dangerous|venomous|toxic|poisonous|harmful|a (?:danger|threat|risk))\b`,
  String.raw`\b(?:is|are) not (?:dangerous|venomous|toxic|poisonous|harmful)\b`,
  String.raw`\bnot (?:dangerous|venomous|toxic|poisonous|harmful)\b`,
  String.raw`\bno known (?:toxicity|toxins?|danger|dangers|risk|risks|hazard|hazards|health risks?)\b`,
  String.raw`\b(?:poses?|posing) (?:no|little|minimal) (?:threat|danger|risk|hazard)\b`,
  String.raw`\bno (?:threat|danger|risk) to (?:humans|people|pets)\b`,
].join('|'), 'i')

function sentenceCase(text) {
  const trimmed = text.trim().replace(/^[,;:\s]+/, '')
  if (!trimmed) return ''
  const capital = trimmed.charAt(0).toUpperCase() + trimmed.slice(1)
  return /[.!?]$/.test(capital) ? capital : `${capital}.`
}

// Advice on eating, preparing or handling the subject is never shown either: the
// safety text describes risks only, and washing or cooking never makes it safe.
const SAFETY_INSTRUCTION = new RegExp([
  String.raw`\b(?:should|must|need to|needs to|have to|has to|is best|are best|it is advisable to|always)\b[^.!?]*\b(?:wash|rinse|clean|cook|boil|heat|peel|soak|prepare|eat|consume|taste|handle|pick|wear)\w*`,
  String.raw`\b(?:wash|rinse|clean|cook|boil|heat|peel|soak)(?:ed|ing)?\b[^.!?]*\b(?:before|prior to|until|to remove|to reduce|to make)\b`,
  String.raw`\bbefore (?:eating|consumption|consuming|use|using|cooking)\b`,
  String.raw`\b(?:wear|use) (?:gloves|protective)\b`,
  String.raw`\bmakes? (?:it|them) (?:safe|edible)\b`,
  String.raw`\b(?:safe|edible) (?:once|after|when) (?:cooked|washed|peeled|boiled|ripe|prepared)\b`,
  String.raw`\bonly (?:eat|consume)\b`,
].join('|'), 'i')

/** Removes safety claims and keeps the rest of the text, such as a concrete warning. */
export function withoutSafetyClaims(text) {
  const kept = []
  for (const sentence of String(text || '').split(/(?<=[.!?])\s+/)) {
    if (SAFETY_INSTRUCTION.test(sentence)) {
      // Keep a warning that shares the sentence with the advice.
      for (const clause of sentence.split(/\s*;\s*|,\s*(?:but|however|although|though|yet|so|and)\s+|\s+\b(?:but|however)\b\s+/i)) {
        if (clause.trim().length > 3 && !SAFETY_INSTRUCTION.test(clause) && !SAFETY_CLAIM.test(clause)) kept.push(sentenceCase(clause))
      }
      continue
    }
    if (!SAFETY_CLAIM.test(sentence)) {
      if (sentence.trim()) kept.push(sentence.trim())
      continue
    }
    for (const clause of sentence.split(/[,;]?\s*\b(?:but|however|although|though|yet|except)\b\s*/i)) {
      if (clause.trim().length > 3 && !SAFETY_CLAIM.test(clause)) kept.push(sentenceCase(clause))
    }
  }
  return kept.join(' ')
}

const BINOMIAL = /^[A-Z][a-z]+ [a-z][a-z-]+$/

function cleanFact(key, value) {
  // Safety and toxicity keep room for their labelled parts (Eating, Touch, Allergy, Varieties, Identification).
  const text = textOf(value, key === 'about' ? 600 : SAFETY_KEYS.has(key) ? 600 : 320)
  if (!text) return ''
  if (SAFETY_KEYS.has(key)) return withoutSafetyClaims(text)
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
    flagImage: flagImageOf(iso),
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
    riskLevel: riskLevelOf(parsed.riskLevel, facts),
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
        flagImage: decision.flagImage || null,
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
        riskLevel: riskLevelOf(decision.riskLevel, decision.facts || {}),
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
