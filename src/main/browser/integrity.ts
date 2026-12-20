import { createHash } from 'node:crypto'
import { createReadStream, statSync } from 'node:fs'
import versionFile from '../../../chromium-version.json'

const cache = new Map<string, string>()

export function expectedChromiumSha(platform: NodeJS.Platform): string | null {
  if (platform === 'darwin') return versionFile.sha256.macos
  if (platform === 'win32') return versionFile.sha256.win64
  if (platform === 'linux') return versionFile.sha256.linux64
  return null
}

export function sha256File(file: string): Promise<string> {
  const stat = statSync(file)
  const key = `${file}:${stat.size}:${stat.mtimeMs}`
  const cached = cache.get(key)
  if (cached) return Promise.resolve(cached)
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(file)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => {
      const digest = hash.digest('hex')
      cache.set(key, digest)
      resolve(digest)
    })
  })
}

export async function chromiumHashMatches(file: string, platform: NodeJS.Platform): Promise<boolean> {
  const expected = expectedChromiumSha(platform)
  if (!expected) return false
  const actual = await sha256File(file)
  return actual === expected
}
