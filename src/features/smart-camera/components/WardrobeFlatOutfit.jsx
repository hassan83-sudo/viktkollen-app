import { garmentSlot, isWardrobePhoto } from '../../../services/wardrobeStorage.js'

const rows = [
  { id: 'upper', label: 'Överdelar', slots: ['top', 'outer'] },
  { id: 'full', label: 'Hela plagg', slots: ['dress'] },
  { id: 'lower', label: 'Underdelar', slots: ['bottom'] },
  { id: 'feet', label: 'Skor', slots: ['shoes'] },
  { id: 'accessories', label: 'Accessoarer', slots: ['accessory'] },
]

// Original photos only: no body warp, recolouring or changes to saved garments.
export default function WardrobeFlatOutfit({ garments }) {
  return <div className="wardrobe-flat-outfit" role="group" aria-label="Vald outfit utan docka">
    {rows.map((row) => {
      const pieces = garments.filter((garment) => row.slots.includes(garmentSlot(garment.type)))
      if (!pieces.length) return null
      return <div key={row.id} className={`wardrobe-flat-row wardrobe-flat-${row.id}`} role="group" aria-label={row.label}>
        {pieces.map((garment) => <figure key={garment.id} className="wardrobe-flat-piece" data-slot={garmentSlot(garment.type)}>
          {isWardrobePhoto(garment.image)
            ? <img src={garment.image} alt={`${garment.name}, ${garment.type}`} decoding="async" />
            : <div className="wardrobe-flat-color" style={{ backgroundColor: /^#[0-9a-f]{6}$/i.test(garment.color || '') ? garment.color : '#446fa4' }} aria-hidden="true" />}
          <figcaption>{garment.name}</figcaption>
        </figure>)}
      </div>
    })}
  </div>
}
