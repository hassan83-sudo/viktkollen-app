import { rasterCanvas } from './wardrobePhotoEncoding.js'

// Estimate the object bounds before inference. Only reframe pale objects
// on a consistent light studio background. Never crop the source canvas.
function studioFrame(source,size,fast) {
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
  // Locate pale garments before resampling so added margins don't shift the sampling grid.
  if(fast && Math.min(...bg)>=235 && Math.max(source.width,source.height)<=1024) {
    const {ctx:full}=rasterCanvas(source,1024)
    const W=source.width,H=source.height
    const raw=full.getImageData(0,0,W,H).data
    const xs=new Uint16Array(W),ys=new Uint16Array(H)
    let visible=0,pale=0
    for(let j=0;j<H;j++)for(let i=0;i<W;i++){
      const p=4*(j*W+i),red=raw[p],green=raw[p+1],blue=raw[p+2]
      if(raw[p+3]<250)return null
      if(Math.max(Math.abs(red-bg[0]),Math.abs(green-bg[1]),Math.abs(blue-bg[2]))<14)continue
      visible++
      const min=Math.min(red,green,blue)
      if(min>=195 && Math.max(red,green,blue)-min<=24)pale++
      xs[i]++;ys[j]++
    }
    if(visible && pale>visible*.8) {
      const enough=v=>v>=5
      const left=xs.findIndex(enough),top=ys.findIndex(enough)
      const right=W-xs.reverse().findIndex(enough),bottom=H-ys.reverse().findIndex(enough)
      if(left>=0 && top>=0 && right-left>W*.12 && bottom-top>H*.12) {
        const k=size*.84/Math.max(right-left,bottom-top)
        return {bounds:{left,top,right,bottom},x:(size-(left+right)*k)/2,y:(size-(top+bottom)*k)/2,w:W*k,h:H*k,bg}
      }
    }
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
    const frame=model==="bi" ? null : studioFrame(source,size,model==="fast")
    const {x,y,w,h,bg}=frame || {x:0,y:0,w:size,h:size}
    ctx.fillStyle = bg ? 'rgb('+bg.join(',')+')' : 'white'
    ctx.fillRect(0,0,size,size)
    if(frame?.bounds) {
      // Fixed integer padding keeps canvas resampling independent of the source margins.
      const {left,top,right,bottom}=frame.bounds
      const tile=document.createElement('canvas')
      tile.width=right-left+16
      tile.height=bottom-top+16
      const local=tile.getContext('2d')
      local.fillStyle=ctx.fillStyle
      local.fillRect(0,0,tile.width,tile.height)
      local.drawImage(source,left,top,right-left,bottom-top,8,8,right-left,bottom-top)
      const k=w/source.width
      ctx.drawImage(tile,(size-tile.width*k)/2,(size-tile.height*k)/2,tile.width*k,tile.height*k)
    } else ctx.drawImage(source,x,y,w,h)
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
    if(model==='fast') trimPaleShadow(out.ctx,rasterCanvas(source,1024).ctx)
    return out.canvas
  }
  return {run,stop,get selected(){return selected}}
}

// Look for a continuous transition from pale fabric to neutral shadow.
// Read the unmasked source at export resolution. Only trim exterior pixels.
function trimPaleShadow(ctx,source) {
  const {width:w,height:h}=ctx.canvas
  if(Math.min(w,h)<160)return
  const raw=source.getImageData(0,0,w,h).data
  const g=p=>raw[p*4+1]
  const tint=p=>Math.max(Math.abs(raw[p*4]-g(p)),Math.abs(raw[p*4+2]-g(p)))
  for(const p of [0,w-1,w*h-w,w*h-1]) if(g(p)<235||tint(p)>5)return
  const image=ctx.getImageData(0,0,w,h),a=image.data
  let pale=0,total=0
  for(let p=0;p<w*h;p+=7) if(a[p*4+3]>180) {
    total++
    if(g(p)>197 && tint(p)<=24)pale++
  }
  if(total<w*h/140 || pale<total*.91)return
  const d=Math.max(2,Math.round(h/160)),edges=new Int32Array(w)
  for(let x=0;x<w;x++){
    let y=h-1
    while(y>0 && a[(y*w+x)*4+3]<100)y--
    const bottom=y
    for(;y>Math.max(3*d,bottom-h*.09);y--){
      const p=y*w+x
      if(g(p)<175 || tint(p)>3 || a[p*4+3]<75) break
      if(y+d>=h || tint(p+d*w)>2 || tint(p-d*w)<4 || tint(p-2*d*w)<4)continue
      if(g(p+d*w)<g(p)-2 || g(p+d*w)<210)continue
      if(Math.abs(g(p-d*w)-g(p+d*w))<4 && tint(p-d*w)<6)continue
      edges[x]=y
      break
    }
  }
  let changed=0
  const radius=d*4
  for(let x=radius;x<w-radius;x++){
    const near=[]
    for(let i=x-radius;i<=x+radius;i++)if(edges[i])near.push(edges[i])
    if(near.length<radius)continue
    near.sort((a,b)=>a-b)
    const median=near[near.length>>1]
    const band=near.filter(y=>Math.abs(y-median)<=d)
    if(band.length<radius)continue
    const edge=band.reduce((sum,y)=>sum+y,0)/band.length+1.5
    const first=Math.floor(edge)-1
    if(first>=h || a[(first*w+x)*4+3]<100)continue
    let end=first
    while(end<h && a[(end*w+x)*4+3])end++
    if(end-first>h*.09)continue
    let safe=true
    for(let y=first;y<end;y++) {
      const p=y*w+x
      if(tint(p)>4 || g(p)<180)safe=false
    }
    if(!safe)continue
    for(let y=first;y<end;y++){
      const index=(y*w+x)*4+3
      const previous=a[index]
      a[index]=Math.round(a[index]*Math.max(0,Math.min(1,(edge-y+0.35)/1.7)))
      changed+=(previous-a[index])/255
    }
  }
  if(changed>w*h*.0015)ctx.putImageData(image,0,0)
}

