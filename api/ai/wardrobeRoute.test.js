import { expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
const route=vi.hoisted(()=>vi.fn())
vi.mock('../_shared/wardrobePixlab.js',()=>({createWardrobePixlabHandler:()=>route}))
import handler from './index.js'
it('dispatches only the wardrobe route before any legacy AI or billing action',async()=>{
  const request={query:{__vk_route:'wardrobe-background'},method:'POST'}
  const response={}
  route.mockResolvedValue('wardrobe-result')
  expect(await handler(request,response)).toBe('wardrobe-result')
  expect(route).toHaveBeenCalledWith(request,response)
  const config=JSON.parse(readFileSync(new URL('../../vercel.json',import.meta.url)))
  expect(config.rewrites.find(r=>r.source==='/api/wardrobe-background').destination).toBe('/api/ai?__vk_route=wardrobe-background')
})
