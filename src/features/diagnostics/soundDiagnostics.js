// Temporary admin-only diagnostics for the recurring click sounds on iPhone.
//
// Passive only: it wraps existing browser APIs to record WHEN the app uses the
// camera, audio, speech, vibration or media playback, and what happens at start,
// tab change, close and reopen. It never starts the camera, microphone, audio
// or vibration itself, and records no personal data, images or recordings:
// only API names, constraint kinds, media source kinds (not filenames),
// section titles, counts and short app code locations.
//
// It is switched on per device by the admin panel (localStorage flag) and is
// installed at startup only when that flag exists, so ordinary customers never
// run it. The log survives swiping the app away (localStorage).
//
// Remove this module, its panel and the two hooks in main.jsx / App.jsx when
// the cause has been identified.

export const DIAG_FLAG_KEY = 'infoonthego:sound-diagnostics'
export const DIAG_LOG_KEY = 'infoonthego:sound-diagnostics-log'
export const SOUND_DIAGNOSTICS_VERSION = 'v6'
const PENDING_CAMERA_KEY = 'infoonthego:sound-diagnostics-camera-open'
const SLOW_REQUEST_MS = 8000
const MAX_ENTRIES = 600
const SNAPSHOT_MS = 5000
const UUID_SEGMENT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const EMAIL_SEGMENT = /[^\s/]+@[^\s/]+/i
const LONG_ID_SEGMENT = /^[A-Za-z0-9_-]{16,}$/

export function classifyMediaSrc(src) {
  const raw = String(src || '')
  if (!raw) return '-'
  if (raw.startsWith('blob:')) return 'blob'
  if (raw.startsWith('data:')) return 'data'
  if (raw.startsWith('file:')) return 'file'
  if (raw.startsWith('mediastream:')) return 'stream'
  try {
    const url = new URL(raw, 'https://infoonthego.invalid')
    if (url.protocol === 'blob:') return 'blob'
    if (url.protocol === 'data:') return 'data'
    if (url.protocol === 'file:') return 'file'
    const host = url.hostname
    const appHost = host === 'infoonthego.invalid' || host.endsWith('infoonthego.vercel.app') || host === 'infoonthego.com' || host.endsWith('.infoonthego.com')
    return appHost ? 'app-asset' : 'remote-media'
  } catch {
    return 'unknown'
  }
}

export function sanitizeNetworkPath(input, base = typeof window === 'undefined' ? 'https://infoonthego.invalid' : window.location.href) {
  try {
    const url = new URL(typeof input === 'string' ? input : input?.url || '', base)
    const pathname = url.pathname || '/'
    if (!pathname.startsWith('/api/') && !pathname.startsWith('/assets/')) return '/app'
    const parts = pathname.split('/').map((part) => {
      if (!part) return part
      if (UUID_SEGMENT.test(part) || EMAIL_SEGMENT.test(part) || LONG_ID_SEGMENT.test(part)) return ':id'
      return part.slice(0, 40)
    })
    return parts.join('/').slice(0, 80) || '/'
  } catch {
    return '?'
  }
}

const state = {
  installed: false,
  active: false,
  boot: 0,
  entries: [],
  saveTimer: null,
  tracks: new Set(),
  audioContexts: new Set(),
  intervals: new Set(),
  timeouts: new Set(),
  listeners: { window: {}, document: {} },
  listenerTargets: [],
  listenerRegistry: new WeakMap(),
  pendingSystemCamera: false,
  systemCameraOpenedAt: 0,
  // v6 (file picker lock): how the previous picker session ended, and whether
  // Safari showed anything (blur or hidden) after the latest open.
  lastCameraEnd: '',
  cameraOpenSeq: 0,
  cameraShownSeq: 0,
  cameraNotShownSeq: 0,
  lastScale: 1,
  last: '',
  native: {},
  subscribers: new Set(),
}

function storage() {
  try { return window.localStorage } catch { return null }
}

export function isSoundDiagnosticsEnabled() {
  return storage()?.getItem(DIAG_FLAG_KEY) === '1'
}

