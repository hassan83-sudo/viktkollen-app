import { useEffect, useRef, useState } from 'react'
import { useAppUpdateBlock } from '../../../services/appUpdateGate.js'
import { garmentTypes } from '../../../services/wardrobeStorage.js'
import { createWardrobePhoto } from '../../../services/wardrobePhoto.js'
import WardrobeBrush from './WardrobeBrush.jsx'
import { wardrobeEngine } from '../../../services/wardrobeAI.js'
import { storablePhoto } from '../../../services/wardrobePhotoEncoding.js'
import { garmentNotIsolatedNotice } from './wardrobeGarmentNotices.js'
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
  const [diagnostic,setDiagnostic]=useState('')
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

  const [engine] = useState(wardrobeEngine)
  const [edit,setEdit] = useState(null)
  const [running,setRunning] = useState(false)
  const [encoding,setEncoding] = useState(false)
  const revision = useRef(0)
  useEffect(()=>()=>{ engine.stop(); generation.current++; revision.current++ },[engine])
  async function encode(canvas) {
    const id = ++revision.current
    setEncoding(true)
    try {
      const photo = await storablePhoto(canvas)
      if (id === revision.current) setImage(photo)
    } catch {
      if (id === revision.current) {
        setImage('')
        setNotice('Bilden kunde inte sparas. Välj en mindre bild.')
      }
    } finally { if (id === revision.current) setEncoding(false) }
  }
  async function applyModel(source,model,current) {
    setDiagnostic('')
    let result = source
    const start = performance.now()
    setRunning(model !== 'original')
    try {
      if (model !== 'original') result = await engine.run(source,model,(message)=>{
        if(current===generation.current) setDiagnostic(message)
      })
      if (current !== generation.current) return
      if(model==='auto') {
        model=engine.selected
      }
      setNotice(model === 'original' ? 'Originalbild. Sudda bakgrunden för hand.' :
        (model === 'bi' ? 'BiRefNet Lite' : model === 'fast' ? 'Snabb' : model === 'silueta' ? 'Silueta' : 'Detalj')+' · '+((performance.now()-start)/1000).toFixed(1)+' s. Granska kanterna innan du sparar.')
    } catch {
      if (current !== generation.current) return
      setDiagnostic(previous=>previous.endsWith('…') ? '' : previous)
      if(model==='auto' && edit) {
        setRunning(false)
        setNotice('BiRefNet avbröts. Din tidigare bild och dina penseldrag är kvar.')
        return
      }
      setNotice('Automatisk borttagning avbröts. Originalet visas för manuell redigering.')
    }
    setRunning(false)
    setEdit({source,result,id:current})
    await encode(result)
  }
  async function retry(model) {
    if (busyRef.current || encoding) return
    busyRef.current=true
    setBusy(true)
    await applyModel(edit.source,model,++generation.current)
    busyRef.current=false
    setBusy(false)
  }
  // Every source (camera, library, paste) goes through createWardrobePhoto
  // exactly once: local person check before any background processing.
  async function processPhoto(file) {
    if (!file || busyRef.current || encoding) return
    busyRef.current = true
    setPasteFallback(false)
    const current = ++generation.current
    setBusy(true)
    setImage('')
    setEdit(null)
    setDiagnostic('')
    setNotice('')
    try {
      const source = await createWardrobePhoto(file, { forEditor: true })
      if (current !== generation.current) return
      await applyModel(source,'fast',current)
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

  const canSave = !busy && !encoding && (!edit || Boolean(image)) && Boolean(name.trim())
  function save(nextPhoto) {
    const enteredName = nameInput.current?.value?.trim() || ''
    if (!canSave || !enteredName) {
      nameInput.current?.focus()
      return
    }
    if (onAdd({ name: enteredName.slice(0, 60), type, color, image })) {
      generation.current += 1
      if (nameInput.current) nameInput.current.value = ''
      setName(''); setEdit(null)
      setImage('')
      setNotice('Plagget är sparat lokalt.')
      if (nextPhoto) cameraInput.current?.click()
    }
  }

  return <form className="wardrobe-form" onSubmit={(event) => { event.preventDefault(); save(false) }} aria-label="Lägg till plagg">
    <h4>Lägg till plagg</h4>
    <p>Bakgrunden tas bort på din enhet efter en lokal personkontroll. Vid första användningen hämtas snabbläget och bildmotorn (cirka 26 MB).</p>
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
    {diagnostic && edit && <p role="status">{diagnostic}</p>}
    <p role="status">{busy ? (running ? 'Tar bort bakgrunden på enheten…' : 'Kontrollerar bilden…') : notice}</p>
    {running && <button type="button" onClick={()=>engine.stop()}>Avbryt och redigera manuellt</button>}
    {edit && <>
      <WardrobeBrush key={edit.id} {...edit} busy={busy||encoding} change={encode} retry={retry}/>
      <button type="button" disabled={busy||encoding} onClick={() => { generation.current += 1; setEdit(null); setImage(''); setNotice('') }}>Ta bort osparad bild</button>
    </>}
    <label htmlFor="wardrobe-new-garment-name">Plaggets namn</label>
    <input id="wardrobe-new-garment-name" ref={nameInput} type="text" autoComplete="off" maxLength={60} required onInput={(event) => setName(event.currentTarget.value)} />
    <label>Plaggtyp<select value={type} onChange={(e) => setType(e.target.value)}>{garmentTypes.map((value) => <option key={value}>{value}</option>)}</select></label>
    <label>Färg på dockan<input type="color" value={color} onChange={(e) => setColor(e.target.value)} /></label>
    <button type="submit" disabled={!canSave}>Spara plagg</button>
    <button type="button" disabled={!canSave} onClick={() => save(true)}>Spara och fota nästa</button>
  </form>
}



