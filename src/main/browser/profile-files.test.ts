import { mkdtempSync, readFileSync } from 'node:fs'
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

describe('profile leak preferences', () => {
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
})
