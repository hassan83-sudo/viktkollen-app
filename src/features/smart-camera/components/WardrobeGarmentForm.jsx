import { useRef, useState } from 'react'
import { useAppUpdateBlock } from '../../../services/appUpdateGate.js'
import { garmentTypes } from '../../../services/wardrobeStorage.js'
import { createWardrobePhoto } from '../../../services/wardrobePhoto.js'
import { wardrobePixlabEnabled } from '../../../services/wardrobePixlab.js'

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
  const generation = useRef(0)
  useAppUpdateBlock('scan', busy)
  useAppUpdateBlock('unsaved', Boolean(image) && !busy)

  async function choosePhoto(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || busy) return
    const current = ++generation.current
    setBusy(true)
    setImage('')
    setNotice('')
    try {
      const photo = await createWardrobePhoto(file)
      if (current !== generation.current) return
      setImage(photo)
      setNotice(wardrobePixlabEnabled() ? 'Bakgrunden är borttagen. Granska plagget innan du sparar.' : 'Bilden är klar att sparas. Ange plaggets namn.')
    } catch (error) {
      if (current !== generation.current) return
      if (['person-detected', 'check-unavailable'].includes(error?.code)) {
        setNotice(error.message)
      } else if (error?.code === 'wardrobe-login-required') {
        setNotice('Logga in för att ta bort bakgrunden.')
      } else if (['background-removal-failed', 'background-image-too-large'].includes(error?.code)) {
        setNotice('Bakgrunden kunde inte tas bort. Ingen ny bild har sparats. Välj en annan bild eller försök igen.')
      } else {
        setNotice('Bilden kunde inte läsas. Välj JPG, PNG eller WebP, högst 8 MB.')
      }
    } finally {
      if (current === generation.current) setBusy(false)
    }
  }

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
    <label>Fotografera eller välj bild<input type="file" accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} disabled={busy} /></label>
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
