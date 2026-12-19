import { readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { generateFingerprint } from '../../shared/fingerprint/generate'
import { createAesBox } from '../secrets/box'
import { openDatabase } from './schema'
import { createStore, type ProfileInput } from './store'

const files: string[] = []

afterEach(() => {
  for (const file of files.splice(0)) rmSync(file, { force: true })
})

function setup() {
  const file = join(tmpdir(), `silohaus-${Date.now()}-${Math.random().toString(16).slice(2)}.sqlite`)
  files.push(file)
  const db = openDatabase(file)
  const store = createStore(db, createAesBox(Buffer.alloc(32, 7)), () => 1_700_000_000_000)
  return { file, db, store }
}

function input(name = 'Research'): ProfileInput {
  return {
    name,
    icon: 'mark-1',
    iconColor: 'moss',
    folderId: null,
    notes: '',
    proxyId: null,
    templateId: null,
    tagIds: [],
    extensionIds: [],
    startPages: [],
    openCheck: true,
    bookmarks: [],
    storage: {
      cookies: true,
      passwords: true,
      extensions: true,
      localStorage: true,
      history: true,
      bookmarks: true,
      serviceWorkers: true
    },
    fingerprint: generateFingerprint({ os: 'windows', seed: name }),
    requireProxy: 'inherit',
    protectFromApi: false,
    launchSwitches: ''
  }
}

describe('store', () => {
  it('stores a proxy password only as ciphertext and has no profile cap', () => {
    const { file, db, store } = setup()
    const proxy = store.createProxy({
      name: 'Berlin',
      parsed: { protocol: 'socks5', host: '203.0.113.8', port: 1080, username: 'ada', password: 'horse-battery-staple-unique-99' }
    })
    expect(proxy.hasPassword).toBe(true)
    expect(store.proxySecrets(proxy.id)?.password).toBe('horse-battery-staple-unique-99')
    db.exec('PRAGMA wal_checkpoint(FULL)')
    const raw = readFileSync(file)
    expect(raw.includes(Buffer.from('horse-battery-staple-unique-99'))).toBe(false)
    for (let i = 0; i < 30; i++) store.createProfile(input(`Profile ${i}`))
    expect(store.listSummaries(false)).toHaveLength(30)
  })

  it('refuses an OS change, restores trash, and purges it after the retention window', () => {
    const { store } = setup()
    let clock = 1_000
    const timed = createStore(openDatabase(':memory:'), createAesBox(Buffer.alloc(32, 3)), () => clock)
    const profile = timed.createProfile(input('Alpha'))
    expect(() => timed.updateProfile(profile.id, { ...input('Alpha'), fingerprint: { ...profile.fingerprint, os: 'macos-arm' } })).toThrow(/OS is fixed/)
    timed.trash([profile.id])
    expect(timed.listSummaries(true)).toHaveLength(1)
    timed.restore([profile.id])
    expect(timed.listSummaries(false)).toHaveLength(1)
    timed.trash([profile.id])
    clock = 1_000 + 72 * 60 * 60 * 1000
    expect(timed.purgeTrash(72 * 60 * 60 * 1000)).toEqual([profile.id])
    expect(timed.listSummaries(true)).toHaveLength(0)
    expect(store.ensureToken()).toHaveLength(64)
  })

  it('keeps imported cookies encrypted and checks the profile password', () => {
    const { store } = setup()
    const profile = store.createProfile(input('Cookies'))
    store.setPassword(profile.id, 'correct horse')
    store.importCookies(profile.id, [
      { domain: '.example.com', name: 'sid', value: 'abc', path: '/', expires: 10, httpOnly: true, secure: true, sameSite: 'Lax' }
    ])
    expect(store.getProfile(profile.id)?.cookieCount).toBe(1)
    expect(store.checkPassword(profile.id, 'nope')).toBe(false)
    expect(store.checkPassword(profile.id, 'correct horse')).toBe(true)
    expect(store.exportCookies(profile.id)[0].value).toBe('abc')
  })
})
