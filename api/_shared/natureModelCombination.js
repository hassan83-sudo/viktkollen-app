// Preview-only benchmark: how several models together turn into one answer.
// Not used by Production. Each strategy returns the final answer and the time until it was decided.

export const COMBINATION_STRATEGIES = ['fallback', 'parallel', 'verify', 'majority', 'luna-preview']

const LEVEL = { none: 0, coarse: 1, genus: 2, species: 3, flag: 3, fungus: 9 }

function latinKey(value) {
  return String(value || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 2).join(' ')
}

export function answerOf(value) {
  if (!value?.ok) return { kind: 'none' }
  const raw = value.raw || {}
  const result = value.result || {}
  if ((raw.status === 'blocked' && raw.reason === 'fungus') || result.state === 'excluded') return { kind: 'fungus' }
  if (result.kind === 'flag' || raw.iso) return { kind: 'flag', key: String(raw.iso || '').toUpperCase(), name: result.name || '' }
  if (result.state !== 'identified') return { kind: 'none' }
  const latin = latinKey(result.latin)
  if (raw.rank === 'species' && latin.split(' ').length === 2) return { kind: 'species', key: latin, name: result.name || '', latin: result.latin || '' }
  if (raw.rank === 'genus' && latin) return { kind: 'genus', key: latin.split(' ')[0], name: result.name || '', latin: result.latin || '' }
  return { kind: 'coarse', key: latin, name: result.name || '', latin: result.latin || '' }
}

const decisive = (answer) => answer.kind === 'species' || answer.kind === 'flag' || answer.kind === 'fungus'
const genusOf = (answer) => (answer.kind === 'species' ? answer.key.split(' ')[0] : answer.kind === 'genus' ? answer.key : '')

function mostSpecific(answers) {
  return answers.reduce((best, answer) => (LEVEL[answer.kind] > LEVEL[best.kind] ? answer : best), { kind: 'none' })
}

function agreed(answers, keyOf) {
  const counts = new Map()
  for (const answer of answers) {
    const key = keyOf(answer)
    if (!key) continue
    const entry = counts.get(key) || { count: 0, answer }
    entry.count += 1
    counts.set(key, entry)
  }
  let top = null
  for (const entry of counts.values()) if (!top || entry.count > top.count) top = entry
  return top && top.count >= 2 ? top.answer : null
}

// Decides one answer from the models' answers, given in priority order.
export function decideCombination(strategy, answers) {
  if (answers.some((answer) => answer.kind === 'fungus')) return { kind: 'fungus' } // en spärr räcker
  if (strategy === 'fallback' || strategy === 'parallel') return answers.find(decisive) || mostSpecific(answers)
  const species = agreed(answers.filter((a) => a.kind === 'species' || a.kind === 'flag'), (a) => `${a.kind}:${a.key}`)
  if (species) return species
  if (strategy === 'verify') {
    const primary = answers.find((answer) => answer.kind !== 'none') || { kind: 'none' }
    const genus = genusOf(primary)
    if (genus) return { kind: 'genus', key: genus, name: primary.name, latin: genus }
    return primary.kind === 'coarse' ? primary : { kind: 'none' }
  }
  const genus = agreed(answers, (a) => genusOf(a))
  return genus ? { kind: 'genus', key: genusOf(genus), name: genus.name, latin: genusOf(genus) } : { kind: 'none' }
}

// Runs the models as the strategy prescribes. runModel(key) resolves to a benchmark model result.
export async function runCombination(strategy, models, runModel, now = () => performance.now()) {
  const started = now()
  const results = {}
  if (strategy === 'fallback') {
    for (const key of models) {
      results[key] = await runModel(key)
      const answer = answerOf(results[key])
      if (decisive(answer)) break
    }
  } else {
    const values = await Promise.all(models.map((key) => runModel(key)))
    models.forEach((key, index) => { results[key] = values[index] })
  }
  const used = models.filter((key) => Object.hasOwn(results, key))
  const final = decideCombination(strategy, used.map((key) => answerOf(results[key])))
  return { results, used, final, wallMs: Math.round(now() - started) }
}

// Luna as fast main model, the other model as verifier, both started at the same time.
// models = [luna, other]. Luna's name can be shown early, but only as preliminary;
// the final answer comes when the other model is done. Two final rules are logged:
// parallel (the other model decides, Luna only fills in) and verify (a species is shown
// only when both agree, otherwise the genus or "uncertain").
export async function runLunaPreview(models, runModel, now = () => performance.now()) {
  const started = now()
  const [luna, other] = models
  let lunaDoneMs = null
  const values = await Promise.all([
    runModel(luna).then((value) => { lunaDoneMs = Math.round(now() - started); return value }),
    runModel(other),
  ])
  const results = { [luna]: values[0], [other]: values[1] }
  const lunaAnswer = answerOf(values[0])
  const otherAnswer = answerOf(values[1])
  const preliminary = lunaAnswer.kind === 'none' ? { kind: 'none' } : lunaAnswer
  return {
    results,
    used: [luna, other],
    preliminary,
    preliminaryMs: lunaAnswer.kind === 'none' ? null : (values[0]?.timing?.nameAvailableMs ?? lunaDoneMs),
    lunaDoneMs,
    final: decideCombination('verify', [otherAnswer, lunaAnswer]),
    finalParallel: decideCombination('parallel', [otherAnswer, lunaAnswer]),
    wallMs: Math.round(now() - started),
  }
}
