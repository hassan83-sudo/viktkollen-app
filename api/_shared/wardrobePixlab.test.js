import { describe, expect, it, vi } from 'vitest'
import { createWardrobePixlabHandler, removePixlabBackground } from './wardrobePixlab.js'
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64')
const image=`data:image/png;base64,${png.toString('base64')}`
const env={VERCEL_ENV:'preview',WARDROBE_PIXLAB_ENABLED:'true',PIXLAB_API_KEY:'test-secret'}
const request=()=>({method:'POST',headers:{'content-type':'application/json'},body:{image,personCheck:'passed'}})
function res(){return {setHeader:vi.fn(),status:vi.fn().mockReturnThis(),json:vi.fn()}}
const authenticate=async()=>({authenticated:true,user:{id:'test-user'}})
describe('wardrobe PixLab integration (mock provider only)',()=>{
  it('sends one multipart request and preserves PNG bytes for JSON and binary replies',async()=>{
    for (const response of [new Response(JSON.stringify({status:200,imgData:png.toString('base64')}),{headers:{'content-type':'application/json'}}),new Response(png,{headers:{'content-type':'image/png'}})]) {
      const fetchImpl=vi.fn().mockResolvedValue(response)
      expect(await removePixlabBackground(png,'image/png',{key:'test-secret',fetchImpl})).toBe(image)
      expect(fetchImpl).toHaveBeenCalledTimes(1)
      const [url,options]=fetchImpl.mock.calls[0]
      expect(url).toBe('https://api.pixlab.io/bgremove')
      expect(options.body.get('key')).toBe('test-secret')
      expect(Buffer.from(await options.body.get('file').arrayBuffer())).toEqual(png)
    }
  })
  it('rejects links, JPEG output and provider errors without retry or leaking secrets',async()=>{
    for(const reply of [{status:200,link:'https://example.com/image'},{status:500,error:'test-secret'},{status:200,imgData:Buffer.from('JPEG').toString('base64')}]){
      const fetchImpl=vi.fn().mockResolvedValue(new Response(JSON.stringify(reply),{headers:{'content-type':'application/json'}}))
      await expect(removePixlabBackground(png,'image/png',{key:'test-secret',fetchImpl})).rejects.toThrow('pixlab_failed')
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    }
  })
  it('blocks disabled environments, missing configuration, unauthenticated and unchecked or malformed photos before the provider',async()=>{
    for(const overrides of [{env:{...env,VERCEL_ENV:'production',WARDROBE_PIXLAB_ENABLED:'false'}},{env:{...env,PIXLAB_API_KEY:''}},{authenticate:async()=>({authenticated:false,status:401})},{body:{image,personCheck:'failed'}},{body:{image:'data:image/png;base64,AAAA',personCheck:'passed'}}]){
      const remove=vi.fn(); const response=res();const req=request()
      if(overrides.body)req.body=overrides.body
      await createWardrobePixlabHandler({env,authenticate,remove,limits:new Map(),...overrides})(req,response)
      expect(remove).not.toHaveBeenCalled()
      expect(response.status.mock.calls[0][0]).toBeGreaterThanOrEqual(400)
    }
  })
  it('returns the result without touching billing and uses an independent burst guard',async()=>{
    const remove=vi.fn().mockResolvedValue(image); const handler=createWardrobePixlabHandler({env,authenticate,remove,limits:new Map()})
    for(let i=0;i<11;i++){const response=res();await handler(request(),response);expect(response.status).toHaveBeenCalledWith(i<10?200:429);if(!i)expect(response.json).toHaveBeenCalledWith({image})}
    expect(remove).toHaveBeenCalledTimes(10)
  })
  it('reports provider failure generically and never returns its message or key',async()=>{
    const response=res();await createWardrobePixlabHandler({env,authenticate,remove:async()=>{throw new Error('test-secret')},limits:new Map()})(request(),response)
    expect(response.status).toHaveBeenCalledWith(502)
    expect(response.json).toHaveBeenCalledWith({error:'BACKGROUND_REMOVAL_FAILED'})
  })
})
