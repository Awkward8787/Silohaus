import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import versionFile from '../../../chromium-version.json'
import { chromiumHashMatches, expectedChromiumSha, platformKey, sha256File } from './integrity'

describe('chromium hash', () => {
  it('hashes a file and names the pin for this platform', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'silohaus-hash-'))
    const file = join(dir, 'chrome')
    writeFileSync(file, 'fingerprint-chromium')
    const digest = await sha256File(file)
    expect(digest).toMatch(/^[a-f0-9]{64}$/)
    expect(await sha256File(file)).toBe(digest)
    expect(expectedChromiumSha(process.platform)).toMatch(/^[a-f0-9]{64}$/)
  })

  it('verifies extracted bundled binaries against an archive-pinned integrity.json receipt and rejects tampering', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'silohaus-receipt-'))
    const binary = join(dir, 'chrome')
    writeFileSync(binary, 'extracted-fingerprint-chromium-binary')
    const binarySha = await sha256File(binary)
    const expectedArchive = expectedChromiumSha(process.platform)!
    const key = platformKey(process.platform)!

    // Without receipt, extracted binary hash != archive hash
    expect(await chromiumHashMatches(binary, process.platform)).toBe(false)

    // With valid archive-pinned receipt, matches cleanly
    writeFileSync(
      join(dir, 'integrity.json'),
      JSON.stringify({
        version: versionFile.version,
        platform: key,
        archiveSha256: expectedArchive,
        binaryRelativePath: 'chrome',
        binarySha256: binarySha
      })
    )
    expect(await chromiumHashMatches(binary, process.platform)).toBe(true)

    // Tampering with the extracted binary fails verification
    writeFileSync(binary, 'tampered-binary-bytes-longer')
    expect(await chromiumHashMatches(binary, process.platform)).toBe(false)

    // Wrong archive pin in receipt fails verification
    writeFileSync(binary, 'extracted-fingerprint-chromium-binary')
    writeFileSync(
      join(dir, 'integrity.json'),
      JSON.stringify({
        version: versionFile.version,
        platform: key,
        archiveSha256: '0'.repeat(64),
        binaryRelativePath: 'chrome',
        binarySha256: await sha256File(binary)
      })
    )
    expect(await chromiumHashMatches(binary, process.platform)).toBe(false)
  })
})
