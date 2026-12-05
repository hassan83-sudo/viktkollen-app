// An existing alpha mask is authoritative: do not cut white fabric out again.
export function transparentGarmentBounds(data, width, height) {
  let transparent = false
  let minX=width, minY=height, maxX=-1, maxY=-1
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    const alpha=data[(y*width+x)*4+3]
    if (alpha < 255) transparent=true
    if (alpha <= 8) continue
    minX=Math.min(minX,x); minY=Math.min(minY,y); maxX=Math.max(maxX,x); maxY=Math.max(maxY,y)
  }
  return transparent && maxX>=minX ? {minX,minY,maxX,maxY} : null
}
