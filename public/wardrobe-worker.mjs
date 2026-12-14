import * as ort from './wardrobe-ai/ort.min.mjs'
ort.env.wasm.numThreads = 1
ort.env.wasm.wasmPaths = new URL('./wardrobe-ai/', self.location.href).href
let session
// Treat confidence as a contour cue rather than fabric opacity. Grow from
// confident pixels into weaker neighbours without crossing the studio backdrop.
function traceFabric(alpha, rgb, size) {
  const n = alpha.length
  const queue = new Uint32Array(n)
  const inside = new Uint8Array(n)
  const corners = [0,size-1,n-size,n-1]
  function difference(p,q) {
    const a=4*p, b=4*q
    return Math.max(Math.abs(rgb[a]-rgb[b]), Math.abs(rgb[a+1]-rgb[b+1]), Math.abs(rgb[a+2]-rgb[b+2]))
  }
  const bg = corners.find(p=>corners.filter(q=>difference(p,q)<=7).length>=3)
  function fabricEdge(p,step,available) {
    for (let d=0;d<Math.min(available,size*0.075);d++,p+=step) {
      if (alpha[p]>32 && difference(p,bg)>=15) return true
    }
    return false
  }
  // Only clear uniform channels open to the bottom border and bounded
  // on both sides by distinct fabric. Leave enclosed white panels alone.
  if (bg!==undefined) {
    const open = new Uint8Array(size).fill(1)
    for (let y=size-1;y>=0;y--) {
      const row=y*size
      let start=-1
      for (let x=0;x<size;x++) {
        const p=row+x
        if (open[x] && difference(p,bg)>5) open[x]=0
        if (open[x]) {
          if (start<0) start=x
          continue
        }
        if (start>=2 && x<size-1 && x-start>=2 && x-start<=size*0.48 &&
          fabricEdge(row+start-1,-1,start) && fabricEdge(p,1,size-x)) {
          alpha.fill(0,row+start,p)
        }
        start=-1
      }
    }
  }
  let end = 0
  for (let p=0;p<n;p++) {
    if (alpha[p]>=156) {
      queue[end++]=p
      inside[p]=1
    }
  }
  function visit(p,from) {
    if (inside[p] || alpha[p]<9) return
    const contrast = bg===undefined ? 0 : difference(p,bg)
    if (alpha[p]<100 && (contrast<8 || (alpha[p]<48 && difference(p,from)>20))) return
    inside[p]=1
    queue[end++]=p
  }
  for (let i=0;i<end;i++) {
    const p=queue[i], x=p%size
    if (x) visit(p-1,p)
    if (x<size-1) visit(p+1,p)
    if (p>=size) visit(p-size,p)
    if (p<n-size) visit(p+size,p)
  }
  // On neutral studio backdrops, a small crop can make the model omit an
  // entire pale sleeve. Recover connected tinted fabric from the source,
  // stopping at neutral shadows, colour edges and transparent pixels.
  if (bg!==undefined && rgb[bg*4]>222 && Math.abs(rgb[bg*4]-rgb[bg*4+2])<=3) {
    const tint = rgb[bg*4]-rgb[bg*4+2]
    let warm=0, cool=0
    for (let i=0;i<end;i++) {
      const j=queue[i]*4
      if (rgb[j+1]<190) continue
      const delta=rgb[j]-rgb[j+2]-tint
      if (delta>=6) warm++
      if (delta<=-6) cool++
    }
    const sign=warm>cool ? 1 : -1
    if (end>n*0.04 && Math.max(warm,cool)>end*0.32) {
      const initial=end
      const maxExtra=Math.min(n*0.16,initial*0.45)
      const reach=(p,from)=>{
        if (inside[p]) return
        const j=p*4
        if (rgb[j+3]<245 || rgb[j+1]<205 || (rgb[j]-rgb[j+2]-tint)*sign<5 ||
          difference(p,from)>18 || difference(p,bg)<8) return
        inside[p]=1
        queue[end++]=p
      }
      for (let i=0;i<end && end-initial<=maxExtra;i++) {
        const p=queue[i], x=p%size
        if (x) reach(p-1,p)
        if (x<size-1) reach(p+1,p)
        if (p>=size) reach(p-size,p)
        if (p<n-size) reach(p+size,p)
      }
      if (end-initial>maxExtra) {
        while (end>initial) inside[queue[--end]]=0
      } else {
        // A shaded fold can be darker than the surrounding pale fabric.
        // Bridge only narrow runs bounded by cloth on both sides, with
        // continuous fabric tint throughout. Never bridge neutral gaps.
        for (let row=0;row<n;row+=size) {
          let start=row
          for (let p=row;p<row+size;p++) {
            if (!inside[p]) continue
            if (start>row && p>start && p-start<=size*0.105) {
              let q=start
              for (;q<p;q++) {
                const j=q*4
                if (rgb[j+3]<245 || (rgb[j]-rgb[j+2]-tint)*sign<9 ||
                  rgb[j+1]<130 || difference(q,q-1)>32) break
              }
              if (q===p && difference(p,p-1)<=32) {
                for (q=start;q<p;q++) {
                  inside[q]=1
                  queue[end++]=q
                }
              }
            }
            start=p+1
          }
        }
      }
    }
  }
  // Soften only a one-pixel contour. Disconnected details and genuine
  // openings retain the original mask. Source alpha is applied by the canvas.
  for (let i=0;i<end;i++) {
    const p=queue[i], x=p%size
    const neighbours=(x ? inside[p-1] : 1)+(x<size-1 ? inside[p+1] : 1)+
      (p>=size ? inside[p-size] : 1)+(p<n-size ? inside[p+size] : 1)
    alpha[p]=neighbours===4 ? 255 : Math.max(alpha[p],neighbours*61)
  }
}
// A flat studio background can include a thin horizontal UI line below
// the hem. Require a separate garment edge above it and neutral space
// on both sides of the line. Retain the original mask on both sleeves.
function clearBelowHem(alpha, pixels, size) {
  const step = Math.max(2,Math.round(size*0.009))
  const red = p => pixels[4*p]
  const blue = p => pixels[4*p+2]
  const neutral = p => red(p)>=190 && Math.abs(blue(p)-red(p))<=6 &&
    Math.abs(pixels[4*p+1]-red(p))<=6
  const side = Math.floor(size*0.035)
  for (let y=size-2*step-1;y>size*0.58;y--) {
    const row=y*size
    let x=side
    while (x<size-side) {
      const first=x
      while (x<size-side && red(row+x)<174 && neutral(row+x-step*size) &&
        neutral(row+x+step*size)) x++
      const last=x++
      if (last-first<size*0.19 || first<size*0.1 || last>size*0.9 ||
        first>size*0.48 || last<size*0.52 || !neutral(row+first-step) || !neutral(row+last+step)) continue
      // Locate a sustained change from shaded background to fabric.
      const edges=[]
      for (let col=first;col<last;col++) {
        let r=y+step*2
        for (;r>y+step && (neutral(r*size+col) || !alpha[r*size+col]);r--) {}
        if (r>y+step) continue
        for (r=y-step;r>y-size*0.16 && neutral(r*size+col);r--) {
          const p=r*size+col
          if (blue(p-step*size)-red(p-step*size)>=7 &&
              blue(p-step*size)-blue(p)>10 && alpha[p-step*size]>120) {
            while (r>y-size*0.16 && neutral((r-1)*size+col)) r--
            edges.push(r)
            break
          }
        }
      }
      if (edges.length<(last-first)*0.65) continue
      edges.sort((a,b)=>a-b)
      const hem=edges[Math.floor(edges.length/2)]
      if (edges.filter(r=>Math.abs(r-hem)<=step).length<edges.length*0.8) continue
      let left=first,right=last
      while (left>first-side && neutral(row+left-1)) left--
      while (right<last+side && neutral(row+right)) right++
      if (alpha[row+left-1]<100 || alpha[row+right]<100) continue
      for (let r=hem;r<size;r++) {
        const offset=r*size
        let l=first,h=last
        while (l>left && neutral(offset+l-1)) l--
        while (h<right && neutral(offset+h)) h++
        for (let col=l;col<h;col++) {
          const p=offset+col
          if (neutral(p) || (Math.abs(r-y)<=step && col>=first && col<last)) alpha[p]=0
        }
      }
      return
    }
  }
}
// Treat only mixed neighbourhoods as uncertain. Read from an immutable mask
// so a decision cannot propagate down a strap or across an opening.
function refineEdges(alpha, pixels, size) {
  const mask = alpha.slice()
  const offsets = [-1,1,-size,size,-size-1,-size+1,size-1,size+1]
  for (let y=1;y<size-1;y++) {
    for (let x=1;x<size-1;x++) {
      const i=y*size+x
      const value=mask[i]
      const background=value<128
      let opposite=0
      for (let k=0;k<4;k++) {
        if ((mask[i+offsets[k]]<128)!==background) opposite++
      }
      const uncertain=value>15 && value<240
      if (opposite<3 && (!uncertain || !opposite)) continue
      let close=0, distinct=0, fg=0, bg=0, fgDist=0, bgDist=0
      for (let k=0;k<8;k++) {
        const j=i+offsets[k]
        const d=Math.max(Math.abs(pixels[i*4]-pixels[j*4]),
          Math.abs(pixels[i*4+1]-pixels[j*4+1]),Math.abs(pixels[i*4+2]-pixels[j*4+2]))
        if (mask[j]>=240) { fg++; fgDist+=d }
        else if (mask[j]<=15) { bg++; bgDist+=d }
        else continue
        if ((mask[j]<128)!==background && d<=5) close++
        if ((mask[j]<128)===background && d>=9) distinct++
      }
      if (opposite>=3 && close>=5 && distinct>=2) {
        alpha[i]=background ? 255 : 0
      } else if (uncertain && fg>=2 && bg>=2) {
        // Adjust soft pixels only with distinct foreground/background evidence.
        // Leave ambiguous near-white edges and fine threads alone.
        const f=fgDist/fg, b=bgDist/bg
        if (Math.abs(f-b)<12 || Math.min(f,b)>6) continue
        if (f<b && fg>=3) alpha[i]=value+(255-value)*0.55
        if (b<f && bg>=3 && opposite>=2) alpha[i]=value*0.45
      }
    }
  }
}
// Repair only small enclosed mask defects. The original image is still
// composited with destination-in, so this never paints over source details.
function restoreFabricPinholes(alpha, pixels, size) {
  const maxArea = Math.ceil(alpha.length * 0.00055)
  const span = Math.ceil(size * 0.035)
  const seen = new Uint8Array(alpha.length)
  const queue = new Uint32Array(alpha.length)
  const offsets = [-size-1,-size,-size+1,-1,1,size-1,size,size+1]
  for (let start=0;start<alpha.length;start++) {
    if (alpha[start]>=250 || seen[start]) continue
    let count=1, eligible=true, deepest=255
    let left=size, right=0, top=size, bottom=0
    let samples=0, matches=0
    seen[start]=1
    queue[0]=start
    for (let k=0;k<count;k++) {
      const p=queue[k], x=p%size, y=(p-x)/size
      const border=!x || !y || x===size-1 || y===size-1
      if (border || count>maxArea || pixels[4*p+3]<245) eligible=false
      if (eligible) {
        left=Math.min(left,x); right=Math.max(right,x)
        top=Math.min(top,y); bottom=Math.max(bottom,y)
        deepest=Math.min(deepest,alpha[p])
        if (right-left>=span || bottom-top>=span) eligible=false
      }
      // Eight-connected paths, including diagonal slits, stay open.
      for (let j=0;j<8;j++) {
        const q=p+offsets[j]
        if (border && (q<0 || q>=alpha.length || Math.abs(q%size-x)>1)) continue
        if (alpha[q]<250) {
          if (!seen[q]) { seen[q]=1; queue[count++]=q }
        } else if (eligible) {
          samples++
          if (Math.max(Math.abs(pixels[p*4]-pixels[q*4]),
            Math.abs(pixels[p*4+1]-pixels[q*4+1]),
            Math.abs(pixels[p*4+2]-pixels[q*4+2]))<=12) matches++
        }
      }
    }
    if (eligible && deepest<128 && samples && matches>=samples*0.85) {
      for (let k=0;k<count;k++) alpha[queue[k]]=255
    }
  }
}
async function predict(model, pixels, gpu, bg) {
  const size = model !== 'detail' ? 320 : 1024
  const n = size * size
  const input = new Float32Array(3 * n)
  for (let c = 0; c < 3; c++) {
    const center = model !== 'detail' ? [0.485,0.456,0.406][c] : 0.5
    const scale = model !== 'detail' ? [0.229,0.224,0.225][c] : 1
    // Stretch contrast for inference only. Preserve original RGB for refinement.
    for (let i = 0; i < n; i++) {
      const v=pixels[4*i+c]
      const adjusted=bg ? Math.max(0,Math.min(255,bg[c]+(v-bg[c])*1.8)) : v
      input[c*n+i] = (adjusted/255-center)/scale
    }
  }
  if (!session) {
    const url = new URL('./wardrobe-ai/'+model+'.onnx', self.location.href)
    const response = await fetch(url, {cache:'force-cache'})
    if (!response.ok) throw Error('model')
    session = await ort.InferenceSession.create(await response.arrayBuffer(), {
      executionProviders: gpu ? ['webgpu','wasm'] : ['wasm']
    })
  }
  const tensor = new ort.Tensor('float32', input, [1,3,size,size])
  const result = await session.run({[session.inputNames[0]]:tensor}, [session.outputNames[0]])
  const output = result[session.outputNames[0]]
  const values = output.data
  let low = Infinity, high = -Infinity
  for (const v of values) { low = Math.min(low,v); high = Math.max(high,v) }
  const alpha = new Uint8ClampedArray(n)
  if (values.length !== n || !(high-low > 0.01)) throw Error('mask')
  for (let i = 0; i < n; i++) alpha[i] = 255*((values[i]-low)/(high-low)-0.055)/0.89
  traceFabric(alpha,pixels,size)
  clearBelowHem(alpha,pixels,size)
  refineEdges(alpha,pixels,size)
  restoreFabricPinholes(alpha,pixels,size)
  output.dispose()
  tensor.dispose()
  self.postMessage({alpha}, [alpha.buffer])
}
let gpu = Boolean(self.navigator.gpu)
self.onmessage = async ({data}) => {
  try {
    await predict(data.model,data.pixels,gpu,data.bg)
  } catch {
    if (gpu) {
      gpu = false
      try {
        await session?.release()
        session = null
        await predict(data.model,data.pixels,false)
        return
      } catch { /* offer manual editing */ }
    }
    self.postMessage({error:true})
  }
}


