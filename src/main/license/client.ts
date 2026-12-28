import { createPublicKey, randomUUID, verify, type KeyObject } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { dirname, join } from 'node:path'

export const LICENSE_API_URL = process.env.SILOHAUS_API_URL || 'https://api.silohaus.online'
export const RENEW_URL = 'https://silohaus.online'
export const OFFLINE_GRACE_MS = 7 * 24 * 60 * 60 * 1000
export const REFRESH_MS = 24 * 60 * 60 * 1000

export const LICENSE_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA+C9sbTO5s/eZZbI7fniJGgYstodW4xe+0Uh8mQxqmwQ=
-----END PUBLIC KEY-----`

export interface LicensePayload {
  iss?: string
  sub: string
  email?: string
  plan?: string
  device_id?: string
  override?: boolean
  reason?: string
  lic?: string
  exp: number
  iat: number
  nbf?: number
  jti?: string
}

export interface LicenseRecord {
  token: string
  email: string
  lastVerifiedAt: number
  plan?: string
  deviceId?: string
  publicKeyPem?: string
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

export type LicenseFetchJson = (
  url: string,
  init: { method: string; body?: string; headers?: Record<string, string> }
) => Promise<{ status: number; body: string }>

export function licenseDevMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.SILOHAUS_LICENSE_DEV === '1' || env.VITEST === 'true'
}

export function licensePlatform(platform: NodeJS.Platform = process.platform): 'mac' | 'windows' {
  return platform === 'darwin' ? 'mac' : 'windows'
}

export function signablePayload(payload: LicensePayload): string {
  return Buffer.from(JSON.stringify(payload)).toString('base64url')
}

export function verifyLicenseToken(token: string, publicKeyPem = LICENSE_PUBLIC_KEY, now = Date.now()): LicensePayload | null {
  const parts = token.split('.')
  if (parts.length !== 3 && parts.length !== 2) return null
  if (parts.some((part) => part.length === 0)) return null
  try {
    const key: KeyObject = createPublicKey(publicKeyPem)
    let payloadSegment: string
    if (parts.length === 3) {
      const [headerSeg, bodySeg, sigSeg] = parts
      const header = JSON.parse(Buffer.from(headerSeg, 'base64url').toString('utf8')) as { alg?: string }
      if (header.alg && header.alg !== 'EdDSA') return null
      const signingInput = Buffer.from(`${headerSeg}.${bodySeg}`)
      const ok = verify(null, signingInput, key, Buffer.from(sigSeg, 'base64url'))
      if (!ok) return null
      payloadSegment = bodySeg
    } else {
      const [bodySeg, sigSeg] = parts
      const ok = verify(null, Buffer.from(bodySeg), key, Buffer.from(sigSeg, 'base64url'))
      if (!ok) return null
      payloadSegment = bodySeg
    }
    const payload = JSON.parse(Buffer.from(payloadSegment, 'base64url').toString('utf8')) as LicensePayload
    if (!payload || typeof payload !== 'object') return null
    if (!payload.sub || typeof payload.exp !== 'number') return null
    if (typeof payload.nbf === 'number' && payload.nbf * 1000 > now + 60_000) return null
    return payload
  } catch {
    return null
  }
}

function keyHintFor(payload: LicensePayload): string | null {
  if (payload.plan) return payload.plan
  if (payload.lic) return payload.lic.length > 4 ? `••••${payload.lic.slice(-4)}` : payload.lic
  if (payload.device_id) return payload.device_id.length > 6 ? `••••${payload.device_id.slice(-6)}` : payload.device_id
  return null
}

export function statusFromRecord(
  record: LicenseRecord | null,
  now = Date.now(),
  publicKeyPem = LICENSE_PUBLIC_KEY,
  dev = licenseDevMode()
): LicenseStatus {
  if (dev) {
    return {
      state: 'dev',
      email: record?.email ?? null,
      keyHint: record?.plan ?? null,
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
      message: 'Sign in with your Silohaus account email from silohaus.online.',
      readonly: true,
      renewUrl: RENEW_URL
    }
  }
  const effectiveKey = record.publicKeyPem || publicKeyPem
  const payload = verifyLicenseToken(record.token, effectiveKey, now)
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
  const email = payload.email || record.email || payload.sub
  const hint = keyHintFor(payload)
  if (now <= expiresAt) {
    return {
      state: 'active',
      email,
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
      email,
      keyHint: hint,
      expiresAt,
      message: 'Offline grace is in effect. Renew when this computer is online.',
      readonly: false,
      renewUrl: RENEW_URL
    }
  }
  return {
    state: 'readonly',
    email,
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
    return {
      token: parsed.token,
      email: parsed.email,
      lastVerifiedAt: parsed.lastVerifiedAt,
      plan: parsed.plan,
      deviceId: parsed.deviceId,
      publicKeyPem: parsed.publicKeyPem
    }
  } catch {
    return null
  }
}

export function writeLicenseFile(file: string, record: LicenseRecord) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(record))
}

function readOrCreateDeviceId(licenseFile: string, existing?: string): string {
  if (existing && existing.trim()) return existing.trim()
  const idFile = join(dirname(licenseFile), 'device-id')
  try {
    const stored = readFileSync(idFile, 'utf8').trim()
    if (stored) return stored
  } catch {
    /* First launch on this machine. */
  }
  const fresh = randomUUID()
  mkdirSync(dirname(idFile), { recursive: true })
  writeFileSync(idFile, fresh)
  return fresh
}

export async function defaultFetchJson(
  url: string,
  init: { method: string; body?: string; headers?: Record<string, string> }
): Promise<{ status: number; body: string }> {
  const response = await fetch(url, {
    method: init.method,
    body: init.body,
    headers: init.headers,
    signal: AbortSignal.timeout(10_000)
  })
  return { status: response.status, body: await response.text() }
}

function extractErrorDetail(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as { detail?: unknown; message?: unknown; error?: unknown }
    for (const candidate of [parsed.message, parsed.detail, parsed.error]) {
      if (typeof candidate === 'string' && candidate.trim()) return candidate.trim()
      if (candidate && typeof candidate === 'object' && 'message' in candidate && typeof (candidate as { message?: unknown }).message === 'string') {
        return ((candidate as { message: string }).message).trim()
      }
    }
  } catch {
    /* Non-JSON error body. */
  }
  return null
}

export interface LicenseClient {
  status(now?: number): LicenseStatus
  activate(input: { email: string; key?: string; deviceName?: string }, now?: number): Promise<LicenseStatus>
  refresh(now?: number): Promise<LicenseStatus>
  verify(now?: number): Promise<LicenseStatus>
}

export function createLicenseClient(options: {
  file: string
  fetchJson?: LicenseFetchJson
  publicKey?: string
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  deviceName?: string
}): LicenseClient {
  const env = options.env ?? process.env
  const fetchJson = options.fetchJson ?? defaultFetchJson
  const api = (env.SILOHAUS_API_URL || LICENSE_API_URL).replace(/\/+$/, '')
  let record = readLicenseFile(options.file)
  let publicKey = options.publicKey ?? (record?.publicKeyPem || env.SILOHAUS_LICENSE_PUBLIC_KEY || LICENSE_PUBLIC_KEY)
  let refreshedAt = record?.lastVerifiedAt ?? 0
  let fetchedPublicKey = Boolean(options.publicKey)

  function devMode(): boolean {
    return env.SILOHAUS_LICENSE_DEV === '1' || env.VITEST === 'true'
  }

  function current(now = Date.now()): LicenseStatus {
    return statusFromRecord(record, now, publicKey, devMode())
  }

  async function ensurePublicKey(): Promise<string> {
    if (fetchedPublicKey) return publicKey
    try {
      const response = await fetchJson(`${api}/v1/license/public-key`, { method: 'GET' })
      if (response.status >= 200 && response.status < 300) {
        const parsed = JSON.parse(response.body) as { pem?: string }
        if (typeof parsed.pem === 'string' && parsed.pem.includes('BEGIN PUBLIC KEY')) {
          publicKey = parsed.pem
          fetchedPublicKey = true
        }
      }
    } catch {
      /* Fall back to cached or bundled public key when offline. */
    }
    return publicKey
  }

  async function pull(
    url: string,
    init: { method: string; body?: string; headers?: Record<string, string> },
    now: number,
    fallbackEmail?: string
  ): Promise<LicenseStatus> {
    if (devMode()) return current(now)
    let response: { status: number; body: string }
    try {
      response = await fetchJson(url, init)
    } catch (error) {
      const status = current(now)
      const reason = error instanceof Error ? error.message : 'Network request failed'
      return { ...status, message: `Could not reach the license service (${reason}). ${status.message}` }
    }
    if (response.status < 200 || response.status >= 300) {
      const status = current(now)
      const detail = extractErrorDetail(response.body)
      const prefix = detail ? `${detail} (HTTP ${response.status}).` : `The license service returned HTTP ${response.status}.`
      return { ...status, message: `${prefix} ${status.message}` }
    }
    let parsed: { token?: string; plan_id?: string }
    try {
      parsed = JSON.parse(response.body) as { token?: string; plan_id?: string }
    } catch {
      return { ...current(now), message: 'The license service returned an invalid response.' }
    }
    if (!parsed.token) {
      return { ...current(now), message: 'The license service did not return a license token.' }
    }
    let keyPem = await ensurePublicKey()
    let payload = verifyLicenseToken(parsed.token, keyPem, now)
    if (!payload && !options.publicKey) {
      fetchedPublicKey = false
      keyPem = await ensurePublicKey()
      payload = verifyLicenseToken(parsed.token, keyPem, now)
    }
    if (!payload) {
      return { ...current(now), message: 'The license service returned a token this app could not verify.' }
    }
    const deviceId = payload.device_id || readOrCreateDeviceId(options.file, record?.deviceId)
    record = {
      token: parsed.token,
      email: payload.email || fallbackEmail || payload.sub,
      plan: parsed.plan_id || payload.plan,
      deviceId,
      publicKeyPem: keyPem,
      lastVerifiedAt: now
    }
    refreshedAt = now
    writeLicenseFile(options.file, record)
    return current(now)
  }

  return {
    status: current,
    async activate(input, now = Date.now()) {
      const email = input.email.trim()
      if (!email) {
        return { ...current(now), message: 'Email is required to activate Silohaus.' }
      }
      const deviceId = readOrCreateDeviceId(options.file, record?.deviceId)
      const deviceName = (input.deviceName || options.deviceName || hostname() || 'Silohaus Desktop').trim().slice(0, 200)
      const platform = licensePlatform(options.platform)
      return pull(
        `${api}/v1/license/activate`,
        {
          method: 'POST',
          body: JSON.stringify({ email, device_id: deviceId, device_name: deviceName, platform }),
          headers: { 'content-type': 'application/json' }
        },
        now,
        email
      )
    },
    async refresh(now = Date.now()) {
      if (!record) return current(now)
      if (now - refreshedAt < REFRESH_MS) return current(now)
      return pull(
        `${api}/v1/license/refresh`,
        {
          method: 'POST',
          body: JSON.stringify({ token: record.token }),
          headers: { 'content-type': 'application/json' }
        },
        now,
        record.email
      )
    },
    async verify(now = Date.now()) {
      if (devMode() || !record) return current(now)
      try {
        const response = await fetchJson(`${api}/v1/license/verify`, {
          method: 'POST',
          body: JSON.stringify({ token: record.token }),
          headers: { 'content-type': 'application/json' }
        })
        if (response.status >= 200 && response.status < 300) {
          record = { ...record, lastVerifiedAt: now }
          refreshedAt = now
          writeLicenseFile(options.file, record)
          return current(now)
        }
        const detail = extractErrorDetail(response.body)
        return { ...current(now), message: detail ?? `License verification returned HTTP ${response.status}.` }
      } catch {
        return current(now)
      }
    }
  }
}
