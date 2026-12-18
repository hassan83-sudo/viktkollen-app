import { afterEach, expect, it, vi } from 'vitest'
const mocks=vi.hoisted(()=>({guard:vi.fn(),remove:vi.fn(),local:vi.fn()}))
vi.mock('./imageSafety/localPersonDetection.js',()=>({assertNoPersonInImage:mocks.guard}))
vi.mock('./wardrobePixlab.js',()=>({wardrobePixlabEnabled:()=>true,removeWardrobeBackground:mocks.remove}))
vi.mock('./profilePhotoStorage.js',()=>({createProfilePhotoFromFile:mocks.local}))
import { createWardrobePhoto } from './wardrobePhoto.js'
afterEach(()=>vi.resetAllMocks())
it('sends only an approved image to the removal pipeline and returns its PNG unchanged',async()=>{
  const file=new File(['photo'],'shirt.jpg',{type:'image/jpeg'})
  mocks.guard.mockResolvedValue();mocks.remove.mockResolvedValue('data:image/png;base64,AAAA')
  expect(await createWardrobePhoto(file)).toBe('data:image/png;base64,AAAA')
  expect(mocks.guard.mock.invocationCallOrder[0]).toBeLessThan(mocks.remove.mock.invocationCallOrder[0])
  expect(mocks.remove).toHaveBeenCalledWith(file,{onWarning:undefined})
  expect(mocks.local).not.toHaveBeenCalled()
})
it.each(['person-detected','check-unavailable'])('makes no upload when local people check fails: %s',async(code)=>{
  mocks.guard.mockRejectedValue(Object.assign(new Error(code),{code}))
  await expect(createWardrobePhoto(new File(['photo'],'shirt.png',{type:'image/png'}))).rejects.toMatchObject({code})
  expect(mocks.remove).not.toHaveBeenCalled()
})
