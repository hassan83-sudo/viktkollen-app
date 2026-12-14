import { mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { Buffer } from 'node:buffer'
const root = 'dist/wardrobe-ai/'
await mkdir(root,{recursive:true})
const runtime = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/'
const models = 'https://huggingface.co/'
const files = [
  ['bi.onnx','eff9216bb2f9d3f023d9c2b7196845a7485739ab1f231593633e4d2344ffc516',[models+'studioludens/birefnet-lite-512/resolve/main/onnx/model_fp16.onnx']],
  ['silueta.onnx','75da6c8d2f8096ec743d071951be73b4a8bc7b3e51d9a6625d63644f90ffeedb',['https://github.com/danielgatis/rembg/releases/download/v0.0.0/silueta.onnx']],
  ['fast.onnx','309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8',[models+'edgetools/u2netp/resolve/main/u2netp.onnx']],
  ['detail.onnx','2552901f9226d36562d57520c5a8fc3b454a406a790b8c155d6d67fd7a9c0bd9',[0,1,2].map(n=>models+'chenjindu/isnet-web/resolve/main/isnet-w8.part0'+n)],
  ['ort.min.mjs','6b5a8b428dbf72320d0328a92b95f5c94ac55b56534d9d0e368fa370dd7125f8'],
  ['ort-wasm-simd-threaded.jsep.mjs','1cbcba8f2c769c1eecbab66a1b1e55ef11704515bf4306373e3db3c37cf6dcd8'],
  ['ort-wasm-simd-threaded.jsep.wasm','b45970d0632383a057c27ca5b660b216f8e00c17cf8db9f6207b5e4abc839368']
]
async function download(url) {
  for (let attempt=0;attempt<3;attempt++) {
    try {
      const res = await fetch(url,{signal:AbortSignal.timeout(60000)})
      if (!res.ok) throw Error(url+' '+res.status)
      return Buffer.from(await res.arrayBuffer())
    } catch (error) { if (attempt===2) throw error }
  }
}
await Promise.all(files.map(async ([name,hash,urls=[runtime+name]])=>{
  const data = Buffer.concat(await Promise.all(urls.map(download)))
  if (createHash('sha256').update(data).digest('hex')!==hash) throw Error('Invalid asset '+name)
  await writeFile(root+name,data)
}))
