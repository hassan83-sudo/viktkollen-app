import { useEffect, useState } from 'react'
import { garmentTypes, isWardrobePhoto, markWardrobeWorn, readWardrobe, removeWardrobeGarment, updateWardrobe, wardrobeChangedEvent } from '../../../services/wardrobeStorage.js'
import WardrobeGarmentForm from './WardrobeGarmentForm.jsx'
import WardrobeBatchCapture from './WardrobeBatchCapture.jsx'
import { startWardrobeCloudSync } from '../../../services/wardrobeCloudSync.js'
import WardrobeMannequin from './WardrobeMannequin.jsx'
import './wardrobe.css'

// Hidden, not removed (#227): the stage header already says Min garderob.
const SHOW_WARDROBE_HEADER = false
// Hidden, not removed (#229).
const SHOW_SELECTION_HINT = false

const iconProps = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false' }
const ChevronIcon = ({ open }) => <svg {...iconProps} className="wardrobe-chevron" style={open ? { transform: 'rotate(180deg)' } : undefined}><path d="m6 9 6 6 6-6" /></svg>
const PencilIcon = () => <svg {...iconProps}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
const MinusCircleIcon = () => <svg {...iconProps}><circle cx="12" cy="12" r="9" /><path d="M8 12h8" /></svg>
const TrashIcon = () => <svg {...iconProps}><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /></svg>

