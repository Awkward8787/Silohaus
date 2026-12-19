import { describe, expect, it } from 'vitest'
import { queryProfiles, type ProfileSummary } from './query'

function row(patch: Partial<ProfileSummary>): ProfileSummary {
  return {
    id: '1',
    name: 'Alpha',
    notes: 'secret note',
    folderId: null,
    folderName: null,
    tagNames: [],
    proxyId: null,
    passwordSet: false,
    running: false,
    error: null,
    createdAt: 1,
    lastLaunchAt: null,
    launchCount: 0,
    os: 'windows',
    cookieCount: 0,
    trashedAt: null,
    ...patch
  }
}

const rows = [
  row({ id: 'a', name: 'Alpha', folderName: 'Work', tagNames: ['ads'], createdAt: 1, proxyId: 'p1' }),
  row({ id: 'b', name: 'Beta', tagNames: ['mail'], createdAt: 2, passwordSet: true, running: true }),
  row({ id: 'c', name: 'Gamma', createdAt: 3, error: 'Proxy lost', lastLaunchAt: 50 })
]

describe('queryProfiles', () => {
  it('searches name, tags, and folders, and ignores notes', () => {
    expect(queryProfiles(rows, base({ search: 'work' })).rows.map((item) => item.id)).toEqual(['a'])
    expect(queryProfiles(rows, base({ search: 'mail' })).total).toBe(1)
    expect(queryProfiles(rows, base({ search: 'secret' })).total).toBe(0)
  })

  it('filters proxy, password, and status, then pages', () => {
    expect(queryProfiles(rows, base({ proxy: 'none' })).rows.map((item) => item.id)).toEqual(['c', 'b'])
    expect(queryProfiles(rows, base({ password: 'set' })).rows[0].id).toBe('b')
    expect(queryProfiles(rows, base({ status: 'error' })).rows[0].id).toBe('c')
    expect(queryProfiles(rows, base({ status: 'running' })).rows[0].id).toBe('b')
    const page = queryProfiles(rows, base({ pageSize: 1, page: 2, sort: 'name', direction: 'asc' }))
    expect(page.total).toBe(3)
    expect(page.rows[0].name).toBe('Beta')
  })
})

function base(patch: Partial<Parameters<typeof queryProfiles>[1]>) {
  return {
    search: '',
    proxy: 'any' as const,
    password: 'any' as const,
    status: 'any' as const,
    sort: 'created' as const,
    direction: 'desc' as const,
    page: 1,
    pageSize: 25,
    ...patch
  }
}
