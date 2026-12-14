import { rasterCanvas } from './wardrobePhotoEncoding.js'

export function wardrobeEngine() {
  let worker, mode, cancel
  function stop() {
    worker?.terminate()
    worker = null
    cancel?.()
  }
  async function run(source, model) {
    if (mode !== model || !worker) {
      stop()
      worker = new Worker('/wardrobe-worker.mjs', { type: 'module' })
      mode = model
    }
    const size = model !== 'detail' ? 320 : 1024
    const tmp = document.createElement('canvas')
    tmp.width = tmp.height = size
    const ctx = tmp.getContext('2d')
    ctx.fillStyle = 'white'
    ctx.fillRect(0,0,size,size)
    ctx.drawImage(source,0,0,size,size)
    const pixels = ctx.getImageData(0,0,size,size)
    const alpha = await new Promise((resolve,reject) => {
      const timer = setTimeout(stop, model === 'fast' ? 30000 : 60000)
      cancel = () => { clearTimeout(timer); cancel = null; reject(Error('mask unavailable')) }
      worker.onerror = stop
      worker.onmessage = ({data}) => {
        if (!data.alpha) return stop()
        clearTimeout(timer)
        cancel = null
        resolve(data.alpha)
      }
      worker.postMessage({model,pixels:pixels.data},[pixels.data.buffer])
    })
    const mask = ctx.createImageData(size,size)
    for (let i=0;i<alpha.length;i++) mask.data[i*4+3]=alpha[i]
    ctx.putImageData(mask,0,0)
    const out = rasterCanvas(source,1024)
    out.ctx.globalCompositeOperation = 'destination-in'
    out.ctx.drawImage(tmp,0,0,source.width,source.height)
    out.ctx.globalCompositeOperation = 'source-over'
    return out.canvas
  }
  return {run,stop}
}
