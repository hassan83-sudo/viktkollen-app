// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import WardrobeFlatOutfit from './WardrobeFlatOutfit.jsx'
import { prepareFlatPhoto } from './wardrobeFlatPhoto.js'
vi.mock('./wardrobeFlatPhoto.js', async (original) => ({ ...await original(), prepareFlatPhoto: vi.fn() }))
afterEach(() => { cleanup(); vi.resetAllMocks() })
const image = 'data:image/png;base64,AAAA'

it('uses cropped derivatives and separate shoes without writing original garments or storage', async () => {
  prepareFlatPhoto.mockImplementation(async (source, options) => ({source, image:'cropped', shoes:options===true||options?.shoes?['left','right']:null}))
  const write = vi.spyOn(Storage.prototype,'setItem')
  const garments = Object.freeze([
    Object.freeze({id:'top',type:'Tröja',name:'Tryckt tröja',image}),
    Object.freeze({id:'shoe',type:'Skor',name:'Skor',image}),
  ])
  const view = render(<WardrobeFlatOutfit garments={garments}/> )
  await waitFor(() => expect(view.getByAltText('Tryckt tröja, Tröja').getAttribute('src')).toBe('cropped'))
  expect(view.getByAltText('Skor, vänster sko').getAttribute('src')).toBe('left')
  expect(view.getByAltText('Skor, höger sko').getAttribute('src')).toBe('right')
  expect(garments[0].image).toBe(image)
  expect(write).not.toHaveBeenCalled()
  write.mockRestore()
})

it('ignores a late cutout after the selected source changes', async () => {
  let resolveFirst
  prepareFlatPhoto.mockImplementationOnce(() => new Promise(resolve => {resolveFirst=resolve}))
    .mockResolvedValueOnce({source:image+'AA', image:'new-cutout'})
  const garment={id:'top',type:'Tröja',name:'Tröja',image}
  const view=render(<WardrobeFlatOutfit garments={[garment]}/> )
  view.rerender(<WardrobeFlatOutfit garments={[{...garment,image:image+'AA'}]}/> )
  await waitFor(()=>expect(view.getByAltText('Tröja, Tröja').getAttribute('src')).toBe('new-cutout'))
  await act(async()=>resolveFirst({source:image,image:'stale-cutout'}))
  expect(view.getByAltText('Tröja, Tröja').getAttribute('src')).toBe('new-cutout')
})
