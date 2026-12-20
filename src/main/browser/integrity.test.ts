import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { expectedChromiumSha, sha256File } from './integrity'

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
})
