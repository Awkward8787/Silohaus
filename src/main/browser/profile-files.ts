import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromeBookmarks } from '../../shared/bookmarks'
import type { BookmarkEntry, StorageToggles } from '../../shared/types'

export function writeProfileFiles(userDataDir: string, bookmarks: BookmarkEntry[], storage: StorageToggles) {
  const dir = join(userDataDir, 'Default')
  mkdirSync(dir, { recursive: true })
  const bookmarkFile = join(dir, 'Bookmarks')
  const existing = existsSync(bookmarkFile) ? readFileSync(bookmarkFile, 'utf8') : undefined
  writeFileSync(bookmarkFile, chromeBookmarks(bookmarks, existing))
  const prefFile = join(dir, 'Preferences')
  const prefs = existsSync(prefFile) ? (JSON.parse(readFileSync(prefFile, 'utf8')) as Record<string, unknown>) : {}
  const profile = (prefs.profile as Record<string, unknown> | undefined) ?? {}
  const values = (profile.default_content_setting_values as Record<string, unknown> | undefined) ?? {}
  values.cookies = storage.cookies ? 1 : 2
  profile.default_content_setting_values = values
  profile.password_manager_enabled = storage.passwords
  prefs.profile = profile
  writeFileSync(prefFile, JSON.stringify(prefs))
}
