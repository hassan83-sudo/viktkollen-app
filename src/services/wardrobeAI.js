import { rasterCanvas } from './wardrobePhotoEncoding.js'

// Estimate the object bounds before inference. Only reframe pale objects
// on a consistent light studio background. Never crop the source canvas.
function studioFrame(source,size) {
  const {canvas,ctx}=rasterCanvas(source,256)
  const {width:w,height:h}=canvas
  if (Math.min(w,h)<32) return null
  const data=ctx.getImageData(0,0,w,h).data
  const border=[]
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    if(x && y && x<w-1 && y<h-1) continue
    const i=4*(y*w+x)
    if(data[i+3]<250) return null
    border.push(i)
  }
  const bg=[0,1,2].map(c=>border.map(i=>data[i+c]).sort((a,b)=>a-b)[border.length>>1])
  if(Math.min(...bg)<218 || Math.max(...bg)-Math.min(...bg)>12) return null
  function delta(i) {
    return Math.max(Math.abs(data[i]-bg[0]),Math.abs(data[i+1]-bg[1]),Math.abs(data[i+2]-bg[2]))
  }
  if(border.filter(i=>delta(i)<=6).length<border.length*0.82) return null
  const rows=new Uint16Array(h),cols=new Uint16Array(w)
  let count=0,dark=0
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    const i=4*(y*w+x)
    if(data[i+3]<250) return null
    const d=delta(i)
    if(d<9) continue
    rows[y]++; cols[x]++; count++
    if(d>80) dark++
  }
  if(count<w*h*0.06 || dark>count*0.14) return null
  const active=n=>n>=3
  const l=cols.findIndex(active),t=rows.findIndex(active)
  const r=w-cols.reverse().findIndex(active),b=h-rows.reverse().findIndex(active)
  if(l<0 || t<0 || r-l<w*0.12 || b-t<h*0.12) return null
  const sx=source.width/w,sy=source.height/h
  const scale=size*0.84/Math.max((r-l)*sx,(b-t)*sy)
  const x=(size-(l+r)*sx*scale)/2,y=(size-(t+b)*sy*scale)/2
  return {x,y,w:source.width*scale,h:source.height*scale,bg}
}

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
    const frame=studioFrame(source,size)
    const {x,y,w,h,bg}=frame || {x:0,y:0,w:size,h:size}
    ctx.fillStyle = bg ? 'rgb('+bg.join(',')+')' : 'white'
    ctx.fillRect(0,0,size,size)
    ctx.drawImage(source,x,y,w,h)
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
      worker.postMessage({model,bg,pixels:pixels.data},[pixels.data.buffer])
    })
    const mask = ctx.createImageData(size,size)
    for (let i=0;i<alpha.length;i++) mask.data[i*4+3]=alpha[i]
    ctx.putImageData(mask,0,0)
    const out = rasterCanvas(source,1024)
    out.ctx.globalCompositeOperation = 'destination-in'
    out.ctx.drawImage(tmp,x,y,w,h,0,0,out.canvas.width,out.canvas.height)
    out.ctx.globalCompositeOperation = 'source-over'
    return out.canvas
  }
  return {run,stop}
}

