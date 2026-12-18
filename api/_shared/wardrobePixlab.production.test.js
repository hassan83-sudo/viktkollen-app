import { expect, it, vi } from 'vitest'
import { createWardrobePixlabHandler } from './wardrobePixlab.js'

it.each([
  ['production','true','fresh-test-key',200],
  ['production','false','fresh-test-key',503],
  ['production','true','',503],
  ['development','true','fresh-test-key',503],
])('Production release gate: %s flag=%s configured=%s returns %s',async(VERCEL_ENV,WARDROBE_PIXLAB_ENABLED,PIXLAB_API_KEY,status)=>{
  const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
  const remove=vi.fn().mockResolvedValue(image)
  const response={setHeader:vi.fn(),status:vi.fn().mockReturnThis(),json:vi.fn()}
  await createWardrobePixlabHandler({env:{VERCEL_ENV,WARDROBE_PIXLAB_ENABLED,PIXLAB_API_KEY},authenticate:async()=>({authenticated:true,user:{id:'production-release-test'}}),remove,limits:new Map()})(
    {method:'POST',headers:{'content-type':'application/json'},body:{image,personCheck:'passed'}},response,
  )
  expect(response.status).toHaveBeenCalledWith(status)
  expect(remove).toHaveBeenCalledTimes(status===200?1:0)
})
