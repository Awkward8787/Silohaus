import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { chromeStoreCrxUrl, stripCrx } from '../../shared/extensions/crx'
import { FINGERPRINT_ENGINE_VERSION } from '../../shared/fingerprint/engine'

export interface StoreExtensionResult {
  path: string
  name: string
}

/**
 * Extracts a ZIP buffer safely using the Central Directory (supports data descriptors)
 * with strict path-traversal prevention.
 */
export function extractZipBuffer(zipBytes: Uint8Array, destination: string): void {
  const buf = Buffer.from(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength)
  const root = resolve(destination)
  mkdirSync(root, { recursive: true })

  // Locate End of Central Directory (EOCD) signature 0x06054b50 from the end
  let eocdOffset = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  if (eocdOffset === -1) throw new Error('Downloaded CRX does not contain a valid ZIP archive')

  const totalEntries = buf.readUInt16LE(eocdOffset + 10)
  const cdOffset = buf.readUInt32LE(eocdOffset + 16)
  let pos = cdOffset

  for (let entryIndex = 0; entryIndex < totalEntries; entryIndex += 1) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error('Corrupt ZIP central directory')
    }
    const method = buf.readUInt16LE(pos + 10)
    const compressedSize = buf.readUInt32LE(pos + 20)
    const nameLen = buf.readUInt16LE(pos + 28)
    const extraLen = buf.readUInt16LE(pos + 30)
    const commentLen = buf.readUInt16LE(pos + 32)
    const localHeaderOffset = buf.readUInt32LE(pos + 42)
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8').replaceAll('\\', '/')
    pos += 46 + nameLen + extraLen + commentLen

    if (!name || name.endsWith('/')) continue
    const safeParts = name.split('/').filter((part) => part && part !== '.' && part !== '..')
    if (safeParts.length === 0) continue
    const target = resolve(root, ...safeParts)
    if (!target.startsWith(root)) throw new Error(`Refusing to extract unsafe path: ${name}`)

    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Corrupt local file header for ${name}`)
    }
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26)
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28)
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen
    const compressed = buf.subarray(dataStart, dataStart + compressedSize)

    let output: Buffer
    if (method === 0) output = compressed
    else if (method === 8) output = inflateRawSync(compressed)
    else throw new Error(`Unsupported ZIP compression method ${method} for ${name}`)

    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, output)
  }
}

export function readManifestName(dir: string, fallback: string): string {
  const manifestPath = join(dir, 'manifest.json')
  if (!existsSync(manifestPath)) return fallback
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { name?: string }
    if (typeof manifest.name === 'string' && manifest.name.trim() && !manifest.name.startsWith('__MSG_')) {
      return manifest.name.trim()
    }
  } catch {
    /* Fall back to default extension name. */
  }
  return fallback
}

export async function downloadAndUnpackStoreExtension(
  storeId: string,
  destDir: string,
  options?: {
    chromeVersion?: string
    fetchBytes?: (url: string) => Promise<{ status: number; bytes: Uint8Array }>
  }
): Promise<StoreExtensionResult> {
  const url = chromeStoreCrxUrl(storeId, options?.chromeVersion ?? FINGERPRINT_ENGINE_VERSION)
  const fetchBytes =
    options?.fetchBytes ??
    (async (targetUrl: string) => {
      const response = await fetch(targetUrl, {
        redirect: 'follow',
        signal: AbortSignal.timeout(20_000)
      })
      return { status: response.status, bytes: new Uint8Array(await response.arrayBuffer()) }
    })
  const response = await fetchBytes(url)
  if (response.status < 200 || response.status >= 300 || response.bytes.byteLength === 0) {
    throw new Error(`Chrome Web Store returned HTTP ${response.status} for extension ${storeId}`)
  }
  const zipBytes = stripCrx(response.bytes)
  rmSync(destDir, { recursive: true, force: true })
  mkdirSync(destDir, { recursive: true })
  try {
    extractZipBuffer(zipBytes, destDir)
    if (!existsSync(join(destDir, 'manifest.json'))) {
      throw new Error('Unpacked extension is missing manifest.json')
    }
  } catch (error) {
    rmSync(destDir, { recursive: true, force: true })
    throw error
  }
  const name = readManifestName(destDir, `Extension ${storeId.slice(0, 8)}`)
  return { path: destDir, name }
}
