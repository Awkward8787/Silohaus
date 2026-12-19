import { describe, expect, it } from 'vitest'
import { checkExtensionUrl, unpackedExtensionId } from './extension-page'

describe('check extension page', () => {
  it('builds a chrome-extension URL from the profile extension directory', () => {
    const dir = '/tmp/silohaus/profiles/one/extension'
    const id = unpackedExtensionId(dir)
    expect(id).toHaveLength(32)
    expect(id).toMatch(/^[a-p]+$/)
    expect(checkExtensionUrl(dir)).toBe(`chrome-extension://${id}/check.html`)
    expect(checkExtensionUrl(dir)).not.toContain('127.0.0.1')
  })
})