export default function OutfitWardrobeSelection() {
  const [wardrobe, setWardrobe] = useState(readWardrobe)
  const [query, setQuery] = useState('')
  const [outfitName, setOutfitName] = useState('')
  const [notice, setNotice] = useState('')
  const [deleting, setDeleting] = useState(null)
  const [syncStatus, setSyncStatus] = useState('')
  const [editing, setEditing] = useState(null)
  const [tab, setTab] = useState('clothes')
  const [adding, setAdding] = useState(false)
  const [addMode, setAddMode] = useState('single')
  const [category, setCategory] = useState('Alla')
  const [activeGarment, setActiveGarment] = useState(null)
  useEffect(() => {
    const refresh = () => setWardrobe(readWardrobe())
    window.addEventListener(wardrobeChangedEvent, refresh)
    window.addEventListener('storage', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener(wardrobeChangedEvent, refresh)
      window.removeEventListener('storage', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])
  useEffect(() => {
    let disposed = false
    let stop = null
    void startWardrobeCloudSync((message) => { if (!disposed) setSyncStatus(message) }).then((cleanup) => {
      if (disposed) cleanup()
      else stop = cleanup
    })
    return () => { disposed = true; stop?.() }
  }, [])
  const selected = wardrobe.selectedGarmentIds.map((id) => wardrobe.garments.find((garment) => garment.id === id)).filter(Boolean)
  const garments = wardrobe.garments.filter((garment) => `${garment.name} ${garment.type}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()) && (tab !== 'categories' || category === 'Alla' || garment.type === category))

  function save(change) {
    try { setWardrobe(updateWardrobe(change)); setNotice(''); return true } catch {
      setNotice('Kunde inte spara lokalt. Lagringen kan vara full eller blockerad. Ta bort bilder och försök igen.'); return false
    }
  }

  // A garment that carries an ID (the multi-photo flow) is added at most once,
  // so a retry after a partly failed save never creates a duplicate.
  function addGarment(garment) {
    let full = false
    const ok = save((current) => {
      if (garment.id && current.garments.some((item) => item.id === garment.id)) return current
      if (current.garments.length >= 100) { full = true; return current }
      return { ...current, garments: [...current.garments, { ...garment, id: garment.id || crypto.randomUUID(), createdAt: new Date().toISOString() }] }
    })
    if (full) { setNotice('Garderoben rymmer högst 100 plagg. Ta bort ett först.'); return false }
    return ok
  }

  function toggleGarment(id) {
    save((current) => {
      const selected = current.selectedGarmentIds
      if (selected.includes(id)) return { ...current, selectedGarmentIds: selected.filter((value) => value !== id) }
      const garment = current.garments.find((item) => item.id === id)
      // Switching shoes replaces only the currently selected shoes, never saved garments.
      const withoutPreviousShoes = garment?.type === 'Skor'
        ? selected.filter((value) => current.garments.find((item) => item.id === value)?.type !== 'Skor')
        : selected
      return { ...current, selectedGarmentIds: [...withoutPreviousShoes, id] }
    })
  }

  const selectionActions = <div className="wardrobe-selection-actions">
    <button type="button" className="wardrobe-clear-selection" disabled={!selected.length} onClick={() => save((current) => ({ ...current, selectedGarmentIds: [] }))}>Avmarkera alla</button>
    <button type="button" className="wardrobe-wear-today" disabled={!selected.length} onClick={() => {
      try { setWardrobe(markWardrobeWorn(selected.map((garment) => garment.id))); setNotice('Valda plagg har markerats som använda idag.') } catch { setNotice('Kunde inte spara användningen.') }
    }}>Jag har dessa idag</button>
  </div>

  // #227/#229: the tabs and the storage info sit in the left column directly
  // under the outfit and above Valda plagg, whatever the number of garments.
  const tabsAndStorageInfo = <>
    <nav className="wardrobe-tabs" aria-label="Garderobens vyer"><button type="button" className={tab === 'clothes' ? 'active' : ''} aria-pressed={tab === 'clothes'} onClick={() => setTab('clothes')}>Mina kläder</button><button type="button" className={tab === 'outfits' ? 'active' : ''} aria-pressed={tab === 'outfits'} onClick={() => setTab('outfits')}>Outfits</button><button type="button" className={tab === 'categories' ? 'active' : ''} aria-pressed={tab === 'categories'} onClick={() => setTab('categories')}>Kategorier</button></nav>
    <details className="wardrobe-sync-details"><summary>Så sparas dina kläder</summary><p>När du är inloggad synkroniseras garderoben med ditt konto. Dina kläder sparas även lokalt i webbläsaren. Om synkroniseringen misslyckas finns de kvar lokalt.</p></details>
    <hr className="wardrobe-divider" />
  </>

  return (
    <section aria-label="Din garderob" className="digital-wardrobe">
      {SHOW_WARDROBE_HEADER && <header className="wardrobe-app-header"><h3>♧ Min garderob</h3><p>Välj kläder, kombinera och spara outfits</p></header>}
      {/* #227: no header or visible sync text; the sync keeps running and is still announced to screen readers. */}
      <p role="status" className="sr-only">{syncStatus}</p>
      <div className="wardrobe-toolbar">
        <button className="wardrobe-add-toggle" type="button" aria-expanded={adding} onClick={() => { setAdding(!adding); setTab('clothes') }}>{adding ? 'Stäng Lägg till plagg' : '📷 Lägg till plagg'}</button>
        {tab !== 'outfits' && <label className="wardrobe-search"><span className="sr-only">Sök plagg</span><input type="search" placeholder="Sök plagg..." value={query} onChange={(event) => setQuery(event.target.value)} /></label>}
      </div>
      {adding && <div className="wardrobe-add-panel">
        <div className="wardrobe-add-mode" role="group" aria-label="Hur vill du lägga till plagg?">
          <button type="button" aria-pressed={addMode === 'single'} onClick={() => setAddMode('single')}>Ett plagg</button>
          <button type="button" aria-pressed={addMode === 'batch'} onClick={() => setAddMode('batch')}>Flera plagg i följd</button>
        </div>
        {addMode === 'batch'
          ? <WardrobeBatchCapture onAdd={addGarment} onDone={() => setAdding(false)} />
          : <WardrobeGarmentForm onAdd={addGarment} />}
      </div>}
      {tab === 'categories' && <div className="wardrobe-categories"><label>Plaggtyp<select value={category} onChange={(event) => setCategory(event.target.value)}><option>Alla</option>{garmentTypes.map((type) => <option key={type}>{type}</option>)}</select></label></div>}
      {tab !== 'outfits' && <div className="wardrobe-layout"><WardrobeMannequin garments={selected} beforeSelected={tabsAndStorageInfo} afterSelected={selectionActions} /><div className="wardrobe-clothes-column">
      {wardrobe.garments.length ? (
        <fieldset>
          <legend>Välj ett eller flera plagg</legend>
          <ul className="wardrobe-grid">
            {garments.map((garment) => (
              <li key={garment.id}>
                <button
                  type="button"
                  className="wardrobe-garment-select"
                  aria-pressed={wardrobe.selectedGarmentIds.includes(garment.id)}
                  aria-label={`${wardrobe.selectedGarmentIds.includes(garment.id) ? 'Ta av' : 'Välj'} ${garment.name}`}
                  onClick={() => toggleGarment(garment.id)}
                >
                  {isWardrobePhoto(garment.image) ? <img className="wardrobe-thumbnail" src={garment.image} alt="" /> : <span className="wardrobe-placeholder" aria-hidden="true">👕</span>}
                  <span className="wardrobe-garment-name">{garment.name}{typeof garment.type === 'string' && garment.type ? ` · ${garment.type}` : ''}</span>
                  <span className="wardrobe-garment-select-status">{wardrobe.selectedGarmentIds.includes(garment.id) ? 'Vald ✓' : 'Välj plagg'}</span>
                </button>
                <button type="button" className="wardrobe-details-toggle" aria-expanded={activeGarment === garment.id} onClick={() => setActiveGarment(activeGarment === garment.id ? null : garment.id)}><span>{activeGarment === garment.id ? 'Dölj alternativ' : 'Visa alternativ'}</span><ChevronIcon open={activeGarment === garment.id} /></button>
                {(activeGarment === garment.id || editing?.id === garment.id || deleting === garment.id) && <div className="wardrobe-garment-actions">{editing?.id === garment.id ? <form aria-label={`Redigera ${garment.name}`} onSubmit={(event) => {
                  event.preventDefault()
                  if (!editing.name.trim() || !garmentTypes.includes(editing.type) || !/^#[0-9a-f]{6}$/i.test(editing.color)) return
                  if (save((current) => ({ ...current, garments: current.garments.map((item) => item.id === editing.id
                    ? { ...item, name: editing.name.trim().slice(0, 60), type: editing.type, color: editing.color } : item) }))) {
                    setEditing(null); setNotice('Plaggets uppgifter har sparats.')
                  }
                }}>
                  <label>Nytt namn<input required maxLength={60} value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} /></label>
                  <label>Ny plaggtyp<select value={editing.type} onChange={(event) => setEditing({ ...editing, type: event.target.value })}>{garmentTypes.map((type) => <option key={type}>{type}</option>)}</select></label>
                  <label>Ny färg<input type="color" value={editing.color} onChange={(event) => setEditing({ ...editing, color: event.target.value })} /></label>
                  <button type="submit">Spara ändringar</button>
                  <button type="button" onClick={() => setEditing(null)}>Avbryt redigering</button>
                </form> : <button type="button" className="wardrobe-action wardrobe-action-neutral" aria-label={`Redigera ${garment.name}`} onClick={() => setEditing({ id: garment.id, name: garment.name,
                  type: garmentTypes.includes(garment.type) ? garment.type : garmentTypes[0], color: /^#[0-9a-f]{6}$/i.test(garment.color || '') ? garment.color : '#446fa4' })}><PencilIcon />Redigera</button>}
                {wardrobe.selectedGarmentIds.includes(garment.id) && <button type="button" className="wardrobe-action wardrobe-action-neutral" onClick={() => toggleGarment(garment.id)}><MinusCircleIcon />Ta av från outfit</button>}
                {deleting === garment.id ? <div className="wardrobe-delete-confirm">
                  <p>Radera {garment.name}, bilden och dess kopplingar till outfits och historik?</p>
                  <button type="button" className="wardrobe-action wardrobe-action-danger" onClick={() => {
                    try { setWardrobe(removeWardrobeGarment(garment.id)); setDeleting(null); setNotice('Plagget och bilden har raderats.') } catch { setNotice('Kunde inte radera plagget.') }
                  }}>Bekräfta radering</button>
                  <button type="button" className="wardrobe-action wardrobe-action-neutral" onClick={() => setDeleting(null)}>Avbryt</button>
                </div> : <button type="button" className="wardrobe-action wardrobe-action-danger" aria-label={`Radera permanent: ${garment.name}`} onClick={() => setDeleting(garment.id)}><TrashIcon />Radera permanent</button>}</div>}
              </li>
            ))}
          </ul>
        </fieldset>
      ) : (
        <p>Du har inga sparade kläder. Lägg till ett plagg ovan eller i Garderob – klädhjälp.</p>
      )}
      {/* #229: the selection is announced here; the visible Valda plagg sits under the outfit. */}
      <p aria-live="polite" data-testid="wardrobe-selection" className="sr-only">
        <strong>Valda plagg:</strong> {selected.length ? selected.map((garment) => garment.name).join(', ') : 'Inga plagg valda.'}
      </p>
      {SHOW_SELECTION_HINT && <p>Urvalet sparas. Historiken ändras först när du väljer ”Jag har dessa idag”.</p>}
      </div></div>}
      {tab === 'outfits' && <div className="wardrobe-outfits-panel"><h4>Skapa och hantera outfits</h4><WardrobeMannequin garments={selected} beforeSelected={tabsAndStorageInfo} /><form onSubmit={(event) => {
        event.preventDefault()
        if (!outfitName.trim() || !selected.length) return
        if (wardrobe.outfits.length >= 30) { setNotice('Du kan spara högst 30 outfits.'); return }
        if (save((current) => ({ ...current, outfits: [...current.outfits, { id: crypto.randomUUID(), name: outfitName.trim(), garmentIds: selected.map((garment) => garment.id) }] }))) setOutfitName('')
      }}>
        <label>Outfitens namn<input value={outfitName} onChange={(event) => setOutfitName(event.target.value)} maxLength={60} /></label>
        <button disabled={!outfitName.trim() || !selected.length}>Spara outfit</button>
      </form>
      <h4>Sparade outfits</h4>
      {!wardrobe.outfits.length && <p>Inga outfits sparade ännu.</p>}
      <ul className="wardrobe-outfits">{wardrobe.outfits.map((outfit) => <li key={outfit.id}>
        <strong>{outfit.name}</strong><p>{outfit.garmentIds.map((id) => wardrobe.garments.find((garment) => garment.id === id)?.name).filter(Boolean).join(', ') || 'Inga plagg kvar.'}</p>
        <button type="button" onClick={() => save((current) => ({ ...current, selectedGarmentIds: outfit.garmentIds.filter((id) => current.garments.some((garment) => garment.id === id)) }))}>Välj {outfit.name}</button>
        <button type="button" onClick={() => save((current) => ({ ...current, outfits: current.outfits.filter((item) => item.id !== outfit.id) }))}>Radera outfit {outfit.name}</button>
      </li>)}</ul>
      </div>}
      <p role="status">{notice}</p>
    </section>
  )
}
