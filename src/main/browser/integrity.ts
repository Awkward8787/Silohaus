import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import versionFile from '../../../chromium-version.json'

const cache = new Map<string, string>()

export interface ChromiumIntegrityReceipt {
  version: string
  platform: 'macos' | 'win64' | 'linux64'
  archiveSha256: string
  binaryRelativePath: string
  binarySha256: string
}

export function platformKey(platform: NodeJS.Platform): 'macos' | 'win64' | 'linux64' | null {
  if (platform === 'darwin') return 'macos'
  if (platform === 'win32') return 'win64'
  if (platform === 'linux') return 'linux64'
  return null
}

export function expectedChromiumSha(platform: NodeJS.Platform): string | null {
  const key = platformKey(platform)
  return key ? versionFile.sha256[key] : null
}

export function sha256File(file: string): Promise<string> {
  const stat = statSync(file)
  const key = `${file}:${stat.size}:${stat.mtimeMs}`
  const cached = cache.get(key)
  if (cached) return Promise.resolve(cached)
  return new Promise((resolveHash, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(file)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => {
      const digest = hash.digest('hex')
      cache.set(key, digest)
      resolveHash(digest)
    })
  })
}

export async function verifyArchiveAndRecordReceipt(input: {
  archivePath: string
  binaryPath: string
  platform: NodeJS.Platform
  receiptDir: string
}): Promise<ChromiumIntegrityReceipt> {
  const key = platformKey(input.platform)
  const expectedArchive = expectedChromiumSha(input.platform)
  if (!key || !expectedArchive) {
    throw new Error(`No chromium-version.json archive SHA-256 pin for platform ${input.platform}`)
  }
  const actualArchive = await sha256File(input.archivePath)
  if (actualArchive !== expectedArchive) {
    throw new Error(`Archive SHA-256 mismatch: expected ${expectedArchive}, got ${actualArchive}`)
  }
  const binarySha256 = await sha256File(input.binaryPath)
  const binaryRelativePath = relative(resolve(input.receiptDir), resolve(input.binaryPath)).replace(/\\/g, '/')
  if (binaryRelativePath.startsWith('..')) {
    throw new Error('Extracted binary must reside inside the bundled chromium directory')
  }
  const receipt: ChromiumIntegrityReceipt = {
    version: versionFile.version,
    platform: key,
    archiveSha256: expectedArchive,
    binaryRelativePath,
    binarySha256
  }
  writeFileSync(join(input.receiptDir, 'integrity.json'), JSON.stringify(receipt, null, 2))
  return receipt
}

function findReceipt(binaryPath: string): { dir: string; receipt: ChromiumIntegrityReceipt } | null {
  let dir = dirname(resolve(binaryPath))
  for (let depth = 0; depth <= 4; depth += 1) {
    const candidate = join(dir, 'integrity.json')
    if (existsSync(candidate)) {
      try {
        const parsed = JSON.parse(readFileSync(candidate, 'utf8')) as Partial<ChromiumIntegrityReceipt>
        if (
          typeof parsed.version === 'string' &&
          typeof parsed.platform === 'string' &&
          typeof parsed.archiveSha256 === 'string' &&
          typeof parsed.binaryRelativePath === 'string' &&
          typeof parsed.binarySha256 === 'string'
        ) {
          return { dir, receipt: parsed as ChromiumIntegrityReceipt }
        }
      } catch {
        return null
      }
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return null
}

export async function chromiumHashMatches(file: string, platform: NodeJS.Platform): Promise<boolean> {
  const expected = expectedChromiumSha(platform)
  const key = platformKey(platform)
  if (!expected || !key) return false
  const actual = await sha256File(file)
  if (actual === expected) return true
  const found = findReceipt(file)
  if (!found) return false
  const { dir, receipt } = found
  if (receipt.version !== versionFile.version) return false
  if (receipt.platform !== key) return false
  if (receipt.archiveSha256 !== expected) return false
  const expectedBinaryPath = resolve(dir, receipt.binaryRelativePath)
  if (resolve(file) !== expectedBinaryPath) return false
  return actual === receipt.binarySha256
}
