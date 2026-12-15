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
  let generation=0, selected
  function stop() {
    generation++
    reset()
  }
  async function run(source, requested, report) {
    if(cancel) stop()
    const id=++generation
    const auto=requested==='auto'
    const model=auto ? 'bi' : requested
    try {
      const image=await attempt(source,model,auto,report)
      if(id!==generation) throw Error('cancelled')
      selected=model
      return image
    } catch(error) {
      if(id!==generation) throw error
      reset()
      if(auto) report?.('BiRefNet · '+(error.diagnostic || 'Kunde inte starta'))
      throw error
    }
  }
  function reset() {
    worker?.terminate()
    worker = null
    cancel?.()
  }
  async function attempt(source, model, auto, report) {
    if (mode !== model || !worker) {
      reset()
      worker = new Worker('/wardrobe-worker.mjs', { type: 'module' })
      mode = model
    }
    const size = model === "bi" ? 512 : model !== 'detail' ? 320 : 1024
    const tmp = document.createElement('canvas')
    tmp.width = tmp.height = size
    const ctx = tmp.getContext('2d')
    const frame=model==="bi" ? null : studioFrame(source,size)
    const {x,y,w,h,bg}=frame || {x:0,y:0,w:size,h:size}
    ctx.fillStyle = bg ? 'rgb('+bg.join(',')+')' : 'white'
    ctx.fillRect(0,0,size,size)
    ctx.drawImage(source,x,y,w,h)
    const pixels = ctx.getImageData(0,0,size,size)
    const alpha = await new Promise((resolve,reject) => {
      const active=worker
      let stage='start'
      let download, startup, analysisStart
      function timing() {
        const now=performance.now()
        const seconds=ms=>(ms/1000).toFixed(1).replace('.',',')+' s'
        return [
          download!==undefined && 'Hämtning '+seconds((startup??now)-download),
          startup!==undefined && 'Modellstart '+seconds((analysisStart??now)-startup),
          analysisStart!==undefined && 'Analys '+seconds(now-analysisStart)
        ].filter(Boolean).join(' · ')
      }
      const fail=reason=>{
        if(worker!==active || !cancel) return
        clearTimeout(timer)
        cancel=null
        const error=Error('mask unavailable')
        error.diagnostic=[stage,reason,timing()].filter(Boolean).join(' · ')
        reject(error)
      }
      const timeout=auto ? 12000 : 60000
      let timer=setTimeout(()=>fail(model==="bi" ? "Startgräns 12 s" : "Tidsgräns"), model==="fast" ? 30000 : timeout)
      cancel = () => { clearTimeout(timer); cancel = null; reject(Error('mask unavailable')) }
      worker.onerror = ()=>fail('Bearbetningen stoppades av webbläsaren')
      worker.onmessage = ({data}) => {
        if(worker!==active || !cancel) return
        if(data.stage) {
          stage=data.stage
          if(auto && stage==='nedladdning' && download===undefined) {
            download=performance.now()
            clearTimeout(timer)
            timer=setTimeout(()=>fail('Hämtningsgräns 20 s'),20000)
          }
          if(auto && stage==='modellstart' && startup===undefined) {
            startup=performance.now()
            clearTimeout(timer)
            timer=setTimeout(()=>fail('Startgräns 12 s'),12000)
          }
          if(model==='bi' && stage==='bildanalys' && analysisStart===undefined) {
            clearTimeout(timer)
            analysisStart=performance.now()
            timer=setTimeout(()=>fail('Analysgräns 20 s'),20000)
          }
          report?.('BiRefNet · '+stage+'…')
          return
        }
        if (!data.alpha) return fail(data.reason || 'Okänt fel')
        clearTimeout(timer)
        cancel = null
        if(model==='bi') report?.(timing())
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
  return {run,stop,get selected(){return selected}}
}





