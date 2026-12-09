import { useEffect, useRef, useState } from 'react'
import { useAppUpdateBlock } from '../../../services/appUpdateGate.js'
import { garmentTypes } from '../../../services/wardrobeStorage.js'
import { createWardrobePhoto } from '../../../services/wardrobePhoto.js'
import { wardrobePixlabEnabled } from '../../../services/wardrobePixlab.js'
import { garmentNotIsolatedNotice, garmentUncertainNotice } from './wardrobeGarmentNotices.js'

// Photograph several separate garments in a row (#227). Each photo goes
// through createWardrobePhoto exactly once (person check before any upload,
// then the existing PixLab policy), one at a time. Nothing is saved before
// "Spara alla"; every queued photo keeps a stable garment ID, so a retry after
// a partly failed save never adds a garment twice.

function photoError(error) {
  if (['person-detected', 'check-unavailable'].includes(error?.code)) return error.message
  if (error?.code === 'wardrobe-login-required') return 'Logga in för att ta bort bakgrunden.'
  if (error?.code === 'garment-not-isolated') return garmentNotIsolatedNotice
  if (['background-removal-failed', 'background-image-too-large'].includes(error?.code)) return 'Bakgrunden kunde inte tas bort. Ta bort bilden och försök igen.'
  return 'Bilden kunde inte läsas. Välj JPG, PNG eller WebP, högst 8 MB.'
}

export default function WardrobeBatchCapture({ onAdd, onDone }) {
  const [items, setItems] = useState([])
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const queue = useRef(Promise.resolve())
  const alive = useRef(true)
  const removed = useRef(new Set())
  const cameraInput = useRef(null)

  useEffect(() => () => { alive.current = false }, [])

  const processing = items.some((item) => item.status === 'processing')
  useAppUpdateBlock('scan', processing)
  useAppUpdateBlock('unsaved', items.length > 0 && !processing)

  const patch = (id, change) => setItems((current) => current.map((item) => item.id === id ? { ...item, ...change } : item))

  function addFiles(event) {
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    if (!files.length) return
    setNotice('')
    const added = files.map((file) => ({ id: crypto.randomUUID(), file }))
    setItems((current) => [...current, ...added.map(({ id }) => ({ id, status: 'processing', image: '', name: '', type: garmentTypes[0], color: '#446fa4', error: '' }))])
    added.forEach(({ id, file }) => {
      queue.current = queue.current.then(async () => {
        if (!alive.current || removed.current.has(id)) return
        try {
          let warning = ''
          const image = await createWardrobePhoto(file, { onWarning: () => { warning = garmentUncertainNotice } })
          if (alive.current && !removed.current.has(id)) patch(id, { status: 'ready', image, warning })
        } catch (error) {
          if (alive.current && !removed.current.has(id)) patch(id, { status: 'failed', error: photoError(error) })
        }
      })
    })
  }

  function remove(id) {
    removed.current.add(id)
    setItems((current) => current.filter((item) => item.id !== id))
  }

  const ready = items.filter((item) => item.status === 'ready')
  const missingName = ready.some((item) => !item.name.trim())
  const canSave = !saving && !processing && ready.length > 0 && !missingName

  function saveAll() {
    if (!canSave) return
    setSaving(true)
    const saved = []
    let failed = 0
    for (const item of ready) {
      const ok = onAdd({ id: item.id, name: item.name.trim().slice(0, 60), type: item.type, color: item.color, image: item.image })
      if (ok) saved.push(item.id)
      else { failed += 1; break }
    }
    setItems((current) => current.filter((item) => !saved.includes(item.id)))
    setSaving(false)
    const left = ready.length - saved.length
    if (failed) {
      setNotice(`${saved.length} av ${ready.length} plagg sparades. ${left} finns kvar här och kan sparas igen utan dubbletter.`)
    } else {
      setNotice(`${saved.length} plagg sparades.`)
      if (items.length === saved.length) onDone?.()
    }
  }

  return <section className="wardrobe-form wardrobe-batch" aria-label="Fotografera flera plagg">
    <h4>Fotografera flera plagg</h4>
    <p>Fota ett plagg i taget. Granska bilderna, ange namn och typ för varje plagg och spara sedan alla på en gång. Inget sparas innan du trycker på Spara alla.</p>
    <p>{wardrobePixlabEnabled() ? 'Varje bild kontrolleras lokalt för människor innan den skickas till PixLab för bakgrundsborttagning.' : 'Varje bild kontrolleras lokalt för människor, förminskas och får GPS-metadata borttagen.'}</p>
    <label>Ta bild på nästa plagg<input ref={cameraInput} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={addFiles} disabled={saving} /></label>
    <label>Välj en eller flera bilder<input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={addFiles} disabled={saving} /></label>
    {!!items.length && <ul className="wardrobe-batch-list">
      {items.map((item, index) => <li key={item.id} className="wardrobe-batch-item">
        {item.status === 'ready' && <img className="wardrobe-photo-preview" src={item.image} alt={`Förhandsvisning av plagg ${index + 1}`} />}
        {item.status === 'processing' && <p role="status">Plagg {index + 1}: {wardrobePixlabEnabled() ? 'kontrollerar bilden och tar bort bakgrunden…' : 'läser bilden…'}</p>}
        {item.status === 'failed' && <p role="alert">Plagg {index + 1}: {item.error}</p>}
        {item.status === 'ready' && item.warning && <p role="status">Plagg {index + 1}: {item.warning}</p>}
        {item.status === 'ready' && <>
          <label>Namn på plagg {index + 1}<input type="text" autoComplete="off" maxLength={60} required value={item.name} onChange={(event) => patch(item.id, { name: event.target.value })} /></label>
          <label>Plaggtyp för plagg {index + 1}<select value={item.type} onChange={(event) => patch(item.id, { type: event.target.value })}>{garmentTypes.map((value) => <option key={value}>{value}</option>)}</select></label>
          <label>Färg på dockan för plagg {index + 1}<input type="color" value={item.color} onChange={(event) => patch(item.id, { color: event.target.value })} /></label>
        </>}
        <button type="button" disabled={saving} onClick={() => remove(item.id)}>Ta bort bild {index + 1}</button>
      </li>)}
    </ul>}
    <button type="button" disabled={!canSave} onClick={saveAll}>Spara alla ({ready.length})</button>
    {missingName && <p>Ange ett namn för varje plagg innan du sparar.</p>}
    <p role="status">{notice}</p>
  </section>
}
