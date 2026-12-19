import { describe, expect, it } from 'vitest'
import { chromeStoreId, stripCrx } from './crx'

describe('extensions', () => {
  it('reads a Web Store id from a URL', () => {
    expect(chromeStoreId('https://chromewebstore.google.com/detail/name/abcdefghijklmnopabcdefghijklmnop')).toBe(
      'abcdefghijklmnopabcdefghijklmnop'
    )
    expect(chromeStoreId('not-an-id')).toBeNull()
  })

  it('strips a CRX3 header and leaves the zip', () => {
    const header = new Uint8Array(12)
    header.set([67, 114, 50, 52])
    new DataView(header.buffer).setUint32(4, 3, true)
    new DataView(header.buffer).setUint32(8, 0, true)
    const zip = new TextEncoder().encode('PK zip')
    const packed = new Uint8Array(header.length + zip.length)
    packed.set(header)
    packed.set(zip, header.length)
    expect(new TextDecoder().decode(stripCrx(packed))).toBe('PK zip')
  })
})