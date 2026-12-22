// TILLFÄLLIG: modelljämförelse för naturskanningen. Finns bara på grenen
// claude/nature-model-benchmark och går aldrig till main. Serverns väg svarar
// bara på Preview och bara för billing-admin.
import { useMemo, useRef, useState } from 'react'
import { getCurrentAiAuthorization } from '../../services/ai/aiAuthTransport.js'
import ALL_IMAGES from './benchmarkImages.json'

// The first 30 images were measured before; older buttons only use those.
const IMAGES = ALL_IMAGES.filter((image) => image.batch === 'first30')
const NEW_MODELS = ['grok-4.20', 'grok-4.3', 'claude-haiku-5.5', 'gemini-3.6-flash']
const MEASURED_ON_30 = ['gpt-6-luna-high', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
// Luna High always included: as fast preliminary name with a verifier (both in parallel),
// and as main model with the other model as fallback (sequential).
const LUNA_PARTNERS = ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.1-flash-lite', 'grok-4.20', 'claude-haiku-5.5']
const LUNA_COMBINATIONS = LUNA_PARTNERS.flatMap((partner) => [
  { run: `luna-preview-${partner}`, strategy: 'luna-preview', models: ['gpt-6-luna-high', partner] },
  { run: `luna-fallback-${partner}`, strategy: 'fallback', models: ['gpt-6-luna-high', partner] },
])
// The most promising combinations from the offline analysis of the 113-image run; models in priority order.
const COMBINATIONS = [
  { run: 'combo-fallback-gem36-grok420', strategy: 'fallback', models: ['gemini-3.6-flash', 'grok-4.20'] },
  { run: 'combo-fallback-gem35-haiku', strategy: 'fallback', models: ['gemini-3.5-flash-lite', 'claude-haiku-5.5'] },
  { run: 'combo-parallel-gem36-haiku', strategy: 'parallel', models: ['gemini-3.6-flash', 'claude-haiku-5.5'] },
  { run: 'combo-verify-gem36-grok420', strategy: 'verify', models: ['gemini-3.6-flash', 'grok-4.20'] },
  { run: 'combo-majority-gem35-grok420-luna', strategy: 'majority', models: ['gemini-3.5-flash-lite', 'grok-4.20', 'gpt-6-luna-high'] },
]

const MODELS = ['gpt-6-luna', 'gpt-4.1-mini', 'gpt-5.6-luna', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
const SUMMARY_MODELS = [...MODELS, 'gpt-6-luna-high', ...NEW_MODELS]
const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
const LUNA_HIGH_MODELS = ['gpt-6-luna-high']
const PARALLEL = 3
const ENDPOINT = '/api/ai?__vk_route=nature-model-benchmark'

const cut = (value, n = 140) => String(value ?? '').replace(/[\t\n]+/g, ' ').slice(0, n)
const median = (values) => {
  const list = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b)
  if (!list.length) return null
  const mid = Math.floor(list.length / 2)
  return list.length % 2 ? list[mid] : Math.round((list[mid - 1] + list[mid]) / 2)
}

function shuffled(list) {
  const copy = [...list]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function rowsFor(entry) {
  if (entry.status !== 200) return [['HTTP', entry.id, entry.status, cut(JSON.stringify(entry.error || {}))].join('\t')]
  return entry.order.map((model) => {
    const x = entry.results?.[model] || {}
    const t = x.timing || {}
    const res = x.result || {}
    const raw = x.raw || {}
    return ['ROW', entry.id, model, entry.order.indexOf(model), x.ok ? 'ok' : `fail:${x.error || ''}:${cut(x.detail, 80)}`,
      t.headersMs, t.firstTextMs, t.appIdentityMs, t.nameAvailableMs, t.completeMs,
      x.usage?.inputTokens, x.usage?.outputTokens, x.usage?.reasoningTokens, x.validJson,
      raw.status, raw.reason, raw.iso, raw.category, raw.rank, cut(raw.name, 60), cut(raw.latin, 60),
      res.state, res.kind, cut(res.name, 60), cut(res.latin, 60),
      cut(raw.facts?.toxicity), cut(raw.facts?.safety), cut(res.facts?.toxicity), cut(res.facts?.safety),
      Object.keys(res.facts || {}).join(',')].join('\t')
  })
}

export default function NatureBenchmarkPanel() {
  const [entries, setEntries] = useState([])
  const [status, setStatus] = useState('idle')
  const running = useRef(false)

  async function runOne(image, models = MODELS, run = '', parallel = false, strategy = '') {
    const order = parallel || strategy ? [...models] : shuffled(models)
    const auth = await getCurrentAiAuthorization()
    if (!auth.ok) return { id: image.id, order, status: 401, error: { code: auth.errorCode } }
    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { Authorization: auth.authorizationHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageUrl: image.url, imageId: image.id, models: order, run, parallel, ...(strategy ? { strategy } : {}) }),
      })
      const payload = await response.json().catch(() => ({}))
      return { id: image.id, order, status: response.status, ...payload }
    } catch (error) {
      return { id: image.id, order, status: 0, error: { code: String(error?.name || 'network') } }
    }
  }

  async function run() {
    if (running.current) return
    running.current = true
    setEntries([])
    setStatus('running')
    const queue = [...IMAGES]
    const first = await runOne(queue.shift())
    setEntries([first])
    if (first.status !== 200) {
      setStatus(`stopped: first request failed (${first.status})`)
      running.current = false
      return
    }
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      while (queue.length) {
        const entry = await runOne(queue.shift())
        setEntries((current) => [...current, entry])
      }
    }))
    setStatus('finished')
    running.current = false
  }

  // Gemini only: one image per model first; the 30 images run only for the
  // Gemini models that passed. The GPT models are not run again.
  async function runGemini(candidates = GEMINI_MODELS, label = 'gemini') {
    if (running.current) return
    running.current = true
    setEntries([])
    setStatus(`${label}: testing one image`)
    const probeImage = IMAGES.find((image) => !image.id.startsWith('flag')) || IMAGES[0]
    const probe = await runOne(probeImage, candidates)
    setEntries([probe])
    const passed = probe.status === 200 ? candidates.filter((model) => probe.results?.[model]?.ok) : []
    if (!passed.length) {
      // Show the provider's own reason on the page, not only in the server log.
      const reasons = candidates.map((model) => `${model}: ${probe.results?.[model]?.error || 'no result'} ${cut(probe.results?.[model]?.detail, 160)}`).join(' | ')
      setStatus(`stopped: no ${label} model passed the first image (${probe.status}) — ${reasons}`)
      running.current = false
      return
    }
    setStatus(`${label}: running 30 images for ${passed.join(', ')}`)
    const queue = IMAGES.filter((image) => image.id !== probeImage.id)
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      while (queue.length) {
        const entry = await runOne(queue.shift(), passed)
        setEntries((current) => [...current, entry])
      }
    }))
    setStatus(`finished (${label}: ${passed.join(', ')})`)
    running.current = false
  }

  // 100 images, each model on its own (one after another, shuffled order).
  // New models run on all 100; models already measured on the first 30 only
  // run on the 70 new images, so nothing is measured twice.
  async function runLunaCombinations() {
    if (running.current) return
    running.current = true
    setEntries([])
    const images = ALL_IMAGES.filter((image) => !image.url.endsWith('.gif'))
    const withRetry = async (image, combo) => {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const entry = await runOne(image, combo.models, combo.run, false, combo.strategy)
        if (entry.status !== 400 || entry.error?.code !== 'INVALID_IMAGE') return entry
        await new Promise((resolve) => setTimeout(resolve, 2000 * (attempt + 1)))
      }
      return runOne(image, combo.models, combo.run, false, combo.strategy)
    }
    setStatus('luna combinations: testing one image')
    const probe = await Promise.all(LUNA_COMBINATIONS.slice(0, 2).map((combo) => withRetry(images[0], combo)))
    setEntries(probe)
    if (probe.some((entry) => entry.status !== 200 || !entry.combination)) {
      setStatus(`stopped: a combination failed on the first image (${probe.map((entry) => entry.status).join(', ')})`)
      running.current = false
      return
    }
    // One image at a time, at most three requests at once, so image hosts are not hammered.
    for (const [index, image] of images.entries()) {
      setStatus(`luna combinations: ${index + 1}/${images.length}`)
      const queue = [...LUNA_COMBINATIONS]
      await Promise.all(Array.from({ length: 3 }, async () => {
        while (queue.length) {
          const entry = await withRetry(image, queue.shift())
          setEntries((current) => [...current, entry])
        }
      }))
    }
    setStatus(`finished luna combinations (${images.length} images × ${LUNA_COMBINATIONS.length})`)
    running.current = false
  }

  async function runCombinations() {
    if (running.current) return
    running.current = true
    setEntries([])
    const images = ALL_IMAGES.filter((image) => !image.url.endsWith('.gif'))
    setStatus('combinations: testing one image')
    const probe = await Promise.all(COMBINATIONS.map((combo) => runOne(images[0], combo.models, combo.run, false, combo.strategy)))
    setEntries(probe)
    if (probe.some((entry) => entry.status !== 200 || !entry.combination)) {
      setStatus(`stopped: a combination failed on the first image (${probe.map((entry) => entry.status).join(', ')})`)
      running.current = false
      return
    }
    // One image at a time; its five combinations run side by side as separate requests.
    for (const [index, image] of images.slice(1).entries()) {
      setStatus(`combinations: ${index + 2}/${images.length}`)
      const batch = await Promise.all(COMBINATIONS.map((combo) => runOne(image, combo.models, combo.run, false, combo.strategy)))
      setEntries((current) => [...current, ...batch])
    }
    setStatus(`finished combinations (${images.length} images × ${COMBINATIONS.length})`)
    running.current = false
  }

  async function runIndividual100() {
    if (running.current) return
    running.current = true
    setEntries([])
    setStatus('individual-100: testing one image')
    const modelsFor = (image) => image.batch === 'first30' ? NEW_MODELS : [...NEW_MODELS, ...MEASURED_ON_30]
    const probeImage = ALL_IMAGES.find((image) => image.batch === 'new70' && image.category === 'animal')
    const probe = await runOne(probeImage, modelsFor(probeImage), 'individual-100')
    setEntries([probe])
    const passed = probe.status === 200 ? modelsFor(probeImage).filter((model) => probe.results?.[model]?.ok) : []
    if (!passed.length) {
      setStatus(`stopped: no model passed the first image (${probe.status})`)
      running.current = false
      return
    }
    const failed = modelsFor(probeImage).filter((model) => !passed.includes(model))
    setStatus(`individual-100: running ${passed.join(', ')}${failed.length ? ` (skipped: ${failed.join(', ')})` : ''}`)
    const queue = ALL_IMAGES.filter((image) => image.id !== probeImage.id)
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      while (queue.length) {
        const image = queue.shift()
        const entry = await runOne(image, modelsFor(image).filter((model) => passed.includes(model)), 'individual-100')
        setEntries((current) => [...current, entry])
      }
    }))
    setStatus(`finished individual-100 (${passed.join(', ')})`)
    running.current = false
  }

  const summary = useMemo(() => SUMMARY_MODELS.map((model) => {
    const results = entries.filter((entry) => entry.status === 200).map((entry) => entry.results?.[model]).filter(Boolean)
    const ok = results.filter((result) => result.ok)
    return {
      model,
      runs: results.length,
      ok: ok.length,
      appName: median(ok.map((result) => result.timing?.appIdentityMs)),
      anyName: median(ok.map((result) => result.timing?.nameAvailableMs)),
      complete: median(ok.map((result) => result.timing?.completeMs)),
      earlyShown: ok.filter((result) => Number.isFinite(result.timing?.appIdentityMs)).length,
    }
  }), [entries])

  const tsv = useMemo(() => [`BENCH state=${status} done=${entries.length}`, ...entries.flatMap(rowsFor)].join('\n'), [entries, status])

  return (
    <section aria-label="Tillfällig modelljämförelse" style={{ display: 'grid', gap: 12 }}>
      <div className="admin-panel__section-heading">
        <h3>Modelljämförelse (tillfällig, endast Preview)</h3>
        <p>30 testbilder × 5 modeller = 150 analyser. Samma prompt, schema och token-tak som produktionen.</p>
      </div>
      <button type="button" onClick={run} disabled={running.current}>{status === 'running' ? `Kör… ${entries.length}/${IMAGES.length}` : 'Run benchmark'}</button>
      <button type="button" onClick={() => runGemini()} disabled={running.current}>Run Gemini only (1 image first, then 30)</button>
      <button type="button" onClick={() => runGemini(LUNA_HIGH_MODELS, 'luna-high')} disabled={running.current}>Run GPT-6 Luna high detail (1 image first, then 30)</button>
      <button type="button" onClick={runLunaCombinations} disabled={running.current}>Run Luna High combinations (5 partners × 2 strategies × 112 images)</button>
      <button type="button" onClick={runCombinations} disabled={running.current}>Run combination tests (5 combinations × 112 images)</button>
      <button type="button" onClick={runIndividual100} disabled={running.current}>Run 113 images: individual models (Grok 4.20, Grok 4.3, Claude Haiku 5.5, Gemini 3.6 Flash on all; Luna High and Gemini 3.5/3.1 only on the 83 new)</button>
      <p role="status">Status: {status} · {entries.length} bilder klara</p>
      <table>
        <thead><tr><th>Modell</th><th>Klara</th><th>Tidigt namn i appen (median ms)</th><th>Namn i svaret (median ms)</th><th>Hela analysen (median ms)</th><th>Tidigt namn visat</th></tr></thead>
        <tbody>{summary.map((row) => (
          <tr key={row.model}><td>{row.model}</td><td>{row.ok}/{row.runs}</td><td>{row.appName ?? '–'}</td><td>{row.anyName ?? '–'}</td><td>{row.complete ?? '–'}</td><td>{row.earlyShown}/{row.ok}</td></tr>
        ))}</tbody>
      </table>
      <pre id="bench-out" style={{ whiteSpace: 'pre', fontSize: 10, maxHeight: 240, overflow: 'auto' }}>{tsv}</pre>
    </section>
  )
}
