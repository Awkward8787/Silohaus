import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { OFFLINE_GRACE_MS, createLicenseClient, signablePayload, statusFromRecord, verifyLicenseToken, type LicensePayload } from './client'

function issueJwt(payload: LicensePayload, privatePem: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' })).toString('base64url')
  const body = signablePayload(payload)
  const signature = sign(null, Buffer.from(`${header}.${body}`), privatePem).toString('base64url')
  return `${header}.${body}.${signature}`
}

describe('license tokens', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
  const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  const now = Date.parse('2026-06-01T00:00:00Z')

  it('verifies a 3-part silohaus-license Ed25519 JWT without a lic claim and keeps profiles readable after grace', () => {
    const token = issueJwt(
      {
        iss: 'silohaus',
        sub: 'user-1',
        email: 'ada@example.com',
        plan: 'pro',
        device_id: 'dev-123456',
        iat: 1,
        nbf: 1,
        exp: Math.floor(now / 1000) + 3600
      },
      privatePem
    )
    const verified = verifyLicenseToken(token, publicPem, now)
    expect(verified?.sub).toBe('user-1')
    expect(verified?.email).toBe('ada@example.com')
    expect(verified?.plan).toBe('pro')
    expect(verifyLicenseToken(`${token}x`, publicPem, now)).toBeNull()

    const fresh = statusFromRecord({ token, email: 'ada@example.com', lastVerifiedAt: now }, now, publicPem, false)
    expect(fresh.readonly).toBe(false)
    expect(fresh.state).toBe('active')
    expect(fresh.email).toBe('ada@example.com')
    expect(fresh.keyHint).toBe('pro')

    const expiredToken = issueJwt(
      { sub: 'user-1', email: 'ada@example.com', plan: 'pro', iat: 1, exp: Math.floor((now - OFFLINE_GRACE_MS) / 1000) - 10 },
      privatePem
    )
    const expired = statusFromRecord(
      { token: expiredToken, email: 'ada@example.com', lastVerifiedAt: now - OFFLINE_GRACE_MS - 1000 },
      now,
      publicPem,
      false
    )
    expect(expired.readonly).toBe(true)
    expect(expired.state).toBe('readonly')
    expect(expired.message).toMatch(/not deleted/)
  })

  it('activates against silohaus-license protocol, fetches public key, and refreshes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'silohaus-license-'))
    const calls: Array<{ url: string; method: string; body?: Record<string, unknown> }> = []
    const client = createLicenseClient({
      file: join(dir, 'license.json'),
      env: { SILOHAUS_API_URL: 'https://api.silohaus.online' },
      platform: 'darwin',
      deviceName: 'Studio-Mac',
      fetchJson: async (url, init) => {
        const parsed = init.body ? (JSON.parse(init.body) as Record<string, unknown>) : undefined
        calls.push({ url, method: init.method, body: parsed })
        if (url.endsWith('/v1/license/public-key')) {
          return { status: 200, body: JSON.stringify({ alg: 'EdDSA', kty: 'OKP', crv: 'Ed25519', pem: publicPem }) }
        }
        if (url.endsWith('/v1/license/activate')) {
          const token = issueJwt(
            {
              iss: 'silohaus',
              sub: 'user-42',
              email: String(parsed?.email ?? ''),
              plan: 'solo',
              device_id: String(parsed?.device_id ?? ''),
              iat: Math.floor(now / 1000),
              exp: Math.floor(now / 1000) + 86400
            },
            privatePem
          )
          return { status: 200, body: JSON.stringify({ token, plan_id: 'solo' }) }
        }
        if (url.endsWith('/v1/license/refresh')) {
          const token = issueJwt(
            {
              iss: 'silohaus',
              sub: 'user-42',
              email: 'ada@example.com',
              plan: 'solo',
              device_id: 'dev-persisted',
              iat: Math.floor(now / 1000) + 86401,
              exp: Math.floor(now / 1000) + 172800
            },
            privatePem
          )
          return { status: 200, body: JSON.stringify({ token, plan_id: 'solo' }) }
        }
        return { status: 404, body: '' }
      }
    })

    expect(client.status(now).readonly).toBe(true)
    const activated = await client.activate({ email: 'ada@example.com' }, now)
    expect(activated.state).toBe('active')
    expect(activated.readonly).toBe(false)
    expect(activated.email).toBe('ada@example.com')

    const actCall = calls.find((c) => c.url.endsWith('/v1/license/activate'))
    expect(actCall?.body).toMatchObject({
      email: 'ada@example.com',
      device_name: 'Studio-Mac',
      platform: 'mac'
    })
    expect(typeof actCall?.body?.device_id).toBe('string')
    expect(calls.some((c) => c.url.endsWith('/v1/license/public-key'))).toBe(true)

    const refreshed = await client.refresh(now + 25 * 60 * 60 * 1000)
    expect(refreshed.state).toBe('active')
    expect(calls.some((c) => c.url.endsWith('/v1/license/refresh'))).toBe(true)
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
    const status = await client.activate({ email: 'ada@example.com' })
    expect(status.state).toBe('dev')
    expect(status.readonly).toBe(false)
    expect(calls).toBe(0)
  })
})
