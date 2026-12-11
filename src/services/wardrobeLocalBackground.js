import { rasterCanvas, storablePhoto } from './wardrobePhotoEncoding.js'

const BACKGROUND_TOLERANCE = 7

export function removeUniformBackground({ data, width, height }) {
  const size = width * height
  const corners = [0, width - 1, size - width, size - 1]
  const background = data.slice(0, 3)
  const matchesBackground = (pixel) => {
    const offset = pixel * 4
    return data[offset + 3] === 255 &&
      background.every((channel, index) => Math.abs(channel - data[offset + index]) < BACKGROUND_TOLERANCE)
  }

  if (!corners.every(matchesBackground)) return false

  const visited = new Uint8Array(size)
  const queue = new Uint32Array(size)
  let end = 0

  function visit(pixel) {
    if (!visited[pixel] && matchesBackground(pixel)) {
      visited[pixel] = 1
      queue[end++] = pixel
    }
  }

  // Seed the entire border so the two sides of a garment touching an edge
  // can still be removed. Similar colors inside its outline are preserved.
  for (let x = 0; x < width; x++) {
    visit(x)
    visit(size - width + x)
  }
  for (let y = 0; y < height; y++) {
    visit(y * width)
    visit(y * width + width - 1)
  }

  for (let head = 0; head < end; head++) {
    const pixel = queue[head]
    const column = pixel % width
    if (column > 0) visit(pixel - 1)
    if (column < width - 1) visit(pixel + 1)
    if (pixel >= width) visit(pixel - width)
    if (pixel < size - width) visit(pixel + width)
  }

  // Keep the original when the mask covers almost all or almost none of it.
  if (end < size * 0.1 || end > size * 0.95) return false
  for (let index = 0; index < end; index++) data[queue[index] * 4 + 3] = 0
  return true
}

export async function createLocalWardrobeCutout(file) {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const { canvas, ctx } = rasterCanvas(image, 640)
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const alreadyTransparent = pixels.data.some((value, index) => index % 4 === 3 && value < 255)
    if (!alreadyTransparent) {
      if (!removeUniformBackground(pixels)) return null
      ctx.putImageData(pixels, 0, 0)
    }
    return await storablePhoto(canvas)
  } finally {
    URL.revokeObjectURL(url)
  }
}
