import { expect, it } from 'vitest'
import { transparentGarmentBounds } from './wardrobeTransparency.js'
import { prepareFlatPixels } from './wardrobeFlatPhoto.js'
it('honours a provider alpha mask and retains white fabric and print byte-for-byte',()=>{
  const data=new Uint8ClampedArray(16*16*4)
  for(let y=4;y<12;y++)for(let x=5;x<11;x++)data.set([255,255,255,255],(y*16+x)*4)
  data.set([80,12,120,128],(8*16+8)*4)
  expect(transparentGarmentBounds(data,16,16)).toEqual({minX:5,minY:4,maxX:10,maxY:11})
  expect(prepareFlatPixels(data,16,16).data).toEqual(data)
  expect(prepareFlatPixels(data,16,16).reliable).toBe(true)
})
