// Synthetic alpha masks: overlapping, detached and partly transparent (dark) garments.
import { expect as vexpect, it } from 'vitest'
import { isolateMainGarment } from './wardrobeGarmentMask.js'
const W = 400, H = 500
const img = () => ({ width: W, height: H, data: new Uint8ClampedArray(W * H * 4) })
const fill = (im, x0, y0, x1, y1, a = 255) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) im.data[(y * W + x) * 4 + 3] = a }
const alpha = (im, x, y) => im.pixels[(y * W + x) * 4 + 3]
// Hoodie: body, sleeves (dark, partial alpha 60), hood, hem.
const hoodie = (im) => { fill(im, 140, 160, 260, 400); fill(im, 80, 170, 140, 330, 60); fill(im, 260, 170, 320, 330, 60); fill(im, 170, 110, 230, 160); fill(im, 140, 400, 260, 412, 200) }
const expect = (name, cond) => it(name, () => vexpect(cond).toBe(true))

{ const im = img(); hoodie(im); fill(im, 0, 0, 70, 140); fill(im, 340, 420, 400, 500); fill(im, 200, 250, 204, 254); fill(im, 380, 20, 384, 24)
  const r = isolateMainGarment(im)
  expect('separate background garments removed', alpha(r, 10, 10) === 0 && alpha(r, 390, 490) === 0)
  expect('sleeves, hood, hem kept with original alpha', alpha(r, 90, 200) === 60 && alpha(r, 300, 200) === 60 && alpha(r, 200, 120) === 255 && alpha(r, 200, 405) === 200)
  expect('status ok', r.status === 'ok') }
{ const im = img(); hoodie(im); fill(im, 0, 300, 400, 500); fill(im, 0, 0, 90, 500)
  expect('overlapping heap → uncertain', isolateMainGarment(im).status === 'uncertain') }
{ const im = img(); fill(im, 120, 0, 280, 500)
  expect('long dress touching top+bottom → ok', isolateMainGarment(im).status === 'ok') }
{ const im = img(); fill(im, 0, 0, W, H)
  expect('whole frame → uncertain', isolateMainGarment(im).status === 'uncertain') }
{ const im = img(); fill(im, 0, 0, 20, 20)
  expect('nothing central → not-found', isolateMainGarment(im).status === 'not-found') }
{ const im = img(); hoodie(im); fill(im, 0, 0, 200, 60) // garment hanging behind, separated by a gap, nearer the edge
  const r = isolateMainGarment(im); expect('garment behind (detached) removed', alpha(r, 100, 30) === 0 && alpha(r, 200, 200) === 255) }
