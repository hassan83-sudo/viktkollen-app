// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
const create=vi.hoisted(()=>vi.fn())
vi.mock('../../../services/wardrobePhoto.js',()=>({createWardrobePhoto:create}))
vi.mock('../../../services/wardrobePixlab.js',()=>({wardrobePixlabEnabled:()=>true}))
import WardrobeGarmentForm from './WardrobeGarmentForm.jsx'
afterEach(()=>{cleanup();vi.resetAllMocks();localStorage.clear()})
const png='data:image/png;base64,AAAA'
it('previews the PNG before explicit save, keeps tips and passes the same transparent image to storage',async()=>{
  create.mockResolvedValue(png)
  const onAdd=vi.fn().mockReturnValue(true)
  const view=render(<WardrobeGarmentForm onAdd={onAdd}/> )
  fireEvent.click(view.getByRole('button',{name:'Tips för bästa bildresultat – Dölj'}))
  expect(view.getByRole('button',{name:'Tips för bästa bildresultat – Visa'}).getAttribute('aria-expanded')).toBe('false')
  fireEvent.change(view.container.querySelector('input[type="file"]'),{target:{files:[new File(['photo'],'shirt.jpg',{type:'image/jpeg'})]}})
  await waitFor(()=>expect(view.getByAltText('Förhandsvisning av nytt plagg').getAttribute('src')).toBe(png))
  expect(onAdd).not.toHaveBeenCalled()
  expect(view.getByRole('status').textContent).toContain('Granska plagget')
  fireEvent.input(view.getByLabelText('Plaggets namn'),{target:{value:'Tröja'}})
  fireEvent.click(view.getByRole('button',{name:'Spara plagg',exact:true}))
  expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({image:png,name:'Tröja'}))
})
it('never offers an old image as the new result when replacement background removal fails',async()=>{
  create.mockResolvedValueOnce(png).mockRejectedValueOnce(Object.assign(new Error('failed'),{code:'background-removal-failed'}))
  const view=render(<WardrobeGarmentForm onAdd={vi.fn()}/> )
  const input=view.container.querySelector('input[type="file"]')
  const choose=()=>fireEvent.change(input,{target:{files:[new File(['photo'],'shirt.jpg',{type:'image/jpeg'})]}})
  choose();await waitFor(()=>expect(view.queryByAltText('Förhandsvisning av nytt plagg')).toBeTruthy())
  choose();await waitFor(()=>expect(view.getByRole('status').textContent).toContain('Bakgrunden kunde inte tas bort'))
  expect(view.queryByAltText('Förhandsvisning av nytt plagg')).toBeNull()
})
