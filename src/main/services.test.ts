import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { generateFingerprint } from '../shared/fingerprint/generate'
import { createBackend } from './services'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('launch guard', () => {
  it('blocks a profile with no proxy when the guard is on', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'silohaus-'))
    dirs.push(dir)
    const backend = createBackend({
      dbPath: join(dir, 'db.sqlite'),
      userData: dir,
      extensionSource: join(process.cwd(), 'resources/fingerprint-extension'),
      resourcesDir: join(process.cwd(), 'resources'),
      version: '0.0.0-test',
      sandbox: false
    })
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
})
