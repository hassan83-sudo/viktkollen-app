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
// Look for a common fabric edge above a smooth shadow that fades into
// the studio backdrop. Measure the colour relative to that backdrop.
function clearStudioShadow(alpha, pixels, size) {
  const corners=[0,size-1,size*size-size,size*size-1]
  const bg=[0,1,2].map(c=>corners.map(p=>pixels[p*4+c]).sort((a,b)=>a-b)[1])
  if (Math.min(...bg)<218 || Math.max(...bg)-Math.min(...bg)>12) return
  const shade=p=>bg[1]-pixels[4*p+1]
  function tint(p) {
    const g=shade(p)
    return Math.max(Math.abs(bg[0]-pixels[4*p]-g),Math.abs(bg[2]-pixels[4*p+2]-g))
  }
  const neutral=p=>tint(p)<=6 && shade(p)>=-7 && shade(p)<=57
  const step=Math.max(2,Math.round(size*0.009))
  const edges=new Int32Array(size)
  const votes=new Uint16Array(size)
  const floor=Math.floor(size*0.45)
  for (let x=0;x<size;x++) {
    for (let y=floor;y<size-step*3;y++) {
      const p=y*size+x
      if (!neutral(p) || shade(p)<10 || tint(p-size)<=6 || tint(p-step*size)<=6 || alpha[p-step*size]<180) continue
      let r=y, thin=0, clear=0
      for (;r<size && r-y<size*0.18;r++) {
        const q=r*size+x
        if (alpha[q]<32) {clear++;if(clear>=step) break;continue}
        if (!neutral(q)) {
          if(shade(q)<60 || r-y<step || ++thin>step+1) break
        } else if (shade(p)-shade(q)>=8) {
          if (r-y>=step*2) { edges[x]=y;break }
        }
      }
      if (edges[x]) {for(let d=-step;d<=step;d++) votes[y+d]++;break}
    }
  }
  const peak=Math.max(...votes)
  if (peak<size*0.16) return
  const row=votes.indexOf(peak)
  const aligned=[]
  for(let x=0;x<size;x++) if(Math.abs(edges[x]-row)<=step) aligned.push(x)
  const first=aligned[0],last=aligned[aligned.length-1]
  if (peak<(last-first)*0.68 || first<size*0.04 || last>size*0.96) return
  const hem=aligned.map(x=>edges[x]).sort((a,b)=>a-b)[peak>>1]
  // Require cloth on both sides below the edge, to protect printed stripes.
  function side(x,dir) {
    for(let i=0;i<size*0.10 && x>=0 && x<size;i++,x+=dir) {
      const p=(hem+step*2)*size+x
      if(alpha[p]>160 && tint(p)>6) return x
    }
    return -1
  }
  const left=side(first,-1),right=side(last,1)
  if(left<0 || right<0) return
  const ends=new Int32Array(size)
  for(let x=left+1;x<right;x++) {
    const matched=Math.abs(edges[x]-hem)<=step*2
    const start=matched ? edges[x] : hem
    if (x<first-step*3 || x>last+step*3) continue
    // Only remove a band that leads out to background. A narrow
    // interruption must return to neutral before it can be crossed.
    let end=start, gap=0, interruption=0, open=false
    for(let y=start;y<size && y-start<size*0.19;y++) {
      const p=y*size+x
      if(alpha[p]<32) {
        if(++gap>=step || y===size-1) {open=true;break}
        continue
      }
      gap=0
      if (!neutral(p)) {
        if (!matched || y-start<step || ++interruption>step*4) break
        continue
      }
      end=y+1
      if(end===size && shade(p)<=8) open=true
    }
    if(open && end>hem) ends[x]=end
  }
  // Apply the shared hem only after measuring each column independently.
  // Bridge narrow missed strips only between confirmed shadow columns.
  let previous=-1
  for(let x=left+1;x<right;x++) {
    if(!ends[x]) continue
    if(previous>=0 && x-previous<=step+1) {
      const bottom=Math.min(ends[previous],ends[x])
      for(let j=previous+1;j<x;j++) {
        let shadow=true
        for(let y=hem;y<bottom;y++) {
          const p=y*size+j
          if(alpha[p]>=32 && ((y>hem && tint(p)>9) || shade(p)>65)) {shadow=false;break}
        }
        if(shadow) ends[j]=bottom
      }
    }
    previous=x
  }
  for(let x=left+1;x<right;x++) {
    for(let y=hem;y<ends[x];y++) alpha[y*size+x]=0
  }
}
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
// On pale studio images, follow the sharp rise from a soft cast shadow
// into the cloth. Only move an exterior boundary backed by solid material.
// A tight crop may fail the studio framing test. Keep its original
// geometry and allow edge refinement only on pale, plain backgrounds.
function paleCrop(pixels,size) {
  const n=size*size
  for(const p of [0,size-1,n-size,n-1]) {
    for(let c=0;c<3;c++) if(pixels[4*p+c]<220 || Math.abs(pixels[4*p+c]-pixels[0])>8) return false
  }
  let light=0, border=0
  for(let i=0;i<n;i+=7) if(Math.min(pixels[i*4],pixels[i*4+1],pixels[i*4+2])>184) light++
  if(light*7<n*0.93) return false
  for(let i=0;i<size;i++) for(const p of [i,n-size+i,i*size,i*size+size-1]) {
    if(Math.abs(pixels[p*4+1]-pixels[1])<=6) border++
  }
  return border>=size*2.3
}
function polishStudio(alpha,pixels,size) {
  const scale=size/320
  const reach=Math.round(15*scale), d=Math.round(2*scale)
  const green=i=>pixels[i*4+1]
  const tracks=[{rows:[]},null,{rows:[]}]
  for(let y=0;y<size;y++) {
    for(const dir of [1,-1]) {
      const row=y*size
      let x=dir===1 ? 0 : size-1
      while(x>=0 && x<size && alpha[row+x]<128) x+=dir
      if(x<reach || x>=size-reach) continue
      const p=row+x
      // Follow a wider shadow only from a light neutral margin. Stop at the first trough to avoid crossing seams.
      let best=12, cut=0, minimum=255
      for(let j=0;j<=reach*2-2*d;j++) {
        const q=p+j*dir
        if(x+j*dir<2*d || x+j*dir>=size-2*d) break
        minimum=Math.min(minimum,green(q-d*dir))
        if(j>reach-2*d && green(q-d*dir)>minimum+10) break
        if(j>reach-2*d && (cut || Math.abs(pixels[p*4]-pixels[p*4+2])>5 || green(p)<215 || green(p+j*dir)<157)) break
        if(alpha[q]<160 && j>0) break
        const rise=green(q+d*dir)-green(q-d*dir)
        if(j>reach-2*d && (rise<20 || green(p)-green(q-d*dir)<19)) continue
        if(rise>best && green(q-d*dir)<212 && green(q+2*d*dir)>(rise>=23 && green(q-d*dir)<192 ? 198 : 211) &&
           alpha[q+2*d*dir]>220 && green(p-reach*dir)>green(q-d*dir)+10) {
          cut=j
          best=rise
        }
      }
      // Follow a confirmed sleeve edge briefly as its shadow fades at the cuff.
      const track=tracks[1+dir]
      if(cut && green(p)>215) {
        const edge=x+dir*cut
        track.run=y===track.y+1 && Math.abs(edge-track.edge)<=d ? track.run+1 : 1
        track.y=y
        track.edge=edge
      } else if(!cut && track.run>=3 && y-track.y<=12*scale && green(p)>235) {
        const span=(track.edge-x)*dir
        if(span>0 && span<=2*reach && alpha[row+track.edge]>160) {
          while(cut<span && green(p+dir*cut)>165) cut++
        }
      }
      tracks[1+dir].rows[y]={x,cut}
    }
  }
  // Limit abrupt inward steps introduced by shadow trimming. Only reduce
  // a proposed cut, never expand beyond the original mask or cut deeper.
  for(const dir of [1,-1]) {
    const rows=tracks[1+dir].rows
    for(let y=0;y<size;y++) {
      const current=rows[y]
      if(!current?.cut) continue
      const {x,cut}=current
      let limit=cut
      for(const dy of [-1,1]) {
        for(let distance=1;distance<=cut;distance++) {
          const adjacent=rows[y+dy*distance]
          if(!adjacent || Math.abs(adjacent.x-x)>reach) break
          const offset=(adjacent.x-x)*dir+adjacent.cut
          limit=Math.min(limit,Math.max(0,offset+distance))
        }
      }
      if(limit) for(let j=-d;j<limit;j++) alpha[y*size+x+j*dir]=0
    }
  }
  // On cool whites the fabric tint survives even in deep folds. Use
  // sustained colour evidence to separate it from a neutral cast shadow.
  const blue=i=>pixels[4*i+2]-pixels[4*i]
  let cool=0, solid=0
  for(let i=0;i<alpha.length;i+=5) if(alpha[i]>225) {
    solid++
    if(green(i)>170 && blue(i)>=4 && blue(i)<=22) cool++
  }
  if(solid && cool>solid*0.55 && Math.abs(blue(0))<=1) {
    for(const dir of [1,-1]) {
      const rows=tracks[1+dir].rows
      for(let y=0;y<size;y++) {
        if(!rows[y]) continue
        const {x}=rows[y],p=y*size+x
        let min=255, edge=0, gain=0, streak=0
        for(let j=0;j<reach*4;j++) {
          const q=p+j*dir
          if(x+j*dir<d || x+j*dir>=size-d || green(q)<148 || blue(q)<-10) break
          min=Math.min(min,green(q))
          const rise=green(q+d*dir)-green(q-d*dir)
          if(rise>gain && green(q+d*dir)>195) {gain=rise;edge=j}
          streak=blue(q)>=2 ? streak+1 : 0
          if(streak<d+1) continue
          const start=j-streak+1
          if(min<229 && start>0 && alpha[q]>150) {
            const cut=gain>=12 && Math.abs(start-edge)<=5*d ? edge : start
            rows[y].boundary=x+cut*dir
          }
          break
        }
      }
      for(let y=0;y<size;y++) {
        const row=rows[y]
        if(row?.boundary==null) continue
        const nearby=[]
        for(let k=y-d;k<=y+d;k++) if(rows[k]?.boundary!=null) nearby.push(rows[k].boundary)
        nearby.sort((a,b)=>a-b)
        const cut=(nearby[nearby.length>>1]-row.x)*dir
        if(cut<=0 || Math.abs(nearby[nearby.length>>1]-row.boundary)>3*d) {
          for(let k=-d;k<(row.boundary-row.x)*dir;k++) alpha[y*size+row.x+k*dir]=0
          continue
        }
        for(let k=-d;k<cut;k++) alpha[y*size+row.x+k*dir]=0
      }
    }
  }
  // Estimate fractional edge coverage from a fixed neighbourhood.
  const source=alpha.slice()
  const r=Math.round(3*scale)
  for(let y=r;y<size-r;y++) for(let x=r;x<size-r;x++) {
    const p=y*size+x
    if(source[p]===source[p-r] && source[p]===source[p+r] &&
       source[p]===source[p-r*size] && source[p]===source[p+r*size]) continue
    let sum=0
    for(let i=-r;i<=r;i++) for(let j=-r;j<=r;j++) sum+=source[p+i*size+j]
    const fraction=sum/(255*(2*r+1)**2)
    // Keep fine straps and narrow openings that continue across the window.
    if(fraction<0.32 || fraction>0.68) {
      const target=source[p]>128
      if(x>=4*r && x<size-4*r && y>=4*r && y<size-4*r && target===(fraction<0.32) && [1,size,size+1,size-1].some(k=>
        (source[p-k*r*4]>128)===target && (source[p+k*r*4]>128)===target)) continue
    }
    if(fraction<0.32 && source[p]>128 && green(p)<160) continue
    alpha[p]=255*Math.max(0,Math.min(1,0.5+(fraction-0.5)*3))
  }
}
// Suppress continuous soft cast shadows on the analysis copy only.
// Require a neutral descent from the margin and a sharper rise into pale fabric.
function softenShadow(pixels,size,bg) {
  const copy=pixels.slice()
  const green=p=>pixels[4*p+1]
  for(const dir of [1,-1]) {
    const edges=new Int16Array(size)
    for(let y=0;y<size;y++) {
      const start=y*size+(dir===1?0:size-1)
      if(Math.abs(green(start)-bg[1])>9) continue
      let min=255,begin=0
      for(let x=1;x<size*0.39;x++) {
        const p=start+dir*x
        if(Math.abs(pixels[p*4]-pixels[p*4+2])>(green(p)<210?25:8) || green(p)<155) break
        if(!begin && green(p)<bg[1]-9) begin=x
        min=Math.min(min,green(p))
        if(green(p)>min+13) break
        if(begin && x-begin>=5 && x-begin<48 && min<bg[1]-35 &&
           green(p+dir*4)>211 && green(p+dir*4)-green(p)>23 &&
           green(p+dir*8)>210) {
          let edge=x
          while(edge<x+4 && green(start+dir*edge)<min+18) edge++
          edges[y]=edge
          break
        }
      }
    }
    // Fade at the ends of each supported contour instead of creating horizontal edges.
    for(let y=2;y<size-2;y++) {
      const edge=edges[y]
      if(!edge)continue
      let span=1
      while(span<=10 && y>=span && y+span<size &&
        edges[y-span] && edges[y+span] &&
        Math.abs(edges[y-span]-edge)<=2*span && Math.abs(edges[y+span]-edge)<=2*span)span++
      if(span<=2)continue
      const strength=.88*(span-2)/9
      for(let x=0;x<edge;x++) {
        const p=4*(y*size+(dir===1?x:size-1-x))
        for(let c=0;c<3;c++) copy[p+c]=Math.round(pixels[p+c]+strength*(bg[c]-pixels[p+c]))
      }
    }
  }
  return copy
}
async function predict(model, pixels, gpu, bg) {
  const phase=stage=>{ if(model==='bi') self.postMessage({stage}) }
  const size = model === "bi" ? 512 : model !== 'detail' ? 320 : 1024
  const n = size * size
  const input = new Float32Array(3 * n)
  const analysis=model==="fast" && (bg || paleCrop(pixels,size)) ? softenShadow(pixels,size,bg ?? pixels.slice(0,3)) : pixels
  for (let c = 0; c < 3; c++) {
    const center = model !== 'detail' ? [0.485,0.456,0.406][c] : 0.5
    const scale = model !== 'detail' ? [0.229,0.224,0.225][c] : 1
    // Stretch contrast for inference only. Preserve original RGB for refinement.
    for (let i = 0; i < n; i++) {
      const v=analysis[4*i+c]
      const adjusted=bg ? Math.max(0,Math.min(255,bg[c]+(v-bg[c])*1.8)) : v
      input[c*n+i] = (adjusted/255-center)/scale
    }
  }
  if (!session) {
    if(model==='bi') {
      phase('grafikkontroll')
      const adapter=await self.navigator.gpu?.requestAdapter()
      if(!adapter || adapter.isFallbackAdapter || adapter.info?.isFallbackAdapter ||
         !adapter.features.has('shader-f16') || adapter.limits.maxStorageBuffersPerShaderStage<7) {
        throw Error(!adapter ? 'WebGPU saknas' : !adapter.features.has('shader-f16') ? 'FP16 saknas' : 'Grafikstödet räcker inte')
      }
      ort.env.webgpu.adapter=adapter
    }
    const url = new URL('./wardrobe-ai/'+model+'.onnx', self.location.href)
    phase('nedladdning')
    const response = await fetch(url, {cache:'force-cache'})
    if (!response.ok) throw Error('HTTP '+response.status)
    const bytes=await response.arrayBuffer()
    phase('modellstart')
    session = await ort.InferenceSession.create(bytes, {
      executionProviders: model==="bi" ? ["webgpu"] : gpu ? ['webgpu','wasm'] : ['wasm']
    })
  }
  phase('bildanalys')
  const tensor = new ort.Tensor('float32', input, [1,3,size,size])
  const result = await session.run({[session.inputNames[0]]:tensor}, [session.outputNames[0]])
  phase('bildmask')
  const output = result[session.outputNames[0]]
  const values = output.data
  let low = Infinity, high = -Infinity
  for (const v of values) { low = Math.min(low,v); high = Math.max(high,v) }
  const alpha = new Uint8ClampedArray(n)
  if (values.length !== n || !(high-low > 0.01)) throw Error('mask')
  if(model==='bi') {
    if(!ort.env.webgpu.device) throw Error('WebGPU unavailable')
    for(let i=0;i<n;i++) alpha[i]=255/(1+Math.exp(-values[i]))
    output.dispose()
    tensor.dispose()
    self.postMessage({alpha},[alpha.buffer])
    return
  }
  for (let i = 0; i < n; i++) alpha[i] = 255*((values[i]-low)/(high-low)-0.055)/0.89
  traceFabric(alpha,pixels,size)
  clearStudioShadow(alpha,pixels,size)
  refineEdges(alpha,pixels,size)
  restoreFabricPinholes(alpha,pixels,size)
  if(bg || paleCrop(pixels,size)) polishStudio(alpha,pixels,size)
  output.dispose()
  tensor.dispose()
  self.postMessage({alpha}, [alpha.buffer])
}
let gpu = Boolean(self.navigator.gpu)
self.onmessage = async ({data}) => {
  try {
    await predict(data.model,data.pixels,gpu,data.bg)
  } catch (error) {
    if(data.model==='bi') {
      const msg=String(error?.message ?? error)
      const reason=/out of memory|bad_alloc|memory access out of bounds|allocation failed/i.test(msg) ? 'Minnesfel' :
        /device.*lost/i.test(msg) ? 'Grafikenheten tappades' :
        /^(HTTP [0-9]{3}|WebGPU saknas|FP16 saknas|Grafikstödet räcker inte)$/.test(msg) ? msg :
        msg==='mask' ? 'Ogiltig bildmask' : msg==='WebGPU unavailable' ? 'WebGPU kunde inte starta' : /shader|pipeline|validation/i.test(msg) ? 'Grafikfel' : /fetch|network/i.test(msg) ? 'Nätverksfel' : /onnx|ort|session|backend/i.test(msg) ? 'Fel i ONNX Runtime' : 'Tekniskt fel'
      self.postMessage({error:true,reason})
      return
    }
    if (gpu && data.model!=="bi") {
      gpu = false
      try {
        await session?.release()
        session = null
        await predict(data.model,data.pixels,false,data.bg)
        return
      } catch { /* offer manual editing */ }
    }
    self.postMessage({error:true})
  }
}




