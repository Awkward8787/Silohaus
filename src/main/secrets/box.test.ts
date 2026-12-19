import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createAesBox, createSecretBox, loadOrCreateKey } from './box'

describe('secret box', () => {
  it('round-trips with AES and does not store the plaintext', () => {
    const box = createAesBox(loadOrCreateKey(join(mkdtempSync(join(tmpdir(), 'silo-key-')), 'secret.key')))
    const cipher = box.encrypt('horse-battery-staple-unique-99')
    expect(cipher.startsWith('aes1:')).toBe(true)
    expect(cipher).not.toContain('horse-battery-staple-unique-99')
    expect(box.decrypt(cipher)).toBe('horse-battery-staple-unique-99')
  })

  it('uses safeStorage when the OS reports it, and still reads older AES values', () => {
    const keyFile = join(mkdtempSync(join(tmpdir(), 'silo-key-')), 'secret.key')
    const aes = createAesBox(loadOrCreateKey(keyFile))
    const old = aes.encrypt('legacy-secret')
    const storage = {
      encryptString: (plain: string) => Buffer.from(`enc:${plain}`),
      decryptString: (buffer: Buffer) => buffer.toString('utf8').replace(/^enc:/, '')
    }
    const box = createSecretBox({ safeStorage: storage, encryptionAvailable: true, keyFile })
    expect(box.kind).toBe('safeStorage')
    expect(box.decrypt(old)).toBe('legacy-secret')
    expect(box.decrypt(box.encrypt('new-secret'))).toBe('new-secret')
  })
})
