import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { inflateRawSync } from 'node:zlib'

export async function unzipArchive(zipPath, destination) {
  const data = await readFile(zipPath)
  await mkdir(destination, { recursive: true })
  let offset = 0
  while (offset + 30 <= data.length) {
    const signature = data.readUInt32LE(offset)
    if (signature === 0x02014b50 || signature === 0x06054b50) break
    if (signature !== 0x04034b50) throw new Error(`Zip header at ${offset} is not a file entry`)
    const flags = data.readUInt16LE(offset + 6)
    const method = data.readUInt16LE(offset + 8)
    const compressedSize = data.readUInt32LE(offset + 18)
    const nameLength = data.readUInt16LE(offset + 26)
    const extraLength = data.readUInt16LE(offset + 28)
    const nameStart = offset + 30
    const name = data.subarray(nameStart, nameStart + nameLength).toString('utf8').replaceAll('\\', '/')
    const dataStart = nameStart + nameLength + extraLength
    if (flags & 0x8) throw new Error(`Zip entry ${name} defers its size`)
    const compressed = data.subarray(dataStart, dataStart + compressedSize)
    offset = dataStart + compressedSize
    if (!name || name.endsWith('/')) continue
    const bytes = method === 0 ? compressed : method === 8 ? inflateRawSync(compressed) : null
    if (!bytes) throw new Error(`Zip entry ${name} uses compression method ${method}`)
    const target = safeZipPath(destination, name)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, bytes)
  }
}

function safeZipPath(root, name) {
  const parts = name.split('/').filter((part) => part && part !== '.' && part !== '..')
  return join(root, ...parts)
}

/** Chrome for Testing zips contain one top folder. Move the app up to `root`. */
export async function hoistChrome(root, marker) {
  if (existsSync(join(root, marker))) return
  const entries = await readdir(root, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const nested = join(root, entry.name)
    if (!existsSync(join(nested, marker))) continue
    for (const child of await readdir(nested)) {
      await rename(join(nested, child), join(root, child))
    }
    await rm(nested, { recursive: true, force: true })
    return
  }
  const found = await readdir(root)
  throw new Error(`Chrome archive in ${root} has no ${marker}. Found: ${found.join(', ') || '(empty)'}`)
}

export async function downloadChrome(platform, version, resourcesRoot = join('resources', 'chromium')) {
  const url = `https://storage.googleapis.com/chrome-for-testing-public/${version}/${platform}/chrome-${platform}.zip`
  const root = join(resourcesRoot, platform)
  const marker = platform.startsWith('mac') ? 'Google Chrome for Testing.app' : 'chrome.exe'
  await rm(root, { recursive: true, force: true })
  await mkdir(root, { recursive: true })
  const zipPath = join(tmpdir(), `silohaus-chrome-${platform}.zip`)
  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error(`Could not download ${url}: ${response.status}`)
  await pipeline(Readable.fromWeb(response.body), createWriteStream(zipPath))
  try {
    await unzipArchive(zipPath, root)
    await hoistChrome(root, marker)
  } finally {
    await rm(zipPath, { force: true })
  }
}
