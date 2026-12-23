import { readFileSync } from 'node:fs'

const flags = JSON.parse(readFileSync(new URL('./natureScanFlags.json', import.meta.url), 'utf8'))

// Prepared food is no longer blocked: it is identified as a meal with an
// estimated nutrition range, in the same model call and the same scan.
const BLOCKED = {
  human: { state: 'blocked', detail: 'People are not identified.' },
  fungus: { state: 'excluded', detail: 'Fungi are not included.' },
}

export const NATURE_SCAN_PROMPT = [
  'You are the image analysis for a nature scanner. You receive an image and no answer key.',
  'Identify the main subject if it is clearly an animal, insect, bird, fish, plant, tree, flower, raw fruit, berry, vegetable, nut, seed, a national flag, or food and drink.',
  'Block without naming anything if the main subject is a real person. Identify an animal even when the animal face or body is visible; do not block an animal as a person.',
  'Also block with reason fungus if the main subject is a fungus (mushroom, toadstool, bracket fungus) or a dish whose main ingredient is mushrooms. Never name a mushroom species. When mushrooms are only a minor visible part of a dish, name that item mushrooms without species.',
  'Food and drink is category meal: any cooked or prepared dish or meal, bread and baked goods, pizza, sweets, snacks, drinks, and packaged food. Raw unprepared fruit, berries, vegetables, nuts and seeds stay category produce.',
  'For category meal: status identified, rank group, latin empty, name a short English name of the dish or drink, about up to two sentences describing it. Leave all facts empty except safety, which lists visible or typical allergens (for example gluten, milk, egg, peanut, tree nuts, fish, shellfish, sesame, soy); never state that it is safe.',
  'For category meal fill meal.items with each visually distinct food, at most 8: name in English; bank in Swedish in Livsmedelsverket style, main food first, then type, then cooking (for example Kyckling bröstfilé stekt, Ris vitt kokt, Pommes frites ugnsstekta); cat protein|carbohydrate|vegetables|sauce|fat|unknown; cook fried|breaded|grilled|boiled|baked|steamed|raw or empty, only with visible cues; g the visible grams as [min,max], or [0,0] when impossible; per100 your estimate of [kcal, protein g, carbohydrate g, fat g] per 100 g as served, including cooking fat.',
  'Keep every visible sauce, dressing, oil or butter, bread, breading and topping as its own item, split a dish into its visible parts, name a complete dish such as pizza, lasagne or soup as that dish, never count a food twice and never invent hidden foods. For a drink count millilitres as grams.',
  'meal.wholeG is your independent estimate of the total edible grams [min,max], or [0,0] without a reliable scale. Judge scale from cutlery, glasses, hands, packaging and pieces of known size; widen the range when cues are weak.',
  'For every category other than meal, leave meal.items empty and meal.wholeG [0,0].',
  'National flags are a supported category, including clean flat digital flag graphics, photos of flags, and flags waving outdoors. Identify a national flag when its design is recognizable; use status flag, category flag, and the uppercase ISO 3166-1 alpha-2 country code in iso. Leave rank, name and latin empty. If it is clearly a flag but the country cannot be distinguished, use status uncertain, category flag and empty iso; never guess.',
  'For an animal or plant, name the most specific taxon you are sure of. Use rank species only when the photo is enough to be sure of the exact species; then give the English common name of that species and its accepted scientific binomial (Genus species), and make sure both names refer to the same species.',
  'Prefer the specific species name over a general name when you are sure, for example Atlantic salmon (Salmo salar), not Salmon.',
  'If you are only sure of a broader group (for example salmon, a butterfly, an oak), use rank group, give the group name and the genus or family in latin if you are sure, and never pick a species. Never guess a species.',
  'For raw fruit, vegetables, nuts and seeds, rank species requires the scientific binomial of the plant it comes from; otherwise use rank group.',
  'If you cannot name even a group with certainty, status must be uncertain and all text fields empty, except category flag for a clearly visible but unidentified flag.',
  'category is animal (animals, birds, fish, insects), plant (plants, trees, flowers), produce (raw fruit, berries, vegetables, nuts, seeds), flag (national flags), or meal (food and drink as described above).',
  'Facts must be well-established and in plain English sentences. Leave a fact empty when you are not sure; never invent a fact.',
  'For rank group fill only about and the safety field; leave the other facts empty.',
  'Safety (animal and produce) and toxicity (plant) state known venom, toxicity, danger, look-alike risks and relevant allergens (for example peanut allergy). Never state that something is safe to eat, edible without risk, harmless or non-toxic.',
  'Use only the fact fields for the category: animal: habitat, distribution, size, lifespan, diet, safety, interestingFacts. plant: habitat, distribution, size, floweringSeason, lifespan, toxicity, interestingFacts. produce: origin, distribution, growingSeason, appearance, safety, interestingFacts.',
  'about is up to three sentences with description and key features. Each fact is up to two sentences.',
  'For status flag: fill category with flag, iso with the country code, and flagFacts with one or two well-established, not time-sensitive facts about the country; leave other text fields empty.',
  'For blocked: fill reason only. For uncertain: leave text fields empty except category flag for an unidentified flag.',
  'Reply with JSON on one line only, no markdown:',
  '{"status":"identified|blocked|uncertain|flag","reason":"human|fungus|","iso":"","category":"animal|plant|produce|flag|meal|","rank":"species|group|","name":"","latin":"","about":"","facts":{"habitat":"","distribution":"","size":"","lifespan":"","diet":"","floweringSeason":"","toxicity":"","origin":"","growingSeason":"","appearance":"","safety":"","interestingFacts":""},"flagFacts":"","meal":{"items":[{"name":"","bank":"","cat":"","cook":"","g":[0,0],"per100":[0,0,0,0]}],"wholeG":[0,0]}}',
].join(' ')

