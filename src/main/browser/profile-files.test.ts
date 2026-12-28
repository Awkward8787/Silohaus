import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyLeakPreferences, writeProfileFiles } from './profile-files'

const storage = {
  cookies: true,
  passwords: true,
  extensions: true,
  localStorage: true,
  history: true,
  bookmarks: true,
  serviceWorkers: true
}

describe('profile leak preferences and storage toggles', () => {
  it('turns off DoH, async DNS, and prefetch, and locks WebRTC when a proxy is used', () => {
    const prefs = applyLeakPreferences({ dns_over_https: { templates: '' } }, true)
    expect(prefs.dns_over_https).toEqual({ templates: '', mode: 'off' })
    expect(prefs.async_dns).toEqual({ enabled: false })
    expect(prefs.dns_prefetching).toEqual({ enabled: false })
    expect(prefs.webrtc).toEqual({ ip_handling_policy: 'disable_non_proxied_udp' })
    const dir = mkdtempSync(join(tmpdir(), 'silohaus-prefs-'))
    writeProfileFiles(dir, [], storage, true)
    const saved = JSON.parse(readFileSync(join(dir, 'Default', 'Preferences'), 'utf8')) as {
      webrtc: { ip_handling_policy: string }
      dns_over_https: { mode: string }
    }
    expect(saved.webrtc.ip_handling_policy).toBe('disable_non_proxied_udp')
    expect(saved.dns_over_https.mode).toBe('off')
  })

  it('applies all storage toggles including localStorage, history, passwords, serviceWorkers, and bookmarks', () => {
    const dir = mkdtempSync(join(tmpdir(), 'silohaus-storage-'))
    const def = join(dir, 'Default')
    mkdirSync(join(def, 'Local Storage'), { recursive: true })
    mkdirSync(join(def, 'Service Worker'), { recursive: true })
    writeFileSync(join(def, 'History'), 'sqlite-history')

    writeProfileFiles(
      dir,
      [{ name: 'Skipped', url: 'https://skip.example' }],
      {
        cookies: false,
        passwords: false,
        extensions: false,
        localStorage: false,
        history: false,
        bookmarks: false,
        serviceWorkers: false
      },
      false
    )

    expect(existsSync(join(def, 'Bookmarks'))).toBe(false)
    expect(existsSync(join(def, 'History'))).toBe(false)
    expect(existsSync(join(def, 'Local Storage'))).toBe(false)
    expect(existsSync(join(def, 'Service Worker'))).toBe(false)
    const prefs = JSON.parse(readFileSync(join(def, 'Preferences'), 'utf8')) as {
      profile: { password_manager_enabled: boolean; default_content_setting_values: { cookies: number; local_storage: number } }
      credentials_enable_service: boolean
      history: { saving_disabled: boolean }
    }
    expect(prefs.profile.default_content_setting_values.cookies).toBe(2)
    expect(prefs.profile.default_content_setting_values.local_storage).toBe(2)
    expect(prefs.profile.password_manager_enabled).toBe(false)
    expect(prefs.credentials_enable_service).toBe(false)
    expect(prefs.history.saving_disabled).toBe(true)
  })
})
