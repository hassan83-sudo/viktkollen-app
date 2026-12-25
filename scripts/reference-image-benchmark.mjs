// Compares reference-photo lookup before (main) and after (this branch).
// Usage: node scripts/reference-image-benchmark.mjs <before.js> <after.js> > result.json
// Runs in Node, so the in-browser sharpness/contrast step is skipped for both.
import { pathToFileURL } from 'node:url'

const SPECIES = {
  animals: ['Vulpes vulpes', 'Erithacus rubecula', 'Cervus elaphus', 'Sciurus vulgaris', 'Erinaceus europaeus', 'Pica pica'],
  insects: ['Aglais io', 'Apis mellifera', 'Coccinella septempunctata', 'Bombus terrestris', 'Papilio machaon', 'Libellula quadrimaculata'],
  plants: ['Quercus robur', 'Betula pendula', 'Urtica dioica', 'Taraxacum officinale', 'Pinus sylvestris', 'Fagus sylvatica'],
  flowers: ['Anemone coronaria', 'Leucanthemum vulgare', 'Papaver rhoeas', 'Rosa canina', 'Helianthus annuus', 'Convallaria majalis'],
  fruits: ['Malus domestica', 'Vaccinium myrtillus', 'Rubus idaeus', 'Prunus avium', 'Vitis vinifera', 'Pyrus communis'],
  fungi: ['Amanita muscaria', 'Boletus edulis', 'Cantharellus cibarius', 'Agaricus bisporus', 'Coprinus comatus', 'Morchella esculenta'],
}

const [beforePath, afterPath] = process.argv.slice(2)
const before = await import(pathToFileURL(beforePath).href)
const after = await import(pathToFileURL(afterPath).href)

const CATEGORY = { animals: 'animal', insects: 'animal', plants: 'plant', flowers: 'plant', fruits: 'produce', fungi: 'fungus' }

async function run(mod, name, category) {
  mod.clearNatureReferenceCache()
  const started = performance.now()
  const outcome = await mod.lookupNatureReference(name, { category })
  const ms = Math.round(performance.now() - started)
  const images = outcome.images || (outcome.image ? [outcome.image] : [])
  return {
    ok: outcome.ok,
    reason: outcome.reason || '',
    ms,
    found: Boolean(outcome.image?.url),
    count: images.length,
    best: outcome.image ? {
      url: outcome.image.url,
      creator: outcome.image.creator,
      licenseLabel: outcome.image.licenseLabel,
      licenseUrl: outcome.image.licenseUrl,
      sourceName: outcome.image.sourceName || 'GBIF',
      sourceUrl: outcome.image.sourceUrl,
    } : null,
    sources: [...new Set(images.map((p) => p.sourceName || 'GBIF'))],
    licenses: [...new Set(images.map((p) => p.licenseLabel))],
    allCredited: images.every((p) => p.creator && p.licenseLabel && p.licenseUrl && p.sourceUrl),
  }
}

const rows = []
for (const [group, names] of Object.entries(SPECIES)) {
  for (const name of names) {
    // Alternate the order so neither version always gets a warmed-up connection.
    const first = rows.length % 2 ? after : before
    const a = await run(first, name, CATEGORY[group])
    const b = await run(first === before ? after : before, name, CATEGORY[group])
    rows.push({ group, name, before: first === before ? a : b, after: first === before ? b : a })
  }
}
console.log(JSON.stringify(rows, null, 1))
