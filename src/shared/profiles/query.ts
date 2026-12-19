export interface ProfileSummary {
  id: string
  name: string
  notes: string
  folderId: string | null
  folderName: string | null
  tagNames: string[]
  proxyId: string | null
  passwordSet: boolean
  running: boolean
  error: string | null
  createdAt: number
  lastLaunchAt: number | null
  launchCount: number
  os: string
  cookieCount: number
  trashedAt: number | null
}

export interface ProfileQuery {
  search: string
  proxy: 'any' | 'none' | string
  password: 'any' | 'set' | 'unset'
  status: 'any' | 'running' | 'stopped' | 'error'
  sort: 'name' | 'created' | 'launched'
  direction: 'asc' | 'desc'
  page: number
  pageSize: number
}

export function queryProfiles(rows: ProfileSummary[], query: ProfileQuery): { rows: ProfileSummary[]; total: number } {
  const search = query.search.trim().toLowerCase()
  const filtered = rows.filter((row) => {
    if (search) {
      const haystack = [row.name, row.folderName ?? '', ...row.tagNames].join(' ').toLowerCase()
      if (!haystack.includes(search)) return false
    }
    if (query.proxy === 'none' && row.proxyId) return false
    if (query.proxy !== 'any' && query.proxy !== 'none' && row.proxyId !== query.proxy) return false
    if (query.password === 'set' && !row.passwordSet) return false
    if (query.password === 'unset' && row.passwordSet) return false
    if (query.status === 'running' && !row.running) return false
    if (query.status === 'stopped' && (row.running || row.error)) return false
    if (query.status === 'error' && !row.error) return false
    return true
  })
  const direction = query.direction === 'asc' ? 1 : -1
  filtered.sort((a, b) => {
    if (query.sort === 'name') return a.name.localeCompare(b.name, undefined, { numeric: true }) * direction
    if (query.sort === 'launched') return ((a.lastLaunchAt ?? 0) - (b.lastLaunchAt ?? 0)) * direction
    return (a.createdAt - b.createdAt) * direction
  })
  const pageSize = Math.max(1, query.pageSize)
  const page = Math.max(1, query.page)
  const start = (page - 1) * pageSize
  return { rows: filtered.slice(start, start + pageSize), total: filtered.length }
}
