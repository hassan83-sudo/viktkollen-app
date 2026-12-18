import { OUTFIT_BACKGROUND_PRESETS, DEFAULT_OUTFIT_BACKGROUND, presetForOutfitBackground } from '../../../services/wardrobeOutfitBackground.js'

export default function WardrobeOutfitBackgroundPalette({ value, onChange }) {
  const current = (value || DEFAULT_OUTFIT_BACKGROUND).toLowerCase()
  const preset = presetForOutfitBackground(current)

  return (
    <details className="wardrobe-bg-palette" open>
      <summary>
        <span className="wardrobe-bg-summary-swatch" style={{ backgroundColor: current }} aria-hidden="true" />
        Bakgrundsfärg
      </summary>
      <div className="wardrobe-bg-swatches" role="group" aria-label="Bakgrundsfärg bakom outfiten">
        {OUTFIT_BACKGROUND_PRESETS.map((color) => {
          const selected = color.hex.toLowerCase() === current
          return (
            <button
              key={color.id}
              type="button"
              className="wardrobe-bg-swatch"
              style={{ backgroundColor: color.hex }}
              aria-label={color.name}
              aria-pressed={selected}
              title={color.name}
              onClick={() => onChange(color.hex)}
            />
          )
        })}
      </div>
      <label className="wardrobe-bg-custom">
        <span>+ Valfri färg</span>
        <input
          type="color"
          value={current}
          aria-label="Valfri bakgrundsfärg"
          onChange={(event) => onChange(event.target.value)}
        />
        {!preset && <span className="wardrobe-bg-custom-current" aria-hidden="true" style={{ backgroundColor: current }} />}
      </label>
    </details>
  )
}
