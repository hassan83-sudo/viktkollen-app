import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { garmentSlot, isWardrobePhoto } from '../../../services/wardrobeStorage.js'
import { flatDisplayKind, prepareFlatPhoto } from './wardrobeFlatPhoto.js'

const rows = [
  { id: 'upper', label: 'Överdelar', slots: ['top', 'outer'] },
  { id: 'full', label: 'Hela plagg', slots: ['dress'] },
  { id: 'lower', label: 'Underdelar', slots: ['bottom'] },
  { id: 'feet', label: 'Skor', slots: ['shoes'] },
  { id: 'accessories', label: 'Accessoarer', slots: ['accessory'] },
]

function FlatPiece({ garment }) {
  const [prepared, setPrepared] = useState(null)
  const kind = flatDisplayKind(garment.type)
  const shoes = kind === 'shoes'
  useEffect(() => {
    let active = true
    if (isWardrobePhoto(garment.image)) prepareFlatPhoto(garment.image, { kind, shoes })
      .then((result) => { if (active) setPrepared(result) }).catch(() => { if (active) setPrepared(null) })
    return () => { active = false }
  }, [garment.image, kind, shoes])
  const current = prepared?.source === garment.image ? prepared : null
  return <figure className="wardrobe-flat-piece" data-kind={kind} data-slot={garmentSlot(garment.type)}>
    {isWardrobePhoto(garment.image)
      ? current?.shoes
        ? <div className="wardrobe-flat-shoe-pair">{current.shoes.map((src, i) => <img key={i} src={src} alt={`${garment.name}, ${i === 0 ? 'vänster' : 'höger'} sko`} />)}</div>
        : <img src={current?.image || garment.image} alt={`${garment.name}, ${garment.type}`} decoding="async" />
      : <div className="wardrobe-flat-color" style={{ backgroundColor: /^#[0-9a-f]{6}$/i.test(garment.color || '') ? garment.color : '#446fa4' }} aria-hidden="true" />}
    <figcaption>{garment.name}</figcaption>
  </figure>
}

// Render-only derivatives; the source photos and saved wardrobe are untouched.
export default function WardrobeFlatOutfit({ garments, backgroundColor }) {
  const layout = useRef(null)
  const [fit, setFit] = useState({ scale: 1, height: undefined })
  useLayoutEffect(() => {
    const measure = () => {
      const height = layout.current?.offsetHeight || 0
      if (!height) return
      const available = Math.min(500, (window.visualViewport?.height || window.innerHeight) * 0.58)
      const scale = Math.min(1, available / height)
      const next = { scale, height: height * scale }
      setFit((old) => Math.abs(old.scale - next.scale) < 0.001 && Math.abs((old.height || 0) - next.height) < 1 ? old : next)
    }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(layout.current)
    layout.current?.addEventListener('load', measure, true)
    window.addEventListener('resize', measure)
    window.visualViewport?.addEventListener('resize', measure)
    measure()
    const node = layout.current
    return () => { observer?.disconnect(); node?.removeEventListener('load', measure, true); window.removeEventListener('resize', measure); window.visualViewport?.removeEventListener('resize', measure) }
  }, [])
  const hasSide = garments.some((g) => garmentSlot(g.type) === 'outer') && garments.some((g) => garmentSlot(g.type) === 'top')
  return <div className="wardrobe-flat-outfit" role="group" aria-label="Vald outfit utan docka" style={backgroundColor ? { background: backgroundColor } : undefined}>
    <div className="wardrobe-flat-frame" style={{ height: fit.height }}>
    <div ref={layout} className={`wardrobe-flat-layout${hasSide ? ' wardrobe-flat-with-outer' : ''}`} style={{ transform: `scale(${fit.scale})` }}>
    {rows.map((row) => {
      const pieces = garments.filter((garment) => row.slots.includes(garmentSlot(garment.type)) && !(hasSide && garmentSlot(garment.type) === 'outer'))
      if (!pieces.length) return null
      return <div key={row.id} className={`wardrobe-flat-row wardrobe-flat-${row.id}`} role="group" aria-label={row.label}>
        {pieces.map((garment) => <FlatPiece key={garment.id} garment={garment} />)}
      </div>
    })}
    {hasSide && <div className="wardrobe-flat-side" role="group" aria-label="Ytterplagg">{garments.filter((g) => garmentSlot(g.type) === 'outer').map((garment) => <FlatPiece key={garment.id} garment={garment} />)}</div>}
    </div></div>
  </div>
}
