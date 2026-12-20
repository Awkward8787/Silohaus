import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { OFFLINE_GRACE_MS, createLicenseClient, signablePayload, statusFromRecord, verifyLicenseToken, type LicensePayload } from './client'

function issue(payload: LicensePayload, privatePem: string): string {
  const body = signablePayload(payload)
  const signature = sign(null, Buffer.from(body), privatePem)
  return `${body}.${signature.toString('base64url')}`
}

describe('license tokens', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
  const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  const now = Date.parse('2026-06-01T00:00:00Z')

  it('verifies an Ed25519 token and keeps profiles readable after grace', () => {
    const token = issue({ sub: 'ada@example.com', lic: 'SILO-1234', iat: 1, exp: Math.floor(now / 1000) + 3600 }, privatePem)
    expect(verifyLicenseToken(token, publicPem, now)?.sub).toBe('ada@example.com')
    expect(verifyLicenseToken(`${token}x`, publicPem, now)).toBeNull()
    const active = statusFromRecord({ token, email: 'ada@example.com', lastVerifiedAt: now }, now, publicPem)
    expect(active.state === 'dev' || active.state === 'active').toBe(true)
    const previous = process.env.VITEST
    delete process.env.VITEST
    try {
      const fresh = statusFromRecord({ token, email: 'ada@example.com', lastVerifiedAt: now }, now, publicPem)
      expect(fresh.readonly).toBe(false)
      expect(fresh.state).toBe('active')
      const expired = statusFromRecord(
        { token: issue({ sub: 'ada@example.com', lic: 'SILO-1234', iat: 1, exp: Math.floor((now - OFFLINE_GRACE_MS) / 1000) - 10 }, privatePem), email: 'ada@example.com', lastVerifiedAt: now - OFFLINE_GRACE_MS - 1000 },
        now,
        publicPem
      )
      expect(expired.readonly).toBe(true)
      expect(expired.message).toMatch(/not deleted/)
    } finally {
      process.env.VITEST = previous
    }
  })

  it('does not call the network in dev mode', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'silohaus-license-'))
    let calls = 0
    const client = createLicenseClient({
      file: join(dir, 'license.json'),
      env: { ...process.env, SILOHAUS_LICENSE_DEV: '1', VITEST: 'true' },
      fetchJson: async () => {
        calls += 1
        return { status: 500, body: '' }
      }
    })
    const status = await client.activate({ email: 'ada@example.com', key: 'SILO-1234' })
    expect(status.state).toBe('dev')
    expect(status.readonly).toBe(false)
    expect(calls).toBe(0)
  })
})
