import { rasterCanvas, storablePhoto } from './wardrobePhotoEncoding.js'

const BACKGROUND_TOLERANCE = 7

export function removeUniformBackground({ data, width, height }) {
  const size = width * height
  const corners = [0, width - 1, size - width, size - 1]
  const background = data.slice(0, 3)
  const lightNeutral = Math.min(...background) >= 210 && background[2] - background[0] >= 2 &&
    Math.max(...background) - Math.min(...background) <= 8
  const matchesBackground = (pixel) => {
    const offset = pixel * 4
    if (data[offset + 3] !== 255) return false
    const red = data[offset] - background[0]
    const green = data[offset + 1] - background[1]
    const blue = data[offset + 2] - background[2]
    if (Math.max(Math.abs(red), Math.abs(green), Math.abs(blue)) < BACKGROUND_TOLERANCE) return true
    // A shadow on a pale neutral backdrop lowers all three channels similarly.
    return lightNeutral && red >= -32 && red <= 8 &&
      Math.abs(red - green) <= 4 && Math.abs(red - blue) <= 4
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
    let transparentPixels = 0
    for (let index = 3; index < pixels.data.length; index += 4) {
      if (pixels.data[index] < 32) transparentPixels++
    }
    const alreadyTransparent = transparentPixels >= canvas.width * canvas.height * 0.01
    if (!alreadyTransparent) {
      if (!removeUniformBackground(pixels)) return null
      ctx.putImageData(pixels, 0, 0)
    }
    return await storablePhoto(canvas)
  } finally {
    URL.revokeObjectURL(url)
  }
}
