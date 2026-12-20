import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const svg = readFileSync(join(root, 'build/icon.svg'))
const sizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024]

const pngs = new Map()
for (const size of sizes) {
  const buffer = await sharp(svg, { density: 384 }).resize(size, size).flatten({ background: '#0A0C10' }).png().toBuffer()
  pngs.set(size, buffer)
}
writeFileSync(join(root, 'build/icon.png'), pngs.get(1024))
writeFileSync(join(root, 'build/icon.ico'), ico([...pngs.entries()].filter(([size]) => size <= 256)))
writeFileSync(join(root, 'build/icon.icns'), icns(pngs))

function ico(images) {
  const count = images.length
  const header = 6 + count * 16
  let offset = header
  const directory = []
  const parts = [Buffer.alloc(6)]
  parts[0].writeUInt16LE(0, 0)
  parts[0].writeUInt16LE(1, 2)
  parts[0].writeUInt16LE(count, 4)
  for (const [size, png] of images) {
    const entry = Buffer.alloc(16)
    entry.writeUInt8(size === 256 ? 0 : size, 0)
    entry.writeUInt8(size === 256 ? 0 : size, 1)
    entry.writeUInt16LE(1, 4)
    entry.writeUInt16LE(32, 6)
    entry.writeUInt32LE(png.length, 8)
    entry.writeUInt32LE(offset, 12)
    directory.push(entry)
    offset += png.length
  }
  return Buffer.concat([parts[0], ...directory, ...images.map(([, png]) => png)])
}

function icns(images) {
  const types = [
    [16, 'icp4'],
    [32, 'icp5'],
    [64, 'icp6'],
    [128, 'ic07'],
    [256, 'ic08'],
    [512, 'ic09'],
    [1024, 'ic10']
  ]
  const chunks = types.map(([size, type]) => {
    const png = images.get(size)
    const chunk = Buffer.alloc(8 + png.length)
    chunk.write(type, 0, 4, 'ascii')
    chunk.writeUInt32BE(chunk.length, 4)
    png.copy(chunk, 8)
    return chunk
  })
  const body = Buffer.concat(chunks)
  const file = Buffer.alloc(8 + body.length)
  file.write('icns', 0, 4, 'ascii')
  file.writeUInt32BE(file.length, 4)
  body.copy(file, 8)
  return file
}
