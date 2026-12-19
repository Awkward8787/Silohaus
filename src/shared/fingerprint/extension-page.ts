import { createHash } from 'node:crypto'

const ID_ALPHABET = 'abcdefghijklmnop'

/** Chromium's unpacked extension id: SHA-256 of the absolute path, first 16 bytes, hex nibbles mapped to a–p. */
export function unpackedExtensionId(extensionDir: string): string {
  const hex = createHash('sha256').update(extensionDir).digest('hex').slice(0, 32)
  return [...hex].map((character) => ID_ALPHABET[Number.parseInt(character, 16)]).join('')
}

export function checkExtensionUrl(extensionDir: string): string {
  return `chrome-extension://${unpackedExtensionId(extensionDir)}/check.html`
}
