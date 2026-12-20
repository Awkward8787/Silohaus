import { createPublicKey, verify, type KeyObject } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export const LICENSE_API_URL = process.env.SILOHAUS_API_URL || 'https://api.silohaus.online'
export const RENEW_URL = 'https://silohaus.online'
export const OFFLINE_GRACE_MS = 7 * 24 * 60 * 60 * 1000
export const REFRESH_MS = 24 * 60 * 60 * 1000

export const LICENSE_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA+C9sbTO5s/eZZbI7fniJGgYstodW4xe+0Uh8mQxqmwQ=
-----END PUBLIC KEY-----`

export interface LicensePayload {
  sub: string
  lic: string
  exp: number
  iat: number
  plan?: string
}

export interface LicenseRecord {
  token: string
  email: string
  lastVerifiedAt: number
}

export interface LicenseStatus {
  state: 'dev' | 'active' | 'grace' | 'readonly' | 'missing'
  email: string | null
  keyHint: string | null
  expiresAt: number | null
  message: string
  readonly: boolean
  renewUrl: string
}

export function licenseDevMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.SILOHAUS_LICENSE_DEV === '1' || env.VITEST === 'true'
}

export function signablePayload(payload: LicensePayload): string {
  return Buffer.from(JSON.stringify(payload)).toString('base64url')
}

export function verifyLicenseToken(token: string, publicKeyPem = LICENSE_PUBLIC_KEY, now = Date.now()): LicensePayload | null {
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [body, signature] = parts
  try {
    const key: KeyObject = createPublicKey(publicKeyPem)
    const ok = verify(null, Buffer.from(body), key, Buffer.from(signature, 'base64url'))
    if (!ok) return null
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as LicensePayload
    if (!payload.sub || !payload.lic || typeof payload.exp !== 'number') return null
    if (payload.exp * 1000 < now - OFFLINE_GRACE_MS) return payload
    return payload
  } catch {
    return null
  }
}

export function statusFromRecord(record: LicenseRecord | null, now = Date.now(), publicKeyPem = LICENSE_PUBLIC_KEY, dev = licenseDevMode()): LicenseStatus {
  if (dev) {
    return {
      state: 'dev',
      email: record?.email ?? null,
      keyHint: null,
      expiresAt: null,
      message: 'Development license. Network checks are off.',
      readonly: false,
      renewUrl: RENEW_URL
    }
  }
  if (!record?.token) {
    return {
      state: 'missing',
      email: null,
      keyHint: null,
      expiresAt: null,
      message: 'Sign in with the license key from silohaus.online.',
      readonly: true,
      renewUrl: RENEW_URL
    }
  }
  const payload = verifyLicenseToken(record.token, publicKeyPem, now)
  if (!payload) {
    return {
      state: 'readonly',
      email: record.email,
      keyHint: null,
      expiresAt: null,
      message: 'This license token could not be verified. Profiles are still on this computer.',
      readonly: true,
      renewUrl: RENEW_URL
    }
  }
  const expiresAt = payload.exp * 1000
  const hint = payload.lic.length > 4 ? `••••${payload.lic.slice(-4)}` : payload.lic
  if (now <= expiresAt) {
    return {
      state: 'active',
      email: payload.sub,
      keyHint: hint,
      expiresAt,
      message: 'License active.',
      readonly: false,
      renewUrl: RENEW_URL
    }
  }
  if (now <= Math.max(expiresAt, record.lastVerifiedAt) + OFFLINE_GRACE_MS) {
    return {
      state: 'grace',
      email: payload.sub,
      keyHint: hint,
      expiresAt,
      message: 'Offline grace is in effect. Renew when this computer is online.',
      readonly: false,
      renewUrl: RENEW_URL
    }
  }
  return {
    state: 'readonly',
    email: payload.sub,
    keyHint: hint,
    expiresAt,
    message: 'The grace period ended. Silohaus is read-only until you renew. Profiles were not deleted.',
    readonly: true,
    renewUrl: RENEW_URL
  }
}

export function readLicenseFile(file: string): LicenseRecord | null {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<LicenseRecord>
    if (!parsed.token || !parsed.email || !parsed.lastVerifiedAt) return null
    return { token: parsed.token, email: parsed.email, lastVerifiedAt: parsed.lastVerifiedAt }
  } catch {
    return null
  }
}

export function writeLicenseFile(file: string, record: LicenseRecord) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(record))
}

export interface LicenseClient {
  status(now?: number): LicenseStatus
  activate(input: { email: string; key: string }, now?: number): Promise<LicenseStatus>
  refresh(now?: number): Promise<LicenseStatus>
}

export function createLicenseClient(options: {
  file: string
  fetchJson?: (url: string, init: { method: string; body?: string; headers?: Record<string, string> }) => Promise<{ status: number; body: string }>
  publicKey?: string
  env?: NodeJS.ProcessEnv
}): LicenseClient {
  const env = options.env ?? process.env
  const publicKey = options.publicKey ?? (env.SILOHAUS_LICENSE_PUBLIC_KEY || LICENSE_PUBLIC_KEY)
  const api = env.SILOHAUS_API_URL || LICENSE_API_URL
  let record = readLicenseFile(options.file)
  let refreshedAt = record?.lastVerifiedAt ?? 0

  function devMode(): boolean {
    return env.SILOHAUS_LICENSE_DEV === '1' || env.VITEST === 'true'
  }

  function current(now = Date.now()): LicenseStatus {
    return statusFromRecord(record, now, publicKey, devMode())
  }

  async function pull(url: string, init: { method: string; body?: string; headers?: Record<string, string> }, now: number): Promise<LicenseStatus> {
    if (env.SILOHAUS_LICENSE_DEV === '1' || env.VITEST === 'true') return current(now)
    if (!options.fetchJson) {
      return current(now)
    }
    const response = await options.fetchJson(url, init)
    if (response.status < 200 || response.status >= 300) {
      const status = current(now)
      return { ...status, message: `The license service returned HTTP ${response.status}. ${status.message}` }
    }
    const parsed = JSON.parse(response.body) as { token?: string }
    if (!parsed.token || !verifyLicenseToken(parsed.token, publicKey, now)) {
      return { ...current(now), message: 'The license service returned a token this app could not verify.' }
    }
    const payload = verifyLicenseToken(parsed.token, publicKey, now)!
    record = { token: parsed.token, email: payload.sub, lastVerifiedAt: now }
    refreshedAt = now
    writeLicenseFile(options.file, record)
    return current(now)
  }

  return {
    status: current,
    async activate(input, now = Date.now()) {
      const email = input.email.trim()
      const key = input.key.trim()
      if (!email || !key) {
        return { ...current(now), message: 'Email and license key are both required.' }
      }
      return pull(`${api}/v1/license/activate`, { method: 'POST', body: JSON.stringify({ email, key }), headers: { 'content-type': 'application/json' } }, now)
    },
    async refresh(now = Date.now()) {
      if (!record) return current(now)
      if (now - refreshedAt < REFRESH_MS) return current(now)
      return pull(`${api}/v1/license/refresh`, { method: 'POST', body: JSON.stringify({ token: record.token }), headers: { 'content-type': 'application/json' } }, now)
    }
  }
}
