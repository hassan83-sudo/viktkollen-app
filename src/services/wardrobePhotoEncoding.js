import { isWardrobePhoto } from './wardrobeStorage.js'

const fail = (code) => Object.assign(new Error(code), { code })

export function rasterCanvas(image, maxEdge) {
  const w=image.naturalWidth||image.width, h=image.naturalHeight||image.height
  const scale=Math.min(1,maxEdge/Math.max(w,h))
  const canvas=document.createElement('canvas')
  canvas.width=Math.max(1,Math.round(w*scale)); canvas.height=Math.max(1,Math.round(h*scale))
  const ctx=canvas.getContext('2d')
  if (!ctx) throw fail('background-removal-failed')
  ctx.drawImage(image,0,0,canvas.width,canvas.height)
  return { canvas, ctx }
}

export async function rasterPhoto(image, maxEdge, type) {
  return rasterCanvas(image,maxEdge).canvas.toDataURL(type,0.9)
}

// 5-bit colour channels compress far better as PNG (iPhone Safari cannot
// encode WebP) while alpha, and with it every contour, stays untouched.
function posterizedPng(image, maxEdge) {
  const { canvas, ctx }=rasterCanvas(image,maxEdge)
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height)
  for (let i=0;i<pixels.data.length;i+=4) { pixels.data[i]&=0xf8; pixels.data[i+1]&=0xf8; pixels.data[i+2]&=0xf8 }
  ctx.putImageData(pixels,0,0)
  return canvas.toDataURL('image/png')
}

// Largest version that fits the existing 200 kB per-garment storage limit.
// WebP keeps transparency at a fraction of PNG's size where it can be encoded.
export async function storablePhoto(source) {
  for (const edge of [640,480]) {
    const webp=await rasterPhoto(source,edge,'image/webp')
    if (webp.startsWith('data:image/webp;') && isWardrobePhoto(webp)) return webp
  }
  const png=await rasterPhoto(source,480,'image/png')
  if (isWardrobePhoto(png)) return png
  for (const edge of [480,400,360]) {
    const small=posterizedPng(source,edge)
    if (isWardrobePhoto(small)) return small
  }
  for (const edge of [256,192,128]) {
    const fallback=await rasterPhoto(source,edge,'image/png')
    if (isWardrobePhoto(fallback)) return fallback
  }
  throw fail('background-image-too-large')
}