export const NATURE_FACT_KEYS = Object.freeze({
  animal: ['habitat', 'distribution', 'size', 'lifespan', 'diet', 'safety', 'interestingFacts'],
  plant: ['habitat', 'distribution', 'size', 'floweringSeason', 'lifespan', 'toxicity', 'interestingFacts'],
  produce: ['origin', 'distribution', 'growingSeason', 'appearance', 'safety', 'interestingFacts'],
  meal: ['safety'],
})

// Mushrooms are never identified: a meal whose name or largest item is mushrooms is excluded.
const MUSHROOM = /\b(?:mushrooms?|fung(?:us|i)|champignons?|chanterelles?|porcini|morels?|truffles?)\b|svamp|champinjon|kantarell|karljohan|murkla|tryffel/i

export function mealIsMostlyMushrooms(name, items = []) {
  if (MUSHROOM.test(String(name || ''))) return true
  let largest = null
  for (const item of Array.isArray(items) ? items : []) {
    const grams = Array.isArray(item?.g) ? Number(item.g[1] ?? item.g[0]) || 0 : 0
    if (!largest || grams > largest.grams) largest = { grams, item }
  }
  return Boolean(largest && largest.grams > 0 && MUSHROOM.test(`${largest.item?.name || ''} ${largest.item?.bank || ''}`))
}

const SAFETY_KEYS = new Set(['safety', 'toxicity'])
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

/** Removes safety claims and keeps the rest of the text, such as a concrete warning. */
export function withoutSafetyClaims(text) {
  const kept = []
  for (const sentence of String(text || '').split(/(?<=[.!?])\s+/)) {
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
  const text = textOf(value, key === 'about' ? 600 : 320)
  if (!text) return ''
  if (SAFETY_KEYS.has(key)) return withoutSafetyClaims(text)
  return text
}

function rawFactsOf(parsed) {
  return parsed?.facts && typeof parsed.facts === 'object' ? parsed.facts : {}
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
  if (category === 'meal') {
    const meal = parsed.meal && typeof parsed.meal === 'object' ? parsed.meal : {}
    const items = Array.isArray(meal.items) ? meal.items.slice(0, 8) : []
    if (mealIsMostlyMushrooms(name, items)) return { state: BLOCKED.fungus.state, name: '', latin: '', detail: BLOCKED.fungus.detail }
    const allergens = cleanFact('safety', rawFactsOf(parsed).safety)
    return {
      state: 'identified',
      kind: 'meal',
      category: 'meal',
      name,
      latin: '',
      detail: cleanFact('about', parsed.about || parsed.description),
      facts: allergens ? { safety: allergens } : {},
      // Only for the server-side nutrition estimate; never sent to the app as is.
      mealInput: {
        items: items.map((item) => {
          const itemName = textOf(item?.name, 50)
          const bank = textOf(item?.bank, 80)
          // A minor mushroom part is kept for the nutrition sum, never named as a species.
          const mushroom = MUSHROOM.test(`${itemName} ${bank}`)
          return {
            name: mushroom ? 'Mushrooms' : itemName,
            bank: mushroom ? 'Champinjon' : bank,
            cat: textOf(item?.cat, 20),
            cook: textOf(item?.cook, 20),
            g: Array.isArray(item?.g) ? item.g.slice(0, 2) : [0, 0],
            per100: Array.isArray(item?.per100) ? item.per100.slice(0, 4) : [],
            conf: 'medium',
          }
        }).filter((item) => item.name),
        wholeG: Array.isArray(meal.wholeG) ? meal.wholeG.slice(0, 2) : [0, 0],
      },
    }
  }
  // Species-specific results need an accepted-looking binomial; otherwise they are a group.
  const species = parsed.rank === 'species' && BINOMIAL.test(latin)
  const facts = {}
  const rawFacts = rawFactsOf(parsed)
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
  if (decision?.kind === 'meal' && decision.state === 'identified' && decision.name) {
    return {
      ok: true,
      result: {
        state: 'identified',
        kind: 'meal',
        category: 'meal',
        name: decision.name,
        latin: '',
        detail: decision.detail || '',
        facts: decision.facts || {},
        nutrition: decision.nutrition || null,
        components: Array.isArray(decision.components) ? decision.components : [],
        estimateConfidence: decision.estimateConfidence || 'low',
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
