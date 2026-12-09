import { expect, test } from '@playwright/test'

// A photo-textured garment cut-out (body + sleeves) as PixLab would return it.
// iPhone Safari cannot encode WebP from canvas and silently returns PNG, so the
// iPhone project also forces that fallback to measure the real iPhone path.
test('saves the garment sharper than before, within the 200 kB storage limit', async ({ page }, info) => {
  const iphone = info.project.name.includes('iphone')
  await page.goto('/body-scan-preview.html')
  const result = await page.evaluate(async ({ iphone }) => {
    if (iphone) {
      const original = HTMLCanvasElement.prototype.toDataURL
      HTMLCanvasElement.prototype.toDataURL = function (type, quality) { return original.call(this, type === 'image/webp' ? 'image/png' : type, quality) }
    }
    const { storablePhoto, rasterPhoto } = await import('/src/services/wardrobePhotoEncoding.js')
    const { isWardrobePhoto } = await import('/src/services/wardrobeStorage.js')
    const photo = new Image()
    photo.src = '/viktkollen-meal-scan-chicken-rice.webp'
    await photo.decode()
    const cutout = document.createElement('canvas')
    cutout.width = 1024; cutout.height = 1024
    const ctx = cutout.getContext('2d')
    ctx.beginPath(); ctx.rect(256, 200, 512, 780); ctx.rect(80, 220, 864, 400); ctx.clip()
    ctx.drawImage(photo, 0, 0, 1024, 1024)
    const edgeOf = async (src) => { const i = new Image(); i.src = src; await i.decode(); return Math.max(i.naturalWidth, i.naturalHeight) }
    // Previous pipeline: PNG at 480, 360, 256, 192, 128 px.
    let before = null
    for (const edge of [480, 360, 256, 192, 128]) {
      const png = await rasterPhoto(cutout, edge, 'image/png')
      if (isWardrobePhoto(png)) { before = { edge: await edgeOf(png), length: png.length }; break }
    }
    const saved = await storablePhoto(cutout)
    // Sleeves must survive encoding: sample alpha inside each sleeve.
    const check = new Image(); check.src = saved; await check.decode()
    const c = document.createElement('canvas'); c.width = check.naturalWidth; c.height = check.naturalHeight
    const cx = c.getContext('2d'); cx.drawImage(check, 0, 0)
    const at = (x, y) => cx.getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data[3]
    return {
      before,
      after: { type: saved.slice(5, saved.indexOf(';')), edge: c.width, length: saved.length, valid: isWardrobePhoto(saved) },
      alpha: { leftSleeve: at(0.1, 0.4), rightSleeve: at(0.9, 0.4), hem: at(0.5, 0.94), outside: at(0.1, 0.9) },
    }
  }, { iphone })
  info.annotations.push({ type: 'result', description: JSON.stringify(result) })
  console.log(info.project.name, JSON.stringify(result))
  expect(result.after.valid).toBe(true)
  expect(result.after.edge).toBeGreaterThan(result.before.edge)
  expect(result.after.edge).toBeGreaterThanOrEqual(360)
  expect(result.alpha.leftSleeve).toBe(255)
  expect(result.alpha.rightSleeve).toBe(255)
  expect(result.alpha.hem).toBe(255)
  expect(result.alpha.outside).toBe(0)
})
