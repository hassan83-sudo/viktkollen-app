import { getCurrentAiAuthorization, hasSameAiAuthUser } from './ai/aiAuthTransport.js'
import { isolateMainGarment } from './wardrobeGarmentMask.js'
import { rasterCanvas, rasterPhoto, storablePhoto } from './wardrobePhotoEncoding.js'

export const wardrobePixlabEnabled = () => import.meta.env.VITE_WARDROBE_PIXLAB_ENABLED === 'true'
const fail = (code) => Object.assign(new Error(code), { code })

async function loadPhoto(src) {
  const image = new Image()
  await new Promise((resolve,reject) => {image.onload=resolve;image.onerror=reject;image.src=src})
  return image
}

// PixLab cuts out every foreground object. Keep only the garment in the middle
// of the photo; no extra API call is made.
function keepMainGarment(output, onWarning) {
  const { canvas, ctx }=rasterCanvas(output,1024)
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height)
  const result=isolateMainGarment(pixels)
  if (result.status==='not-found') throw fail('garment-not-isolated')
  pixels.data.set(result.pixels)
  ctx.putImageData(pixels,0,0)
  if (result.status==='uncertain') onWarning?.('garment-uncertain')
  return canvas
}

// Called only after the local people check. Canvas strips metadata before upload.
export async function removeWardrobeBackground(file, { fetchImpl = fetch, onWarning } = {}) {
  const auth=await getCurrentAiAuthorization()
  if (!auth.ok) throw fail('wardrobe-login-required')
  const url=URL.createObjectURL(file)
  let image
  try { image=await rasterPhoto(await loadPhoto(url),1024,'image/png') }
  finally { URL.revokeObjectURL(url) }
  if (image.length > 2800000) throw fail('background-image-too-large')
  let response
  try {
    response=await fetchImpl('/api/wardrobe-background',{
      method:'POST',headers:{'Content-Type':'application/json',Authorization:auth.authorizationHeader},
      body:JSON.stringify({image,personCheck:'passed'}),signal:AbortSignal.timeout(35000),
    })
  } catch { throw fail('background-removal-failed') }
  if (!(await hasSameAiAuthUser(auth.userScope))) throw fail('wardrobe-login-required')
  if (!response.ok) throw fail('background-removal-failed')
  const payload=await response.json()
  if (typeof payload.image !== 'string' || !payload.image.startsWith('data:image/png;base64,') || payload.image.length > 12000000) throw fail('background-removal-failed')
  const output=await loadPhoto(payload.image)
  // Fit the existing local storage limit without flattening alpha to JPEG.
  return storablePhoto(keepMainGarment(output,onWarning))
}
