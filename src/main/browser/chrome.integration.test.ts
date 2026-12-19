import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { generateFingerprint } from '../../shared/fingerprint/generate'
import { CdpClient } from './cdp'
import { launchChromium } from './launch'
import { locateBrowser } from './locate'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    } catch {
      // A Chrome child can keep the profile directory open after the parent exits.
    }
  }
})

const browser = locateBrowser({
  platform: process.platform,
  arch: process.arch,
  resourcesDir: join(process.cwd(), 'resources')
})

describe('chrome launch', () => {
  it.skipIf(!browser)('opens a window and applies the user agent over CDP', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'silohaus-chrome-'))
    dirs.push(dir)
    const fingerprint = generateFingerprint({ os: 'windows', seed: 'launch-check' })
    const handle = await launchChromium({
      binary: browser!.path,
      userDataDir: join(dir, 'profile'),
      lockFile: join(dir, 'lock.json'),
      fingerprint,
      proxyPort: null,
      extensionDir: join(process.cwd(), 'resources/fingerprint-extension'),
      extraSwitches: '--disable-dev-shm-usage',
      headless: true,
      sandbox: false,
      startUrl: 'about:blank'
    })
    const client = await CdpClient.connect(handle.wsEndpoint)
    try {
      const targets = (await client.send('Target.getTargets')) as { targetInfos: Array<{ targetId: string; type: string }> }
      const targetId = targets.targetInfos.find((target) => target.type === 'page')?.targetId
      expect(targetId).toBeTruthy()
      const attached = (await client.send('Target.attachToTarget', { targetId, flatten: true })) as { sessionId: string }
      await client.send('Runtime.enable', {}, attached.sessionId)
      await client.send('Emulation.setUserAgentOverride', { userAgent: fingerprint.userAgent }, attached.sessionId)
      const evaluated = (await client.send(
        'Runtime.evaluate',
        { expression: 'navigator.userAgent', returnByValue: true },
        attached.sessionId
      )) as { result: { value: string } }
      expect(evaluated.result.value).toBe(fingerprint.userAgent)
      expect(existsSync(join(dir, 'profile'))).toBe(true)
    } finally {
      client.close()
      await handle.stop(true)
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  })
})
