import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export interface SecretBox {
  kind: 'safeStorage' | 'local-key'
  encrypt(plain: string): string
  decrypt(cipher: string): string
}

export interface SafeStorageLike {
  encryptString(plain: string): Buffer
  decryptString(buffer: Buffer): string
}

export function createAesBox(key: Buffer): SecretBox {
  if (key.length !== 32) throw new Error('Secret key must be 32 bytes')
  return {
    kind: 'local-key',
    encrypt(plain: string) {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
      return `aes1:${Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')}`
    },
    decrypt(payload: string) {
      if (!payload.startsWith('aes1:')) throw new Error('Unknown secret format')
      const buf = Buffer.from(payload.slice(5), 'base64')
      const decipher = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12))
      decipher.setAuthTag(buf.subarray(12, 28))
      return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8')
    }
  }
}

export function loadOrCreateKey(file: string): Buffer {
  if (existsSync(file)) return Buffer.from(readFileSync(file, 'utf8').trim(), 'base64')
  const key = randomBytes(32)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, key.toString('base64'), { mode: 0o600 })
  try {
    chmodSync(file, 0o600)
  } catch {
    // Windows does not use POSIX modes.
  }
  return key
}

export function createSecretBox(options: { safeStorage?: SafeStorageLike; encryptionAvailable?: boolean; keyFile: string }): SecretBox {
  const fallback = createAesBox(loadOrCreateKey(options.keyFile))
  const storage = options.safeStorage
  if (!storage || !options.encryptionAvailable) return fallback
  return {
    kind: 'safeStorage',
    encrypt(plain: string) {
      return `ss1:${storage.encryptString(plain).toString('base64')}`
    },
    decrypt(payload: string) {
      if (payload.startsWith('aes1:')) return fallback.decrypt(payload)
      if (!payload.startsWith('ss1:')) throw new Error('Unknown secret format')
      return storage.decryptString(Buffer.from(payload.slice(4), 'base64'))
    }
  }
}
