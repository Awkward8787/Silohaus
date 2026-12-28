import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromeBookmarks } from '../../shared/bookmarks'
import type { BookmarkEntry, StorageToggles } from '../../shared/types'

export function applyLeakPreferences(prefs: Record<string, unknown>, proxied: boolean): Record<string, unknown> {
  const dnsOverHttps = { ...((prefs.dns_over_https as Record<string, unknown> | undefined) ?? {}), mode: 'off' }
  const prefetch = { ...((prefs.dns_prefetching as Record<string, unknown> | undefined) ?? {}), enabled: false }
  const asyncDns = { ...((prefs.async_dns as Record<string, unknown> | undefined) ?? {}), enabled: false }
  prefs.dns_over_https = dnsOverHttps
  prefs.dns_prefetching = prefetch
  prefs.async_dns = asyncDns
  if (proxied) {
    prefs.webrtc = { ...((prefs.webrtc as Record<string, unknown> | undefined) ?? {}), ip_handling_policy: 'disable_non_proxied_udp' }
  }
  return prefs
}

export function writeProfileFiles(userDataDir: string, bookmarks: BookmarkEntry[], storage: StorageToggles, proxied = false) {
  const dir = join(userDataDir, 'Default')
  mkdirSync(dir, { recursive: true })

  // Bookmarks toggle: merge profile bookmarks when enabled; preserve existing browser bookmarks.
  if (storage.bookmarks) {
    const bookmarkFile = join(dir, 'Bookmarks')
    const existing = existsSync(bookmarkFile) ? readFileSync(bookmarkFile, 'utf8') : undefined
    writeAtomic(bookmarkFile, chromeBookmarks(bookmarks, existing))
  }

  // History toggle: clear persisted history when disabled.
  if (!storage.history) {
    rmSync(join(dir, 'History'), { force: true })
    rmSync(join(dir, 'History-journal'), { force: true })
  }

  // LocalStorage toggle: clear persisted Local Storage when disabled.
  if (!storage.localStorage) {
    rmSync(join(dir, 'Local Storage'), { recursive: true, force: true })
  }

  // Service Workers toggle: clear persisted Service Worker storage when disabled.
  if (!storage.serviceWorkers) {
    rmSync(join(dir, 'Service Worker'), { recursive: true, force: true })
  }

  const prefFile = join(dir, 'Preferences')
  let prefs: Record<string, unknown> = {}
  if (existsSync(prefFile)) {
    try {
      prefs = JSON.parse(readFileSync(prefFile, 'utf8')) as Record<string, unknown>
    } catch {
      prefs = {}
    }
  }
  const profile = (prefs.profile as Record<string, unknown> | undefined) ?? {}
  const values = (profile.default_content_setting_values as Record<string, unknown> | undefined) ?? {}
  values.cookies = storage.cookies ? 1 : 2
  values.local_storage = storage.localStorage ? 1 : 2
  profile.default_content_setting_values = values
  profile.password_manager_enabled = storage.passwords
  prefs.profile = profile
  prefs.credentials_enable_service = storage.passwords
  prefs.history = { ...((prefs.history as Record<string, unknown> | undefined) ?? {}), saving_disabled: !storage.history }
  applyLeakPreferences(prefs, proxied)
  writeAtomic(prefFile, JSON.stringify(prefs))
}

function writeAtomic(file: string, contents: string) {
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, contents)
  renameSync(temporary, file)
}
