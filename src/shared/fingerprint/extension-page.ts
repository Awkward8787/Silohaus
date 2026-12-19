import { createHash } from 'node:crypto'

const ID_ALPHABET = 'abcdefghijklmnop'

/** Public SPKI DER for the check-page extension. There is no private key. */
export const CHECK_EXTENSION_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAsEuZ+adKqOmfaDgGuYSfWTF8xU9NP9ehhrzBXtNGxqwRy0eKCIlw1FMw4LirjBrRYtz5uf+UgC3JsX2XriEZuNQjmCwgMPS1s0HCiDckORyCHc/5WCbXaQTPk7rvo+WttkC8mlJULODjusZYJaEZtI+WBK5PHcXYnpnmuWTID1TeMa9wcmvWGqwLHCGW/XOlIASJtwYGF4moV1+cgTRC21aUU+vjXMNfqzkoKt1WoOSDibHK53GG1pTSf4n9H4e1ylhKNegmSeovH9wA1up214lNdRWQhGztvRcvqbUeyj+TIkKlpb0K1R/skUIKYCRYcspdvNbzsVTLNqpj+PskGwIDAQAB'

/** Chromium crx_file::id_util::GenerateId: SHA-256, first 16 bytes, each hex nibble mapped to a–p. */
export function chromiumExtensionId(bytes: Buffer): string {
  const hex = createHash('sha256').update(bytes).digest('hex').slice(0, 32)
  return [...hex].map((character) => ID_ALPHABET[Number.parseInt(character, 16)]).join('')
}

export function extensionIdFromPublicKey(publicKeyBase64: string): string {
  return chromiumExtensionId(Buffer.from(publicKeyBase64, 'base64'))
}

export const CHECK_EXTENSION_ID = extensionIdFromPublicKey(CHECK_EXTENSION_KEY)

/**
 * Path-based unpacked id. Windows hashes the path as UTF-16LE and uppercases the drive letter.
 * The check page does not use this; the manifest public key fixes the id on every platform.
 */
export function unpackedExtensionId(extensionDir: string, platform: NodeJS.Platform = 'linux'): string {
  if (platform === 'win32') {
    const slashed = extensionDir.replaceAll('/', '\\')
    const upperDrive = slashed.replace(/^([a-z]):/, (_match, letter: string) => `${letter.toUpperCase()}:`)
    return chromiumExtensionId(Buffer.from(upperDrive, 'utf16le'))
  }
  return chromiumExtensionId(Buffer.from(extensionDir))
}

export function checkExtensionUrl(): string {
  return `chrome-extension://${CHECK_EXTENSION_ID}/check.html`
}
