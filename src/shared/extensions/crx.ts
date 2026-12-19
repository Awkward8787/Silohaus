export function chromeStoreId(input: string): string | null {
  const match = input.trim().match(/[a-p]{32}/)
  return match ? match[0] : null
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
