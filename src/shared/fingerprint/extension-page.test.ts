import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  CHECK_EXTENSION_ID,
  CHECK_EXTENSION_KEY,
  checkExtensionUrl,
  chromiumExtensionId,
  extensionIdFromPublicKey,
  unpackedExtensionId
} from './extension-page'

describe('check extension id', () => {
  it('matches Chromium GenerateId and the manifest public key', () => {
    expect(chromiumExtensionId(Buffer.from('hello'))).toBe('cmpcenlkfplakdaocgoidlckmfljocjo')
    const manifest = JSON.parse(readFileSync(new URL('../../../resources/fingerprint-extension/manifest.json', import.meta.url), 'utf8')) as {
      key?: string
    }
    expect(manifest.key).toBe(CHECK_EXTENSION_KEY)
    expect(extensionIdFromPublicKey(manifest.key ?? '')).toBe(CHECK_EXTENSION_ID)
    expect(CHECK_EXTENSION_ID).toMatch(/^[a-p]{32}$/)
    expect(checkExtensionUrl()).toBe(`chrome-extension://${CHECK_EXTENSION_ID}/check.html`)
    expect(checkExtensionUrl()).not.toContain('127.0.0.1')
  })

  it('hashes a Windows path as UTF-16LE with an uppercase drive letter', () => {
    const lower = unpackedExtensionId('c:\\Users\\Silohaus\\extension', 'win32')
    const upper = unpackedExtensionId('C:\\Users\\Silohaus\\extension', 'win32')
    expect(lower).toBe(upper)
    expect(lower).not.toBe(unpackedExtensionId('C:\\Users\\Silohaus\\extension', 'linux'))
    expect(unpackedExtensionId('/tmp/silohaus/extension', 'linux')).toBe(chromiumExtensionId(Buffer.from('/tmp/silohaus/extension')))
  })
})
