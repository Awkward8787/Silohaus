import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { type DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { BookmarkEntry, CheckResult, CookieRecord, Fingerprint, ParsedProxy, ProxyProtocol, ProxyRequirement, Settings, StorageToggles } from '../../shared/types'
import { DEFAULT_SETTINGS } from '../../shared/types'
import type { SecretBox } from '../secrets/box'

export interface Folder { id: string; name: string; createdAt: number }
export interface Tag { id: string; name: string; color: string; createdAt: number }
export interface ProxyRecord {
  id: string
  name: string
  protocol: ProxyProtocol
  host: string
  port: number
  username: string | null
  hasPassword: boolean
  changeIpUrl: string | null
  createdAt: number
  updatedAt: number
  usage: number
  check: CheckResult | null
}
export interface ExtensionRecord {
  id: string
  name: string
  source: 'unpacked' | 'store'
  path: string | null
  storeId: string | null
  createdAt: number
}
export interface TemplateBody {
  os?: Fingerprint['os']
  osVersion?: string
  proxyMode: 'none' | 'specific' | 'random'
  proxyId?: string
  proxyIds?: string[]
  tagIds: string[]
  folderId?: string | null
  startPages: string[]
  openCheck: boolean
  notes?: string
  bookmarks?: BookmarkEntry[]
  extensionIds?: string[]
  storage?: Partial<StorageToggles>
  fingerprint?: Partial<Fingerprint>
  requireProxy?: ProxyRequirement
  protectFromApi?: boolean
  launchSwitches?: string
}
export interface TemplateRecord {
  id: string
  name: string
  active: boolean
  body: TemplateBody
  createdAt: number
  updatedAt: number
}
export interface ProfileRecord {
  id: string
  name: string
  icon: string
  iconColor: string
  folderId: string | null
  notes: string
  proxyId: string | null
  templateId: string | null
  tagIds: string[]
  extensionIds: string[]
  startPages: string[]
  openCheck: boolean
  bookmarks: BookmarkEntry[]
  storage: StorageToggles
  fingerprint: Fingerprint
  passwordSet: boolean
  requireProxy: ProxyRequirement
  protectFromApi: boolean
  launchSwitches: string
  trashedAt: number | null
  createdAt: number
  updatedAt: number
  lastLaunchAt: number | null
  launchCount: number
  oneTime: boolean
  lastError: string | null
  cookieCount: number
}
export interface ProfileInput {
  name: string
  icon: string
  iconColor: string
  folderId: string | null
  notes: string
  proxyId: string | null
  templateId: string | null
  tagIds: string[]
  extensionIds: string[]
  startPages: string[]
  openCheck: boolean
  bookmarks: BookmarkEntry[]
  storage: StorageToggles
  fingerprint: Fingerprint
  requireProxy: ProxyRequirement
  protectFromApi: boolean
  launchSwitches: string
  oneTime?: boolean
}
export interface ProfileSummaryRow {
  id: string
  name: string
  notes: string
  folderId: string | null
  folderName: string | null
  tagNames: string[]
  proxyId: string | null
  passwordSet: boolean
  error: string | null
  createdAt: number
  lastLaunchAt: number | null
  launchCount: number
  os: string
  cookieCount: number
  trashedAt: number | null
  icon: string
  iconColor: string
}

type Row = Record<string, unknown>

const defaultStorage = (): StorageToggles => ({
  cookies: true,
  passwords: true,
  extensions: true,
  localStorage: true,
  history: true,
  bookmarks: true,
  serviceWorkers: true
})

export function createStore(db: DatabaseSync, secrets: SecretBox, now: () => number = Date.now) {
  const one = (sql: string, ...params: SQLInputValue[]) => db.prepare(sql).get(...params) as Row | undefined
  const all = (sql: string, ...params: SQLInputValue[]) => db.prepare(sql).all(...params) as Row[]
  const run = (sql: string, ...params: SQLInputValue[]) => db.prepare(sql).run(...params)

  function id(): string {
    return randomUUID()
  }

  function encrypt(value: string | null | undefined): string | null {
    if (!value) return null
    return secrets.encrypt(value)
  }

  function decrypt(value: unknown): string | null {
    if (typeof value !== 'string' || !value) return null
    return secrets.decrypt(value)
  }

  return {
    defaultStorage,
    createFolder(name: string): Folder {
      const clean = name.trim()
      if (!clean) throw new Error('Folder name is required')
      const row: Folder = { id: id(), name: clean, createdAt: now() }
      run('INSERT INTO folders (id, name, created_at) VALUES (?, ?, ?)', row.id, row.name, row.createdAt)
      return row
    },
    listFolders(): Folder[] {
      return all('SELECT * FROM folders ORDER BY name').map((row) => ({
        id: String(row.id),
        name: String(row.name),
        createdAt: Number(row.created_at)
      }))
    },
    createTag(name: string, color: string): Tag {
      const clean = name.trim()
      if (!clean) throw new Error('Tag name is required')
      const row: Tag = { id: id(), name: clean, color, createdAt: now() }
      run('INSERT INTO tags (id, name, color, created_at) VALUES (?, ?, ?, ?)', row.id, row.name, row.color, row.createdAt)
      return row
    },
    listTags(): Tag[] {
      return all('SELECT * FROM tags ORDER BY name').map((row) => ({
        id: String(row.id),
        name: String(row.name),
        color: String(row.color),
        createdAt: Number(row.created_at)
      }))
    },
    deleteTag(tagId: string) {
      run('DELETE FROM tags WHERE id = ?', tagId)
    },
    createProxy(input: { name: string; parsed: ParsedProxy; changeIpUrl?: string }): ProxyRecord {
      const stamp = now()
      const recordId = id()
      run(
        `INSERT INTO proxies (id, name, protocol, host, port, username, password_enc, change_ip_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        recordId,
        input.name.trim() || `${input.parsed.host}:${input.parsed.port}`,
        input.parsed.protocol,
        input.parsed.host,
        input.parsed.port,
        input.parsed.username ?? null,
        encrypt(input.parsed.password),
        input.changeIpUrl?.trim() || null,
        stamp,
        stamp
      )
      return this.getProxy(recordId)!
    },
    updateProxy(proxyId: string, input: { name: string; parsed: ParsedProxy; changeIpUrl?: string; keepPassword?: boolean }) {
      const current = one('SELECT password_enc FROM proxies WHERE id = ?', proxyId)
      if (!current) throw new Error('Proxy not found')
      const password = input.keepPassword ? (current.password_enc as string | null) : encrypt(input.parsed.password)
      run(
        `UPDATE proxies SET name = ?, protocol = ?, host = ?, port = ?, username = ?, password_enc = ?, change_ip_url = ?, updated_at = ? WHERE id = ?`,
        input.name.trim(),
        input.parsed.protocol,
        input.parsed.host,
        input.parsed.port,
        input.parsed.username ?? null,
        password,
        input.changeIpUrl?.trim() || null,
        now(),
        proxyId
      )
    },
    deleteProxies(ids: string[]) {
      for (const proxyId of ids) run('DELETE FROM proxies WHERE id = ?', proxyId)
    },
    getProxy(proxyId: string): ProxyRecord | null {
      const row = one('SELECT * FROM proxies WHERE id = ?', proxyId)
      return row ? mapProxy(row, usageOf(proxyId), latestCheck(proxyId)) : null
    },
    proxySecrets(proxyId: string): ParsedProxy | null {
      const row = one('SELECT * FROM proxies WHERE id = ?', proxyId)
      if (!row) return null
      const parsed: ParsedProxy = {
        protocol: row.protocol as ProxyProtocol,
        host: String(row.host),
        port: Number(row.port)
      }
      if (typeof row.username === 'string' && row.username) {
        parsed.username = row.username
        parsed.password = decrypt(row.password_enc) ?? ''
      }
      return parsed
    },
    listProxies(): ProxyRecord[] {
      return all('SELECT * FROM proxies ORDER BY name').map((row) => mapProxy(row, usageOf(String(row.id)), latestCheck(String(row.id))))
    },
    saveCheck(proxyId: string, result: CheckResult) {
      run(
        `INSERT INTO proxy_checks (
          id, proxy_id, checked_at, ok, exit_ip, country, region, city, isp, asn, timezone,
          latitude, longitude, latency_ms, protocol, failure_reason, failure_detail, matches_direct, endpoint
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id(),
        proxyId,
        result.checkedAt,
        result.ok ? 1 : 0,
        result.exitIp,
        result.country,
        result.region,
        result.city,
        result.isp,
        result.asn,
        result.timezone,
        result.latitude,
        result.longitude,
        result.latencyMs,
        result.protocol,
        result.failureReason,
        result.failureDetail,
        result.matchesDirect === null ? null : result.matchesDirect ? 1 : 0,
        result.endpoint
      )
    },
    createExtension(input: { name: string; source: 'unpacked' | 'store'; path?: string; storeId?: string }): ExtensionRecord {
      const row: ExtensionRecord = {
        id: id(),
        name: input.name.trim(),
        source: input.source,
        path: input.path ?? null,
        storeId: input.storeId ?? null,
        createdAt: now()
      }
      if (!row.name) throw new Error('Extension name is required')
      run(
        'INSERT INTO extensions (id, name, source, path, store_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        row.id,
        row.name,
        row.source,
        row.path,
        row.storeId,
        row.createdAt
      )
      return row
    },
    listExtensions(): ExtensionRecord[] {
      return all('SELECT * FROM extensions ORDER BY name').map(mapExtension)
    },
    deleteExtension(extensionId: string) {
      run('DELETE FROM extensions WHERE id = ?', extensionId)
    },
    createTemplate(input: { name: string; body: TemplateBody; active?: boolean }): TemplateRecord {
      const stamp = now()
      const record: TemplateRecord = { id: id(), name: input.name.trim(), active: Boolean(input.active), body: input.body, createdAt: stamp, updatedAt: stamp }
      if (!record.name) throw new Error('Template name is required')
      if (record.active) run('UPDATE templates SET active = 0')
      run(
        'INSERT INTO templates (id, name, active, body_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        record.id,
        record.name,
        record.active ? 1 : 0,
        JSON.stringify(record.body),
        stamp,
        stamp
      )
      return record
    },
    updateTemplate(templateId: string, input: { name: string; body: TemplateBody; active: boolean }) {
      if (input.active) run('UPDATE templates SET active = 0')
      run(
        'UPDATE templates SET name = ?, active = ?, body_json = ?, updated_at = ? WHERE id = ?',
        input.name.trim(),
        input.active ? 1 : 0,
        JSON.stringify(input.body),
        now(),
        templateId
      )
    },
    deleteTemplate(templateId: string) {
      run('DELETE FROM templates WHERE id = ?', templateId)
    },
    listTemplates(): TemplateRecord[] {
      return all('SELECT * FROM templates ORDER BY name').map((row) => ({
        id: String(row.id),
        name: String(row.name),
        active: Boolean(row.active),
        body: JSON.parse(String(row.body_json)) as TemplateBody,
        createdAt: Number(row.created_at),
        updatedAt: Number(row.updated_at)
      }))
    },
    activeTemplate(): TemplateRecord | null {
      return this.listTemplates().find((item) => item.active) ?? null
    },
    createProfile(input: ProfileInput): ProfileRecord {
      assertProfile(input)
      const stamp = now()
      const profileId = id()
      return transaction(() => {
        writeProfile(profileId, input, stamp, stamp, false)
        replaceLinks(profileId, input.tagIds, input.extensionIds)
        return this.getProfile(profileId)!
      })
    },
    updateProfile(profileId: string, input: ProfileInput): ProfileRecord {
      const current = this.getProfile(profileId)
      if (!current) throw new Error('Profile not found')
      if (input.fingerprint.os !== current.fingerprint.os || input.fingerprint.osVersion !== current.fingerprint.osVersion) {
        throw new Error('OS is fixed after the profile is created')
      }
      assertProfile(input)
      return transaction(() => {
        writeProfile(profileId, input, current.createdAt, now(), true)
        replaceLinks(profileId, input.tagIds, input.extensionIds)
        return this.getProfile(profileId)!
      })
    },
    getProfile(profileId: string): ProfileRecord | null {
      const row = one('SELECT * FROM profiles WHERE id = ?', profileId)
      if (!row) return null
      return mapProfile(row, linkIds(profileId, 'profile_tags', 'tag_id'), linkIds(profileId, 'profile_extensions', 'extension_id'))
    },
    listSummaries(trashed: boolean): ProfileSummaryRow[] {
      const rows = all(
        `SELECT p.*, f.name AS folder_name
         FROM profiles p LEFT JOIN folders f ON f.id = p.folder_id
         WHERE ${trashed ? 'p.trashed_at IS NOT NULL' : 'p.trashed_at IS NULL'}
         ORDER BY p.created_at DESC`
      )
      return rows.map((row) => ({
        id: String(row.id),
        name: String(row.name),
        notes: String(row.notes),
        folderId: (row.folder_id as string | null) ?? null,
        folderName: (row.folder_name as string | null) ?? null,
        tagNames: all(
          `SELECT t.name FROM tags t JOIN profile_tags pt ON pt.tag_id = t.id WHERE pt.profile_id = ? ORDER BY t.name`,
          String(row.id)
        ).map((tag) => String(tag.name)),
        proxyId: (row.proxy_id as string | null) ?? null,
        passwordSet: Boolean(row.password_enc),
        error: (row.last_error as string | null) ?? null,
        createdAt: Number(row.created_at),
        lastLaunchAt: (row.last_launch_at as number | null) ?? null,
        launchCount: Number(row.launch_count),
        os: (JSON.parse(String(row.fingerprint_json)) as Fingerprint).os,
        cookieCount: Number(row.cookie_count),
        trashedAt: (row.trashed_at as number | null) ?? null,
        icon: String(row.icon),
        iconColor: String(row.icon_color)
      }))
    },
    trash(ids: string[]) {
      const stamp = now()
      for (const profileId of ids) run('UPDATE profiles SET trashed_at = ?, updated_at = ? WHERE id = ? AND trashed_at IS NULL', stamp, stamp, profileId)
    },
    restore(ids: string[]) {
      for (const profileId of ids) run('UPDATE profiles SET trashed_at = NULL, updated_at = ? WHERE id = ?', now(), profileId)
    },
    purgeTrash(retentionMs: number): string[] {
      const cutoff = now() - retentionMs
      const doomed = all('SELECT id FROM profiles WHERE trashed_at IS NOT NULL AND trashed_at <= ?', cutoff).map((row) => String(row.id))
      for (const profileId of doomed) run('DELETE FROM profiles WHERE id = ?', profileId)
      return doomed
    },
    setPassword(profileId: string, password: string | null) {
      run('UPDATE profiles SET password_enc = ?, updated_at = ? WHERE id = ?', encrypt(password), now(), profileId)
    },
    checkPassword(profileId: string, password: string): boolean {
      const row = one('SELECT password_enc FROM profiles WHERE id = ?', profileId)
      const stored = decrypt(row?.password_enc)
      if (stored === null) return password.length === 0
      const a = Buffer.from(stored)
      const b = Buffer.from(password)
      return a.length === b.length && timingSafeEqual(a, b)
    },
    importCookies(profileId: string, cookies: CookieRecord[]) {
      run(
        'UPDATE profiles SET cookies_enc = ?, cookie_count = ?, updated_at = ? WHERE id = ?',
        secrets.encrypt(JSON.stringify(cookies)),
        cookies.length,
        now(),
        profileId
      )
    },
    exportCookies(profileId: string): CookieRecord[] {
      const row = one('SELECT cookies_enc FROM profiles WHERE id = ?', profileId)
      const raw = decrypt(row?.cookies_enc)
      return raw ? (JSON.parse(raw) as CookieRecord[]) : []
    },
    markLaunch(profileId: string, error: string | null) {
      run(
        'UPDATE profiles SET last_launch_at = ?, launch_count = launch_count + 1, last_error = ?, updated_at = ? WHERE id = ?',
        now(),
        error,
        now(),
        profileId
      )
    },
    setError(profileId: string, error: string | null) {
      run('UPDATE profiles SET last_error = ? WHERE id = ?', error, profileId)
    },
    bulk(ids: string[], patch: { addTagIds?: string[]; removeTagIds?: string[]; folderId?: string | null; proxyId?: string | null }) {
      for (const profileId of ids) {
        if (patch.folderId !== undefined) run('UPDATE profiles SET folder_id = ? WHERE id = ?', patch.folderId, profileId)
        if (patch.proxyId !== undefined) run('UPDATE profiles SET proxy_id = ? WHERE id = ?', patch.proxyId, profileId)
        for (const tagId of patch.addTagIds ?? []) {
          run('INSERT OR IGNORE INTO profile_tags (profile_id, tag_id) VALUES (?, ?)', profileId, tagId)
        }
        for (const tagId of patch.removeTagIds ?? []) {
          run('DELETE FROM profile_tags WHERE profile_id = ? AND tag_id = ?', profileId, tagId)
        }
      }
    },
    getSettings(): Settings {
      const rows = all('SELECT key, value FROM settings')
      const stored: Record<string, unknown> = {}
      for (const row of rows) stored[String(row.key)] = JSON.parse(String(row.value))
      return { ...DEFAULT_SETTINGS, ...stored, columnWidths: { ...DEFAULT_SETTINGS.columnWidths, ...(stored.columnWidths as object | undefined) } } as Settings
    },
    updateSettings(patch: Partial<Settings>): Settings {
      const next = { ...this.getSettings(), ...patch }
      for (const [key, value] of Object.entries(next)) {
        run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value))
      }
      return next
    },
    ensureToken(): string {
      const settings = this.getSettings()
      if (settings.apiToken) return settings.apiToken
      const token = randomBytes(32).toString('hex')
      this.updateSettings({ apiToken: token })
      return token
    }
  }

  function transaction<T>(work: () => T): T {
    db.exec('BEGIN')
    try {
      const value = work()
      db.exec('COMMIT')
      return value
    } catch (error) {
      try {
        db.exec('ROLLBACK')
      } catch {
        /* The transaction was already closed. */
      }
      throw error
    }
  }

  function usageOf(proxyId: string): number {
    const row = one('SELECT count(*) AS c FROM profiles WHERE proxy_id = ? AND trashed_at IS NULL', proxyId)
    return Number(row?.c ?? 0)
  }

  function latestCheck(proxyId: string): CheckResult | null {
    const row = one('SELECT * FROM proxy_checks WHERE proxy_id = ? ORDER BY checked_at DESC LIMIT 1', proxyId)
    if (!row) return null
    return {
      ok: Boolean(row.ok),
      checkedAt: Number(row.checked_at),
      exitIp: (row.exit_ip as string | null) ?? null,
      country: (row.country as string | null) ?? null,
      region: (row.region as string | null) ?? null,
      city: (row.city as string | null) ?? null,
      isp: (row.isp as string | null) ?? null,
      asn: (row.asn as string | null) ?? null,
      timezone: (row.timezone as string | null) ?? null,
      latitude: (row.latitude as number | null) ?? null,
      longitude: (row.longitude as number | null) ?? null,
      latencyMs: (row.latency_ms as number | null) ?? null,
      protocol: row.protocol as ProxyProtocol,
      failureReason: (row.failure_reason as CheckResult['failureReason']) ?? null,
      failureDetail: (row.failure_detail as string | null) ?? null,
      matchesDirect: row.matches_direct === null || row.matches_direct === undefined ? null : Boolean(row.matches_direct),
      endpoint: (row.endpoint as string | null) ?? null,
      dns: null
    }
  }

  function linkIds(profileId: string, table: string, column: string): string[] {
    return all(`SELECT ${column} AS id FROM ${table} WHERE profile_id = ?`, profileId).map((row) => String(row.id))
  }

  function replaceLinks(profileId: string, tagIds: string[], extensionIds: string[]) {
    run('DELETE FROM profile_tags WHERE profile_id = ?', profileId)
    run('DELETE FROM profile_extensions WHERE profile_id = ?', profileId)
    for (const tagId of tagIds) run('INSERT INTO profile_tags (profile_id, tag_id) VALUES (?, ?)', profileId, tagId)
    for (const extensionId of extensionIds) {
      run('INSERT INTO profile_extensions (profile_id, extension_id) VALUES (?, ?)', profileId, extensionId)
    }
  }

  function writeProfile(profileId: string, input: ProfileInput, createdAt: number, updatedAt: number, updating: boolean) {
    const fields = [
      input.name.trim(),
      input.icon,
      input.iconColor,
      input.folderId,
      input.notes,
      input.proxyId,
      input.templateId,
      JSON.stringify(input.startPages.slice(0, 20)),
      input.openCheck ? 1 : 0,
      JSON.stringify(input.bookmarks.slice(0, 100)),
      JSON.stringify(input.storage),
      JSON.stringify(input.fingerprint),
      input.requireProxy,
      input.protectFromApi ? 1 : 0,
      input.launchSwitches,
      input.oneTime ? 1 : 0,
      updatedAt
    ]
    if (updating) {
      run(
        `UPDATE profiles SET name=?, icon=?, icon_color=?, folder_id=?, notes=?, proxy_id=?, template_id=?, start_pages=?, open_check=?,
         bookmarks=?, storage_json=?, fingerprint_json=?, require_proxy=?, protect_from_api=?, launch_switches=?, one_time=?, updated_at=?
         WHERE id=?`,
        ...fields,
        profileId
      )
    } else {
      run(
        `INSERT INTO profiles (
          name, icon, icon_color, folder_id, notes, proxy_id, template_id, start_pages, open_check, bookmarks, storage_json,
          fingerprint_json, require_proxy, protect_from_api, launch_switches, one_time, updated_at, id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ...fields,
        profileId,
        createdAt
      )
    }
  }
}

function assertProfile(input: ProfileInput) {
  const name = input.name.trim()
  if (!name || name.length > 120) throw new Error('Profile name is required and must be 120 characters or fewer')
  const { videoIn, audioIn, audioOut } = input.fingerprint
  if ([videoIn, audioIn, audioOut].some((count) => count < 0 || count > 5)) {
    throw new Error('Media device counts must be from 0 to 5')
  }
}

function mapProxy(row: Row, usage: number, check: CheckResult | null): ProxyRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    protocol: row.protocol as ProxyProtocol,
    host: String(row.host),
    port: Number(row.port),
    username: (row.username as string | null) ?? null,
    hasPassword: Boolean(row.password_enc),
    changeIpUrl: (row.change_ip_url as string | null) ?? null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    usage,
    check
  }
}

function mapExtension(row: Row): ExtensionRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    source: row.source as 'unpacked' | 'store',
    path: (row.path as string | null) ?? null,
    storeId: (row.store_id as string | null) ?? null,
    createdAt: Number(row.created_at)
  }
}

function mapProfile(row: Row, tagIds: string[], extensionIds: string[]): ProfileRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    icon: String(row.icon),
    iconColor: String(row.icon_color),
    folderId: (row.folder_id as string | null) ?? null,
    notes: String(row.notes ?? ''),
    proxyId: (row.proxy_id as string | null) ?? null,
    templateId: (row.template_id as string | null) ?? null,
    tagIds,
    extensionIds,
    startPages: JSON.parse(String(row.start_pages)) as string[],
    openCheck: Boolean(row.open_check),
    bookmarks: JSON.parse(String(row.bookmarks)) as BookmarkEntry[],
    storage: JSON.parse(String(row.storage_json)) as StorageToggles,
    fingerprint: JSON.parse(String(row.fingerprint_json)) as Fingerprint,
    passwordSet: Boolean(row.password_enc),
    requireProxy: row.require_proxy as ProxyRequirement,
    protectFromApi: Boolean(row.protect_from_api),
    launchSwitches: String(row.launch_switches ?? ''),
    trashedAt: (row.trashed_at as number | null) ?? null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    lastLaunchAt: (row.last_launch_at as number | null) ?? null,
    launchCount: Number(row.launch_count),
    oneTime: Boolean(row.one_time),
    lastError: (row.last_error as string | null) ?? null,
    cookieCount: Number(row.cookie_count)
  }
}
