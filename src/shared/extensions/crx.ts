export function chromeStoreId(input: string): string | null {
  const match = input.trim().match(/[a-p]{32}/)
  return match ? match[0] : null
}

export function chromeStoreCrxUrl(storeId: string, chromeVersion = '148.0.7778.215'): string {
  const cleanId = chromeStoreId(storeId)
  if (!cleanId) throw new Error('Invalid Chrome Web Store extension id')
  const prodVersion = encodeURIComponent(chromeVersion)
  return `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=${prodVersion}&acceptformat=crx2,crx3&x=id%3D${cleanId}%26uc`
}

export function stripCrx(bytes: Uint8Array): Uint8Array {
  const magic = String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0, bytes[2] ?? 0, bytes[3] ?? 0)
  if (magic !== 'Cr24') return bytes
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const version = view.getUint32(4, true)
  if (version === 2) {
    const pub = view.getUint32(8, true)
    const sig = view.getUint32(12, true)
    return bytes.subarray(16 + pub + sig)
  }
  if (version === 3) {
    const header = view.getUint32(8, true)
    return bytes.subarray(12 + header)
  }
  throw new Error('This CRX version is not supported')
}
