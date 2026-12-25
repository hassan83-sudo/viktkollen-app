// Temporary admin-only panel for the click-sound diagnostics. Remove together
// with soundDiagnostics.js when the cause has been identified.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  clearSoundDiagnosticsLog,
  disableSoundDiagnostics,
  enableSoundDiagnostics,
  formatSoundDiagnosticsLog,
  getSnapshot,
  getSoundDiagnosticsLog,
  isSoundDiagnosticsActive,
  isSoundDiagnosticsEnabled,
  markObservation,
  subscribeSoundDiagnostics,
} from './soundDiagnostics.js'

const box = { position: 'fixed', inset: '12px 12px 96px', zIndex: 9999, display: 'flex', flexDirection: 'column', gap: 8, padding: 12, borderRadius: 16, background: '#0b1224', color: '#fff', border: '1px solid #7c3aed', fontSize: 13 }
const SOUND_DIAGNOSTICS_VERSION = 'v3'
const btn = { padding: '6px 10px', borderRadius: 999, border: '1px solid rgba(255,255,255,.4)', background: 'rgba(255,255,255,.08)', color: '#fff', fontSize: 13 }

export default function SoundDiagnosticsPanel() {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(isSoundDiagnosticsActive())
  const [, setTick] = useState(0)
  const [copied, setCopied] = useState('')

  useEffect(() => subscribeSoundDiagnostics(() => setTick((n) => n + 1)), [])

  const log = getSoundDiagnosticsLog()
  const snap = active ? getSnapshot() : null
  const text = formatSoundDiagnosticsLog(log)

  async function copy() {
    try {
      await navigator.clipboard.writeText(text || '(empty)')
      setCopied('Copied')
    } catch {
      setCopied('Copy failed – select the text and copy it')
    }
  }

  return (
    <>
      <button type="button" style={btn} onClick={() => setOpen(true)}>
        {active ? `● Sound diagnostics ${SOUND_DIAGNOSTICS_VERSION}` : `Sound diagnostics ${SOUND_DIAGNOSTICS_VERSION}`}
      </button>
      {open ? (
        <div style={box} role="dialog" aria-label="Sound diagnostics">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong>Sound diagnostics (admin) · {SOUND_DIAGNOSTICS_VERSION}</strong>
            <button type="button" style={btn} onClick={() => setOpen(false)}>Close</button>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {active
              ? <button type="button" style={btn} onClick={() => { disableSoundDiagnostics(); setActive(false) }}>Stop logging</button>
              : <button type="button" style={btn} onClick={() => { enableSoundDiagnostics(); setActive(true) }}>Start logging</button>}
            <button type="button" style={btn} onClick={copy}>Copy log</button>
            <button type="button" style={btn} onClick={() => { clearSoundDiagnosticsLog(); setCopied('') }}>Clear log</button>
          </div>
          {active ? (
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" style={{ ...btn, background: '#7f1d1d' }} onClick={() => { markObservation('click-heard'); setCopied('Click marked') }}>Click heard</button>
              <button type="button" style={{ ...btn, background: '#14532d' }} onClick={() => { markObservation('green-dot'); setCopied('Green dot marked') }}>Green dot</button>
            </div>
          ) : null}
          <small>{active ? 'Logging is on for this device, also after closing and reopening the app.' : 'Logging is off.'} {copied}</small>
          {snap ? (
            <small>
              Now: camera tracks {snap.cameraTracks} · mic tracks {snap.micTracks} · audio contexts {snap.audioContexts} · media {snap.mediaElements} ({snap.mediaPlaying} playing) · intervals {snap.intervals} · timeouts {snap.timeouts} · listeners {snap.listeners}
            </small>
          ) : null}
          <textarea readOnly value={text} style={{ flex: 1, minHeight: 0, width: '100%', boxSizing: 'border-box', background: '#020617', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 10, fontFamily: 'ui-monospace, monospace', fontSize: 11 }} />
          <small>{log.length} entries</small>
        </div>
      ) : null}
    </>
  )
}

// Two small buttons shown on every tab while logging is on, so the admin can
// mark the moment a click is heard or the green camera dot appears.
export function SoundDiagnosticsMarkers() {
  const [, setTick] = useState(0)
  const [flash, setFlash] = useState('')
  useEffect(() => subscribeSoundDiagnostics(() => setTick((n) => n + 1)), [])
  // Shown whenever logging is switched on for this device, on every tab.
  if (!(isSoundDiagnosticsActive() || isSoundDiagnosticsEnabled()) || typeof document === 'undefined') return null
  const mark = (what, label) => { markObservation(what); setFlash(label); window.setTimeout(() => setFlash(''), 1200) }
  return createPortal(
    <div data-sound-diagnostics-markers="" style={{ position: 'fixed', left: 8, bottom: 'calc(env(safe-area-inset-bottom, 0px) + 104px)', zIndex: 2147483000, display: 'flex', flexDirection: 'column', gap: 6, pointerEvents: 'auto' }}>
      <button type="button" style={{ ...btn, background: '#7f1d1d' }} onClick={() => mark('click-heard', 'Click marked')}>Click heard</button>
      <button type="button" style={{ ...btn, background: '#14532d' }} onClick={() => mark('green-dot', 'Green dot marked')}>Green dot</button>
      {flash ? <small style={{ color: '#fff', background: '#0b1224', padding: '2px 6px', borderRadius: 6 }}>{flash}</small> : null}
    </div>,
    document.body,
  )
}
