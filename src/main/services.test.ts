import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { generateFingerprint } from '../shared/fingerprint/generate'
import { bootBackend, createBackend } from './services'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function makeBackend(dir: string) {
  return createBackend({
    dbPath: join(dir, 'db.sqlite'),
    userData: dir,
    extensionSource: join(process.cwd(), 'resources/fingerprint-extension'),
    resourcesDir: join(process.cwd(), 'resources'),
    version: '0.0.0-test',
    sandbox: false
  })
}

describe('launch guard, password lock, protectFromApi, and expanded Local API', () => {
  it('blocks a profile with no proxy when the guard is on', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'silohaus-'))
    dirs.push(dir)
    const backend = makeBackend(dir)
    const profile = await backend.api.saveProfile({
      name: 'Guarded',
      icon: 'silo',
      iconColor: 'moss',
      folderId: null,
      notes: '',
      proxyId: null,
      templateId: null,
      tagIds: [],
      extensionIds: [],
      startPages: [],
      openCheck: false,
      bookmarks: [],
      storage: { cookies: true, passwords: true, extensions: true, localStorage: true, history: true, bookmarks: true, serviceWorkers: true },
      fingerprint: generateFingerprint({ os: 'windows', seed: 'guard' }),
      requireProxy: 'inherit',
      protectFromApi: false,
      launchSwitches: '',
      oneTime: false
    })
    const result = await backend.api.start(profile.id)
    expect(result.ok).toBe(false)
    expect(result.action).toBe('block')
    expect(result.message).toMatch(/No proxy/)
    await backend.close()
  })

  it('enforces profile password on launch and edit when passwordSet is true', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'silohaus-pwd-'))
    dirs.push(dir)
    const backend = makeBackend(dir)
    const profile = await backend.api.saveProfile({
      name: 'Locked',
      icon: 'silo',
      iconColor: 'moss',
      folderId: null,
      notes: '',
      proxyId: null,
      templateId: null,
      tagIds: [],
      extensionIds: [],
      startPages: [],
      openCheck: false,
      bookmarks: [],
      storage: { cookies: true, passwords: true, extensions: true, localStorage: true, history: true, bookmarks: true, serviceWorkers: true },
      fingerprint: generateFingerprint({ os: 'windows', seed: 'locked' }),
      requireProxy: 'inherit',
      protectFromApi: false,
      launchSwitches: '',
      oneTime: false
    })
    await backend.api.setPassword(profile.id, 's3cret')

    const missingPwd = await backend.api.start(profile.id)
    expect(missingPwd.ok).toBe(false)
    expect(missingPwd.message).toMatch(/password is required/i)

    const wrongPwd = await backend.api.start(profile.id, false, 'wrong')
    expect(wrongPwd.ok).toBe(false)
    expect(wrongPwd.message).toMatch(/does not match/i)

    // With right password, it passes the password check and reaches the proxy guard
    const rightPwd = await backend.api.start(profile.id, false, 's3cret')
    expect(rightPwd.ok).toBe(false)
    expect(rightPwd.message).toMatch(/No proxy/)

    // Editing without password fails; editing with password succeeds
    await expect(backend.api.saveProfile({ ...profile, name: 'Renamed' }, profile.id)).rejects.toThrow(/password/i)
    const updated = await backend.api.saveProfile({ ...profile, name: 'Renamed' }, profile.id, 's3cret')
    expect(updated.name).toBe('Renamed')

    await backend.close()
  })

  it('enforces protectFromApi across Local API endpoints and supports full profile/proxy CRUD', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'silohaus-api-'))
    dirs.push(dir)
    const backend = makeBackend(dir)
    const port = 59100 + Math.floor(Math.random() * 500)
    const settings = await backend.api.updateSettings({ apiEnabled: true, apiPort: port })
    await bootBackend(backend)
    const headers = { authorization: `Bearer ${settings.apiToken}`, 'content-type': 'application/json' }
    const base = `http://127.0.0.1:${port}`

    try {
      // Proxy CRUD via Local API
      const createProxy = await fetch(`${base}/api/proxies`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'EU Proxy', raw: 'http://1.2.3.4:8080' })
      })
      expect(createProxy.status).toBe(200)
      const proxy = (await createProxy.json()) as { id: string; name: string }
      expect(proxy.name).toBe('EU Proxy')

      const listProxies = await fetch(`${base}/api/proxies`, { headers })
      expect(listProxies.status).toBe(200)
      const listed = (await listProxies.json()) as { proxies: Array<{ id: string }> }
      expect(listed.proxies.some((p) => p.id === proxy.id)).toBe(true)

      // Expanded profile create via Local API with protectFromApi: true
      const createProf = await fetch(`${base}/api/profiles`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Shielded',
          os: 'windows',
          proxyId: proxy.id,
          notes: 'API created',
          startPages: ['https://example.com'],
          bookmarks: [{ name: 'Ex', url: 'https://example.com' }],
          storage: { history: false },
          protectFromApi: true
        })
      })
      expect(createProf.status).toBe(200)
      const created = (await createProf.json()) as { id: string; proxyId: string; notes: string; startPages: string[]; protectFromApi: boolean; storage: { history: boolean } }
      expect(created.proxyId).toBe(proxy.id)
      expect(created.notes).toBe('API created')
      expect(created.startPages).toEqual(['https://example.com'])
      expect(created.storage.history).toBe(false)
      expect(created.protectFromApi).toBe(true)

      // protectFromApi blocks DELETE, PATCH, start, stop, cookie-robot
      const delRes = await fetch(`${base}/api/profiles/${created.id}`, { method: 'DELETE', headers })
      expect(delRes.status).toBe(403)

      const patchRes = await fetch(`${base}/api/profiles/${created.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ name: 'Hacked' })
      })
      expect(patchRes.status).toBe(403)

      const startRes = await fetch(`${base}/api/profiles/start`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ uuid: created.id })
      })
      expect(startRes.status).toBe(403)

      const stopRes = await fetch(`${base}/api/profiles/stop`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ uuid: created.id })
      })
      expect(stopRes.status).toBe(403)

      const robotRes = await fetch(`${base}/api/profiles/cookie-robot`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ uuid: created.id, urls: ['https://example.com'] })
      })
      expect(robotRes.status).toBe(403)

      // Delete proxy via Local API
      const delProxy = await fetch(`${base}/api/proxies/${proxy.id}`, { method: 'DELETE', headers })
      expect(delProxy.status).toBe(200)
    } finally {
      await backend.close()
    }
  })
})
