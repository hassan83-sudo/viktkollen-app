import * as ort from './wardrobe-ai/ort.min.mjs'
ort.env.wasm.numThreads = 1
ort.env.wasm.wasmPaths = new URL('./wardrobe-ai/', self.location.href).href
let session
// Treat uncertain mask values as fabric only with support from multiple
// directions in the original mask. Never propagate a correction into a gap.
function protectFabric(alpha, rgb, size) {
  const support = new Uint8Array(alpha.length)
  const limit = Math.ceil(size * 0.19)
  function distance(a,b) {
    return Math.max(Math.abs(rgb[a]-rgb[b]), Math.abs(rgb[a+1]-rgb[b+1]), Math.abs(rgb[a+2]-rgb[b+2]))
  }
  function scan(start,step) {
    let anchor = -1
    for (let k=0, p=start; k<size; k++, p+=step) {
      const i = p*4
      if (alpha[p]<24 || rgb[i+3]<230) { anchor=-1; continue }
      if (alpha[p]>=230) { anchor=p; continue }
      if (anchor<0) continue
      if (Math.abs(p-anchor)>limit*Math.abs(step) || distance(i,i-step*4)>26) {
        anchor=-1
        continue
      }
      if (distance(i,anchor*4)<=31) support[p]++
    }
  }
  for (let j=0;j<size;j++) {
    scan(j*size,1)
    scan((j+1)*size-1,-1)
    scan(j,size)
    scan(j+size*(size-1),-size)
  }
  const original = alpha.slice()
  for (let y=2;y<size-2;y++) {
    for (let x=2;x<size-2;x++) {
      const p=y*size+x
      if (support[p]<3 || original[p]<40) continue
      // Retain the antialiased boundary and transparent openings.
      const near = Math.min(original[p-1],original[p+1],original[p-size],original[p+size],
        original[p-2],original[p+2],original[p-size*2],original[p+size*2])
      const weight = Math.min(1,near/60,(original[p]-40)/65)
      alpha[p] += (255-original[p])*weight
    }
  }
}
async function predict(model, pixels, gpu) {
  const size = model === 'fast' ? 320 : 1024
  const n = size * size
  const input = new Float32Array(3 * n)
  for (let c = 0; c < 3; c++) {
    const center = model === 'fast' ? [0.485,0.456,0.406][c] : 0.5
    const scale = model === 'fast' ? [0.229,0.224,0.225][c] : 1
    for (let i = 0; i < n; i++) input[c*n+i] = (pixels[4*i+c]/255-center)/scale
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
  protectFabric(alpha,pixels,size)
  output.dispose()
  tensor.dispose()
  self.postMessage({alpha}, [alpha.buffer])
}
let gpu = Boolean(self.navigator.gpu)
self.onmessage = async ({data}) => {
  try {
    await predict(data.model,data.pixels,gpu)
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