function stamp() {
  const d = new Date()
  const p = (n, l = 2) => String(n).padStart(l, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`
}

// Short code location (file:line of the calling app code), no arguments or data.
function where() {
  const lines = String(new Error().stack || '').split('\n').slice(1)
  const own = /soundDiagnostics/
  const out = []
  for (const line of lines) {
    if (own.test(line)) continue
    const m = line.match(/([^/\s()]+\.js):(\d+):(\d+)/)
    const fn = (line.trim().match(/^(?:at\s+)?([\w$.<>]+)[@\s(]/) || [])[1]
    if (m) out.push(`${fn && fn !== 'at' ? `${fn}@` : ''}${m[1]}:${m[2]}`)
    if (out.length === 3) break
  }
  return out.join(' < ')
}

function persistSoon() {
  if (state.saveTimer) return
  const st = state.native.setTimeout || window.setTimeout
  state.saveTimer = st.call(window, persistNow, 400)
}

function persistNow() {
  state.saveTimer = null
  try { storage()?.setItem(DIAG_LOG_KEY, JSON.stringify(state.entries.slice(-MAX_ENTRIES))) } catch { /* storage full or blocked */ }
  state.subscribers.forEach((fn) => { try { fn() } catch { /* ignore */ } })
}

export function record(kind, detail = '', withWhere = false) {
  if (!state.active) return
  const entry = { t: stamp(), b: state.boot, k: kind }
  if (detail) entry.d = String(detail).slice(0, 160)
  if (withWhere) {
    const w = where()
    if (w) entry.w = w
  }
  state.entries.push(entry)
  if (state.entries.length > MAX_ENTRIES) state.entries.splice(0, state.entries.length - MAX_ENTRIES)
  persistSoon()
}

function liveTracks() {
  return [...state.tracks].filter((t) => t.readyState === 'live')
}

// Listeners still attached to live targets: window, document and elements that
// are still in the page. Listeners on removed elements disappear with them.
function liveListenerCount() {
  let total = 0
  const keep = []
  for (const ref of state.listenerTargets) {
    const target = ref.deref()
    if (!target) continue
    const entry = state.listenerRegistry.get(target)
    if (!entry || entry.size === 0) continue
    keep.push(ref)
    if (typeof Node !== 'undefined' && target instanceof Node && target !== document && !target.isConnected) continue
    for (const set of entry.values()) total += set.size
  }
  state.listenerTargets = keep
  return total
}

export function getSnapshot() {
  const tracks = liveTracks()
  const media = typeof document === 'undefined' ? [] : [...document.querySelectorAll('video, audio')]
  const top = (obj) => Object.entries(obj).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => `${k}:${n}`).join(',')
  return {
    cameraTracks: tracks.filter((t) => t.kind === 'video').length,
    micTracks: tracks.filter((t) => t.kind === 'audio').length,
    audioContexts: [...state.audioContexts].filter((c) => c.state !== 'closed').map((c) => c.state).join(',') || '0',
    mediaElements: media.length,
    mediaPlaying: media.filter((m) => !m.paused).length,
    intervals: state.intervals.size,
    timeouts: state.timeouts.size,
    listeners: liveListenerCount(),
    scale: Number((window.visualViewport?.scale ?? 1).toFixed(2)),
    layoutWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    online: navigator.onLine !== false,
    windowListeners: top(state.listeners.window),
    documentListeners: top(state.listeners.document),
  }
}

function snapshotLine() {
  const s = getSnapshot()
  // listeners = still attached to live targets (window, document, elements in the page)
  return `cam=${s.cameraTracks} mic=${s.micTracks} audioCtx=${s.audioContexts} media=${s.mediaElements}/${s.mediaPlaying}playing intervals=${s.intervals} timeouts=${s.timeouts} listeners=${s.listeners} zoom=${s.scale} width=${s.layoutWidth}/${s.scrollWidth} ${s.online ? 'online' : 'offline'} win[${s.windowListeners}] doc[${s.documentListeners}]`
}

function snapshot(reason, force = false) {
  const line = snapshotLine()
  if (!force && line === state.last) return
  state.last = line
  record(`snapshot:${reason}`, line)
}

function watchTrack(track) {
  if (!track || state.tracks.has(track)) return
  state.tracks.add(track)
  const label = `${track.kind}`
  track.addEventListener('ended', () => { record('track.ended', label); snapshot('track') })
  track.addEventListener('mute', () => record('track.mute', label))
  track.addEventListener('unmute', () => record('track.unmute', label))
}

function wrapMethod(owner, name, wrapperFactory) {
  const original = owner?.[name]
  if (typeof original !== 'function' || original.__soundDiag) return
  const wrapped = wrapperFactory(original)
  wrapped.__soundDiag = true
  try { owner[name] = wrapped } catch { /* read-only in some engines */ }
}

function installMedia() {
  const md = navigator.mediaDevices
  if (md) {
    wrapMethod(md, 'getUserMedia', (original) => function getUserMedia(constraints) {
      const kinds = ['video', 'audio'].filter((k) => constraints?.[k]).join('+') || 'none'
      record('camera/mic.request', kinds, true)
      const result = original.call(md, constraints)
      Promise.resolve(result).then((stream) => {
        stream?.getTracks?.().forEach(watchTrack)
        record('camera/mic.granted', kinds)
        snapshot('getUserMedia', true)
      }, (error) => record('camera/mic.refused', `${kinds} ${error?.name || 'error'}`))
      return result
    })
  }
  if (typeof MediaStreamTrack !== 'undefined') {
    wrapMethod(MediaStreamTrack.prototype, 'stop', (original) => function stop() {
      record('track.stop', this.kind, true)
      const out = original.call(this)
      snapshot('track.stop', true)
      return out
    })
  }
  const P = typeof HTMLMediaElement !== 'undefined' ? HTMLMediaElement.prototype : null
  const describe = (el) => {
    const tag = String(el?.tagName || 'media').toLowerCase()
    if (el?.srcObject) return `${tag} camera-stream muted=${Boolean(el.muted)}`
    return `${tag} ${classifyMediaSrc(el?.currentSrc || el?.src || '')} muted=${Boolean(el.muted)}`
  }
  if (P) {
    wrapMethod(P, 'play', (original) => function play() { record('media.play', describe(this), true); return original.call(this) })
    wrapMethod(P, 'pause', (original) => function pause() { record('media.pause', describe(this)); return original.call(this) })
  }
}

function installAudio() {
  for (const key of ['AudioContext', 'webkitAudioContext']) {
    const Ctor = window[key]
    if (typeof Ctor !== 'function' || Ctor.__soundDiag) continue
    const Wrapped = function (...args) {
      record('audio.context.create', key, true)
      const ctx = new Ctor(...args)
      state.audioContexts.add(ctx)
      ctx.addEventListener?.('statechange', () => record('audio.context.state', ctx.state))
      return ctx
    }
    Wrapped.prototype = Ctor.prototype
    Wrapped.__soundDiag = true
    try { window[key] = Wrapped } catch { /* ignore */ }
  }
  const proto = window.BaseAudioContext?.prototype || window.AudioContext?.prototype
  if (proto) {
    for (const m of ['resume', 'suspend', 'close']) {
      wrapMethod(proto, m, (original) => function (...args) { record(`audio.context.${m}`, '', true); return original.apply(this, args) })
    }
  }
  if (typeof window.Audio === 'function' && !window.Audio.__soundDiag) {
    const NativeAudio = window.Audio
    const WrappedAudio = function (...args) { record('audio.element.create', '', true); return new NativeAudio(...args) }
    WrappedAudio.prototype = NativeAudio.prototype
    WrappedAudio.__soundDiag = true
    try { window.Audio = WrappedAudio } catch { /* ignore */ }
  }
  const synth = window.speechSynthesis
  if (synth) {
    for (const m of ['speak', 'cancel', 'pause', 'resume']) {
      const original = synth[m]
      if (typeof original !== 'function' || original.__soundDiag) continue
      const wrapped = function (...args) { record(`speech.${m}`, '', true); return original.apply(synth, args) }
      wrapped.__soundDiag = true
      try { synth[m] = wrapped } catch { /* ignore */ }
    }
  }
  if (typeof navigator.vibrate === 'function') {
    wrapMethod(navigator, 'vibrate', (original) => function vibrate(pattern) {
      record('vibrate', Array.isArray(pattern) ? pattern.join('-') : String(pattern), true)
      return original.call(navigator, pattern)
    })
  }
}

function installTimersAndListeners() {
  const w = window
  state.native.setTimeout = w.setTimeout
  state.native.setInterval = w.setInterval
  const nativeSetTimeout = w.setTimeout
  const nativeClearTimeout = w.clearTimeout
  const nativeSetInterval = w.setInterval
  const nativeClearInterval = w.clearInterval
  w.setInterval = function (...args) { const id = nativeSetInterval.apply(w, args); state.intervals.add(id); return id }
  w.clearInterval = function (id) { state.intervals.delete(id); return nativeClearInterval.call(w, id) }
  w.setTimeout = function (fn, ...rest) {
    let id
    const run = typeof fn === 'function' ? function (...a) { state.timeouts.delete(id); return fn.apply(this, a) } : fn
    id = nativeSetTimeout.call(w, run, ...rest)
    state.timeouts.add(id)
    return id
  }
  w.clearTimeout = function (id) { state.timeouts.delete(id); return nativeClearTimeout.call(w, id) }

  const ET = window.EventTarget?.prototype
  if (!ET || typeof WeakRef === 'undefined') return
  const add = ET.addEventListener
  const remove = ET.removeEventListener
  const bucket = (target) => (target === window ? state.listeners.window : target === document ? state.listeners.document : null)
  const keyOf = (type, options) => `${type}|${options === true || options?.capture === true ? 'c' : 'b'}`
  ET.addEventListener = function (type, listener, options) {
    if (listener) {
      let entry = state.listenerRegistry.get(this)
      if (!entry) {
        entry = new Map()
        state.listenerRegistry.set(this, entry)
        state.listenerTargets.push(new WeakRef(this))
      }
      const key = keyOf(type, options)
      if (!entry.has(key)) entry.set(key, new Set())
      const set = entry.get(key)
      if (!set.has(listener)) {
        set.add(listener)
        const b = bucket(this)
        if (b) b[type] = (b[type] || 0) + 1
      }
    }
    return add.call(this, type, listener, options)
  }
  ET.removeEventListener = function (type, listener, options) {
    const set = listener ? state.listenerRegistry.get(this)?.get(keyOf(type, options)) : null
    if (set?.delete(listener)) {
      const b = bucket(this)
      if (b && b[type]) b[type] -= 1
    }
    return remove.call(this, type, listener, options)
  }
}

function setPendingCamera(open) {
  state.pendingSystemCamera = open
  state.systemCameraOpenedAt = open ? Date.now() : 0
  try {
    if (open) storage()?.setItem(PENDING_CAMERA_KEY, String(Date.now()))
    else storage()?.removeItem(PENDING_CAMERA_KEY)
  } catch { /* ignore */ }
}

// An answer after a not-shown verdict means the verdict was wrong for that
// tap (Safari showed the picker without blurring the page).
function afterNotShown() {
  return state.cameraNotShownSeq && state.cameraNotShownSeq === state.cameraOpenSeq ? ' (after not-shown)' : ''
}

function cameraOpenFor() {
  return state.systemCameraOpenedAt ? ` after ${((Date.now() - state.systemCameraOpenedAt) / 1000).toFixed(1)} s` : ''
}

function installViewportAndNetwork() {
  const vv = window.visualViewport
  if (vv) {
    vv.addEventListener('resize', () => {
      const scale = Number(vv.scale.toFixed(2))
      if (scale !== state.lastScale) {
        record('viewport.zoom', `${state.lastScale} -> ${scale} width=${document.documentElement.clientWidth}/${document.documentElement.scrollWidth}`)
        state.lastScale = scale
      }
    })
  }
  const orientation = window.screen?.orientation
  orientation?.addEventListener?.('change', () => record('viewport.orientation', orientation.type))
  window.addEventListener('online', () => record('network.online'))
  window.addEventListener('offline', () => record('network.offline'))
  const nativeFetch = window.fetch
  if (typeof nativeFetch === 'function' && !nativeFetch.__soundDiag) {
    const wrapped = function (input, init) {
      const started = Date.now()
      return nativeFetch.call(this, input, init).then((res) => {
        const ms = Date.now() - started
        if (!res.ok || ms > SLOW_REQUEST_MS) record(res.ok ? 'network.slow' : 'network.error', `${sanitizeNetworkPath(input)} ${res.status} ${ms} ms`)
        return res
      }, (error) => {
        record('network.failed', `${sanitizeNetworkPath(input)} ${error?.name || 'error'} ${Date.now() - started} ms`)
        throw error
      })
    }
    wrapped.__soundDiag = true
    window.fetch = wrapped
  }
}

function installLifecycle(startReason) {
  const nav = performance.getEntriesByType?.('navigation')?.[0]
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true
  const ios = (navigator.userAgent.match(/OS (\d+)_(\d+)/) || []).slice(1).join('.')
  try {
    const openedAt = Number(storage()?.getItem(PENDING_CAMERA_KEY) || 0)
    if (openedAt) {
      record('system-camera.unfinished', `previous session ended ${Math.round((Date.now() - openedAt) / 1000)} s after the system camera opened, without a photo or cancel`)
      storage()?.removeItem(PENDING_CAMERA_KEY)
    }
  } catch { /* ignore */ }
  record(startReason, `${nav?.type || 'navigate'} ${standalone ? 'installed-app' : 'browser'}${ios ? ` iOS ${ios}` : ''} diag-${SOUND_DIAGNOSTICS_VERSION}`)
  const on = (target, type, fn) => target.addEventListener(type, fn, { capture: true })
  on(document, 'visibilitychange', () => {
    if (document.visibilityState === 'hidden') state.cameraShownSeq = state.cameraOpenSeq
    record(document.visibilityState === 'hidden' ? 'app.hidden' : 'app.visible')
    snapshot('visibility', true)
    if (document.visibilityState === 'hidden') persistNow()
    if (state.pendingSystemCamera) record('system-camera.still-open', `app ${document.visibilityState}${cameraOpenFor()}`)
  })
  on(window, 'pagehide', (e) => { record('app.pagehide', e.persisted ? 'cached' : 'closed'); persistNow() })
  on(window, 'pageshow', (e) => record('app.pageshow', e.persisted ? 'from-cache' : 'fresh'))
  on(document, 'freeze', () => { record('app.freeze'); persistNow() })
  on(document, 'resume', () => record('app.resume'))
  on(window, 'focus', (e) => {
    if (e.target !== window) return
    record('app.focus')
    // Back from the iPhone system camera without a photo: no change event comes.
    if (state.pendingSystemCamera) {
      const st = state.native.setTimeout || window.setTimeout
      st.call(window, () => {
        if (state.pendingSystemCamera) { const t = cameraOpenFor(); setPendingCamera(false); state.lastCameraEnd = 'no-answer'; record('system-camera.closed', `no photo returned${t}${afterNotShown()}`) }
      }, 1500)
    }
  })
  on(window, 'blur', (e) => { if (e.target === window) { state.cameraShownSeq = state.cameraOpenSeq; record('app.blur') } })
  // System camera via file input (Scan): log the open and whether a photo came back.
  on(document, 'click', (e) => {
    const input = e.target?.closest?.('input[type="file"]')
    if (input) {
      // A previous session that never got change, cancel or the focus fallback
      // is still waiting for Safari's answer.
      const previous = state.pendingSystemCamera ? 'unanswered' : (state.lastCameraEnd || 'none')
      setPendingCamera(true)
      const seq = state.cameraOpenSeq + 1
      state.cameraOpenSeq = seq
      record('system-camera.open', `${input.getAttribute('capture') ? `capture=${input.getAttribute('capture')}` : 'file-picker'} prev=${previous}`, true)
      // Safari blurs or hides the page when its picker or camera appears.
      // Neither within 2 s: Safari did not show the picker for this tap.
      const st = state.native.setTimeout || window.setTimeout
      st.call(window, () => {
        if (state.cameraOpenSeq !== seq || state.cameraShownSeq === seq || !state.pendingSystemCamera) return
        state.cameraNotShownSeq = seq
        record('system-camera.not-shown', `no blur or hidden within 2 s; visibility ${document.visibilityState}`)
      }, 2000)
    }
  })
  on(document, 'cancel', (e) => {
    if (e.target?.type === 'file') { const t = cameraOpenFor(); setPendingCamera(false); state.lastCameraEnd = 'cancel'; record('system-camera.closed', `cancelled${t}${afterNotShown()}`) }
  })
  on(document, 'change', (e) => {
    const input = e.target
    if (input?.type === 'file') { const t = cameraOpenFor(); setPendingCamera(false); state.lastCameraEnd = input.files?.length ? 'photo' : 'empty'; record('system-camera.result', `${input.files?.length ? 'photo' : 'cancelled'}${t}${afterNotShown()}`) }
  })
  on(document, 'play', (e) => { if (e.target?.tagName) record('media.playing', e.target.tagName.toLowerCase()) })
  on(document, 'ended', (e) => { if (e.target?.tagName) record('media.ended', e.target.tagName.toLowerCase()) })
  // Tab changes: the app sets document.title per section.
  let lastTitle = document.title
  const titleObserver = new MutationObserver(() => {
    if (document.title !== lastTitle) {
      lastTitle = document.title
      record('tab', document.title.replace(/\s*[–-]\s*InfoOnTheGo\s*$/, ''))
      snapshot('tab')
    }
  })
  const head = document.head || document.documentElement
  titleObserver.observe(head, { subtree: true, childList: true, characterData: true })
  state.native.setInterval.call(window, () => { if (document.visibilityState === 'visible') snapshot('periodic') }, SNAPSHOT_MS)
}

// Called from main.jsx before the app renders. Does nothing unless the admin
// switched diagnostics on for this device.
export function installSoundDiagnosticsIfEnabled(startReason = 'app.start') {
  if (state.installed || typeof window === 'undefined' || !isSoundDiagnosticsEnabled()) return false
  try { state.entries = JSON.parse(storage()?.getItem(DIAG_LOG_KEY) || '[]') } catch { state.entries = [] }
  state.boot = (state.entries.at(-1)?.b || 0) + 1
  state.installed = true
  state.active = true
  installTimersAndListeners()
  installMedia()
  installAudio()
  installLifecycle(startReason)
  installViewportAndNetwork()
  return true
}

export function enableSoundDiagnostics() {
  try { storage()?.setItem(DIAG_FLAG_KEY, '1') } catch { /* ignore */ }
  if (state.installed) {
    state.active = true
    record('diagnostics.on')
    return true
  }
  return installSoundDiagnosticsIfEnabled('diagnostics.on')
}

// Stops logging and removes the switch; the wrappers stay passive until reload.
export function disableSoundDiagnostics() {
  state.active = false
  try { storage()?.removeItem(DIAG_FLAG_KEY) } catch { /* ignore */ }
}

export function clearSoundDiagnosticsLog() {
  state.entries = []
  try { storage()?.removeItem(DIAG_LOG_KEY) } catch { /* ignore */ }
  persistNow()
}

export function getSoundDiagnosticsLog() {
  return state.entries.slice()
}

export function isSoundDiagnosticsActive() {
  return state.active
}

export function subscribeSoundDiagnostics(fn) {
  state.subscribers.add(fn)
  return () => state.subscribers.delete(fn)
}

export function formatSoundDiagnosticsLog(entries = state.entries) {
  return entries.map((e) => `#${e.b} ${e.t} ${e.k}${e.d ? ` ${e.d}` : ''}${e.w ? ` [${e.w}]` : ''}`).join('\n')
}

// Admin marks what they heard or saw, to line it up with the log.
export function markObservation(what) {
  if (!state.installed && isSoundDiagnosticsEnabled()) installSoundDiagnosticsIfEnabled('diagnostics.resumed')
  record(`mark.${what}`)
  snapshot('mark', true)
  persistNow()
}
