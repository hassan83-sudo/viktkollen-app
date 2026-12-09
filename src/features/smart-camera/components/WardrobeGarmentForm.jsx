import { useEffect, useRef, useState } from 'react'
import { useAppUpdateBlock } from '../../../services/appUpdateGate.js'
import { garmentTypes } from '../../../services/wardrobeStorage.js'
import { createWardrobePhoto } from '../../../services/wardrobePhoto.js'
import { wardrobePixlabEnabled } from '../../../services/wardrobePixlab.js'
import { garmentNotIsolatedNotice, garmentUncertainNotice } from './wardrobeGarmentNotices.js'
import { imageFromPasteEvent, isEditableTarget } from './wardrobePaste.js'
import './wardrobePaste.css'

const pastedTypes = ['image/png', 'image/jpeg', 'image/webp']
const pastedName = (type) => `urklipp.${type === 'image/jpeg' ? 'jpg' : type.split('/')[1] || 'png'}`

const ClipboardIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><rect x="8" y="3" width="8" height="4" rx="1" /><path d="M16 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2" /></svg>

export default function WardrobeGarmentForm({ onAdd }) {
  const nameInput = useRef(null)
  const [name, setName] = useState('')
  const [type, setType] = useState(garmentTypes[0])
  const [color, setColor] = useState('#446fa4')
  const [image, setImage] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [tipsVisible, setTipsVisible] = useState(() => {
    try { return localStorage.getItem('wardrobe-photo-tips-hidden') !== 'true' } catch { return true }
  })
  function toggleTips() {
    const next = !tipsVisible
    setTipsVisible(next)
    try { localStorage.setItem('wardrobe-photo-tips-hidden', String(!next)) } catch { /* Storage may be unavailable. */ }
  }
  const cameraInput = useRef(null)
  const libraryInput = useRef(null)
  const [pasteFallback, setPasteFallback] = useState(false)
  const busyRef = useRef(false)
  const generation = useRef(0)
  useAppUpdateBlock('scan', busy)
  useAppUpdateBlock('unsaved', Boolean(image) && !busy)

  async function choosePhoto(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    await processPhoto(file)
  }

  // Every source (camera, library, paste) goes through createWardrobePhoto
  // exactly once: the person check before upload, then the PixLab rules.
  async function processPhoto(file) {
    if (!file || busyRef.current) return
    busyRef.current = true
    setPasteFallback(false)
    const current = ++generation.current
    setBusy(true)
    setImage('')
    setNotice('')
    try {
      let uncertain = false
      const photo = await createWardrobePhoto(file, { onWarning: () => { uncertain = true } })
      if (current !== generation.current) return
      setImage(photo)
      setNotice(uncertain ? garmentUncertainNotice : wardrobePixlabEnabled() ? 'Bakgrunden är borttagen. Granska plagget innan du sparar.' : 'Bilden är klar att sparas. Ange plaggets namn.')
    } catch (error) {
      if (current !== generation.current) return
      if (['person-detected', 'check-unavailable'].includes(error?.code)) {
        setNotice(error.message)
      } else if (error?.code === 'wardrobe-login-required') {
        setNotice('Logga in för att ta bort bakgrunden.')
      } else if (error?.code === 'garment-not-isolated') {
        setNotice(garmentNotIsolatedNotice)
      } else if (['background-removal-failed', 'background-image-too-large'].includes(error?.code)) {
        setNotice('Bakgrunden kunde inte tas bort. Ingen ny bild har sparats. Välj en annan bild eller försök igen.')
      } else {
        setNotice('Bilden kunde inte läsas. Välj JPG, PNG eller WebP, högst 8 MB.')
      }
    } finally {
      busyRef.current = false
      if (current === generation.current) setBusy(false)
    }
  }

  function offerLibrary(message) {
    setNotice(message)
    setPasteFallback(true)
  }

  // Klistra in bild: reads the clipboard only on this tap. The browser may ask
  // for permission first (Chrome/Android) or show its own Klistra in bubble
  // (Safari/iPhone). Without access, the photo library is offered instead.
  async function pasteFromClipboard() {
    if (busyRef.current) return
    if (typeof navigator === 'undefined' || typeof navigator.clipboard?.read !== 'function') {
      offerLibrary('Webbläsaren låter inte appen läsa bilder från urklipp. Välj bilden från bildbiblioteket i stället.')
      return
    }
    let items
    try {
      items = await navigator.clipboard.read()
    } catch {
      offerLibrary('Appen fick inte läsa urklipp. Tillåt åtkomst och försök igen, eller välj bilden från bildbiblioteket.')
      return
    }
    for (const item of items || []) {
      const type = pastedTypes.find((value) => item.types?.includes(value)) || item.types?.find((value) => value.startsWith('image/'))
      if (!type) continue
      try {
        const blob = await item.getType(type)
        await processPhoto(new File([blob], pastedName(type), { type: blob.type || type }))
      } catch {
        offerLibrary('Bilden i urklipp kunde inte läsas. Välj bilden från bildbiblioteket i stället.')
      }
      return
    }
    offerLibrary('Urklipp innehåller ingen bild. Kopiera en bild eller skärmbild, eller välj den från bildbiblioteket.')
  }

  // Ctrl + V (Windows) and Cmd + V (Mac) while this form is open. Pastes into
  // text fields are left alone, and nothing else in the app listens for it.
  const pasteHandler = useRef(null)
  pasteHandler.current = (event) => {
    if (isEditableTarget(event.target)) return
    const file = imageFromPasteEvent(event)
    if (!file) return
    event.preventDefault()
    void processPhoto(file)
  }
  useEffect(() => {
    const onPaste = (event) => pasteHandler.current?.(event)
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [])

  const canSave = !busy && Boolean(name.trim())
  function save(nextPhoto) {
    const enteredName = nameInput.current?.value?.trim() || ''
    if (busy || !enteredName) {
      nameInput.current?.focus()
      return
    }
    if (onAdd({ name: enteredName.slice(0, 60), type, color, image })) {
      generation.current += 1
      if (nameInput.current) nameInput.current.value = ''
      setName('')
      setImage('')
      setNotice('Plagget är sparat lokalt.')
      if (nextPhoto) cameraInput.current?.click()
    }
  }

  return <form className="wardrobe-form" onSubmit={(event) => { event.preventDefault(); save(false) }} aria-label="Lägg till plagg">
    <h4>Lägg till plagg</h4>
    <p>Fotografera ett plagg eller välj en bild. Ange namn, typ och färg.{!wardrobePixlabEnabled() && ' Ingen AI-analys används.'}</p>
    <p>{wardrobePixlabEnabled() ? 'Bilden kontrolleras lokalt för människor och får metadata borttagen innan den skickas till PixLab för bakgrundsborttagning. Granska resultatet innan plagget sparas i den här webbläsaren.' : 'Bilden kontrolleras lokalt för människor, förminskas och får GPS-metadata borttagen. Plagget sparas endast i den här webbläsaren.'}</p>
    <section aria-label="Fototips">
      <button type="button" aria-expanded={tipsVisible} aria-controls="wardrobe-photo-tips" onClick={toggleTips}>
        Tips för bästa bildresultat – {tipsVisible ? 'Dölj' : 'Visa'}
      </button>
      <div id="wardrobe-photo-tips" hidden={!tipsVisible}>
        <ul>
          <li>Mörka kläder – vit eller ljus bakgrund.</li>
          <li>Vita kläder – mörk bakgrund.</li>
          <li>Färgade kläder – neutral, enfärgad bakgrund.</li>
          <li>Lägg plagget plant med tydliga konturer.</li>
          <li>Undvik andra kläder och föremål runt plagget.</li>
          <li>Använd bra belysning.</li>
        </ul>
        <p>Tipsen är rekommendationer, inte krav.</p>
      </div>
    </section>
    <label>Ta bild med kameran<input ref={cameraInput} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={choosePhoto} disabled={busy} /></label>
    <label>Fotografera eller välj bild<input ref={libraryInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} disabled={busy} /></label>
    <div className="wardrobe-paste">
      <button type="button" className="wardrobe-paste-button" onClick={pasteFromClipboard} disabled={busy} aria-describedby="wardrobe-paste-hint"><ClipboardIcon />Klistra in bild</button>
      <p id="wardrobe-paste-hint" className="wardrobe-paste-hint">Kopiera en bild eller skärmbild och tryck här. På dator fungerar även Ctrl + V eller Cmd + V.</p>
      {pasteFallback && <button type="button" className="wardrobe-paste-button" onClick={() => libraryInput.current?.click()} disabled={busy}>Välj från bildbiblioteket</button>}
    </div>
    {image && <>
      <img className="wardrobe-photo-preview" src={image} alt="Förhandsvisning av nytt plagg" />
      <button type="button" disabled={busy} onClick={() => { generation.current += 1; setImage(''); setNotice('') }}>Ta bort osparad bild</button>
    </>}
    <label htmlFor="wardrobe-new-garment-name">Plaggets namn</label>
    <input id="wardrobe-new-garment-name" ref={nameInput} type="text" autoComplete="off" maxLength={60} required onInput={(event) => setName(event.currentTarget.value)} />
    <label>Plaggtyp<select value={type} onChange={(e) => setType(e.target.value)}>{garmentTypes.map((value) => <option key={value}>{value}</option>)}</select></label>
    <label>Färg på dockan<input type="color" value={color} onChange={(e) => setColor(e.target.value)} /></label>
    <button type="submit" disabled={!canSave}>Spara plagg</button>
    <button type="button" disabled={!canSave} onClick={() => save(true)}>Spara och fota nästa</button>
    <p role="status">{busy ? (wardrobePixlabEnabled() ? 'Kontrollerar bilden och tar bort bakgrunden…' : 'Läser bilden…') : notice}</p>
  </form>
}
