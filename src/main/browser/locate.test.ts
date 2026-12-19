import { describe, expect, it } from 'vitest'
import { locateBrowser } from './locate'

describe('locateBrowser', () => {
  it('prefers the configured binary, then the bundled build, then Chrome', () => {
    const found = locateBrowser({
      platform: 'darwin',
      arch: 'arm64',
      resourcesDir: '/app/resources',
      configured: '/custom/chrome',
      exists: (path) => path === '/custom/chrome' || path.startsWith('/Applications')
    })
    expect(found).toEqual({ path: '/custom/chrome', source: 'configured' })
    const bundled = locateBrowser({
      platform: 'linux',
      arch: 'x64',
      resourcesDir: '/app/resources',
      exists: (path) => path === '/app/resources/chromium/linux64/chrome'
    })
    expect(bundled?.source).toBe('bundled')
    const system = locateBrowser({
      platform: 'win32',
      arch: 'x64',
      resourcesDir: '/app/resources',
      exists: (path) => path.endsWith('chrome.exe') && path.includes('Program Files')
    })
    expect(system?.path).toMatch(/Google\\Chrome/)
  })
})
