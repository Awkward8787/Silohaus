import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bufferHasFingerprintMarker, fileHasFingerprintMarker, locateBrowser } from './locate'

const marker = (path: string) => (path.endsWith('chrome') || path.endsWith('custom') ? Buffer.from('build fingerprint-platform switch') : null)

describe('locateBrowser', () => {
  it('uses a marked custom binary, then the bundled build, and never stock Chrome', () => {
    const found = locateBrowser({
      platform: 'darwin',
      arch: 'arm64',
      resourcesDir: '/app/resources',
      configured: '/custom/chrome',
      exists: (path) => path === '/custom/chrome' || path.startsWith('/Applications'),
      readFile: (path) => (path === '/custom/chrome' ? Buffer.from('fingerprint-platform') : Buffer.from('Google Chrome'))
    })
    expect(found).toEqual({ path: '/custom/chrome', source: 'configured' })
    const stock = locateBrowser({
      platform: 'darwin',
      arch: 'arm64',
      resourcesDir: '/app/resources',
      configured: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      exists: () => true,
      readFile: () => Buffer.from('Google Chrome')
    })
    expect(stock).toBeNull()
    const bundled = locateBrowser({
      platform: 'linux',
      arch: 'x64',
      resourcesDir: '/app/resources',
      exists: (path) => path === '/app/resources/chromium/linux64/chrome',
      readFile: marker
    })
    expect(bundled).toEqual({ path: '/app/resources/chromium/linux64/chrome', source: 'bundled' })
  })

  it('finds the fingerprint-platform marker in a binary, including UTF-16', () => {
    expect(bufferHasFingerprintMarker(Buffer.from('xx fingerprint-platform yy'))).toBe(true)
    expect(bufferHasFingerprintMarker(Buffer.from('fingerprint-platform', 'utf16le'))).toBe(true)
    expect(bufferHasFingerprintMarker(Buffer.from('Google Chrome'))).toBe(false)
    const dir = mkdtempSync(join(tmpdir(), 'silohaus-engine-'))
    const file = join(dir, 'chrome.dll')
    writeFileSync(file, Buffer.concat([Buffer.alloc(8, 1), Buffer.from('fingerprint-platform'), Buffer.alloc(8, 2)]))
    expect(fileHasFingerprintMarker(file)).toBe(true)
  })
})