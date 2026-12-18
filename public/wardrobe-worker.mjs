import * as ort from './wardrobe-ai/ort.min.mjs'
ort.env.wasm.numThreads = 1
ort.env.wasm.wasmPaths = new URL('./wardrobe-ai/', self.location.href).href
let session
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
