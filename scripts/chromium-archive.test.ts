import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { assertSha256, hoistChrome, sha256Of, unzipArchive } from './chromium-archive.mjs'

describe('archive checksum', () => {
  it('rejects a file whose SHA-256 does not match the pin', () => {
    const bytes = Buffer.from('fingerprint-chromium')
    const hash = sha256Of(bytes)
    expect(hash).toHaveLength(64)
    expect(() => assertSha256(bytes, hash, 'sample')).not.toThrow()
    expect(() => assertSha256(bytes, '0'.repeat(64), 'sample')).toThrow(/SHA-256 mismatch/)
  })
})

describe('hoistChrome', () => {
  it('moves Chrome out of the archive’s top folder', async () => {
    const root = await mkdtemp(join(tmpdir(), 'chrome-'))
    await mkdir(join(root, 'chrome-win64'), { recursive: true })
    await writeFile(join(root, 'chrome-win64', 'chrome.exe'), 'binary')
    await hoistChrome(root, 'chrome.exe')
    expect(existsSync(join(root, 'chrome.exe'))).toBe(true)
  })

  it('extracts a deflated zip entry', async () => {
    const payload = Buffer.from('chrome-bytes')
    const compressed = deflateRawSync(payload)
    const name = Buffer.from('chrome-win64/chrome.exe')
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(8, 8)
    header.writeUInt32LE(compressed.length, 18)
    header.writeUInt32LE(payload.length, 22)
    header.writeUInt16LE(name.length, 26)
    const zip = Buffer.concat([header, name, compressed])
    const dir = await mkdtemp(join(tmpdir(), 'zip-'))
    const zipPath = join(dir, 'chrome.zip')
    await writeFile(zipPath, zip)
    const out = join(dir, 'out')
    await unzipArchive(zipPath, out)
    expect(await readFile(join(out, 'chrome-win64', 'chrome.exe'), 'utf8')).toBe('chrome-bytes')
  })
})
