import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { FINGERPRINT_ENGINE_LABEL } from '../../shared/fingerprint/engine'

export interface LocateInput {
  platform: NodeJS.Platform
  arch: string
  resourcesDir: string
  configured?: string
  envPath?: string
  exists?: (path: string) => boolean
}

function bundledCandidates(input: LocateInput): string[] {
  const root = join(input.resourcesDir, 'chromium')
  if (input.platform === 'win32') return [join(root, 'win64', 'chrome.exe')]
  if (input.platform === 'darwin') {
    const mac = join(root, 'macos', 'Chromium.app', 'Contents', 'MacOS')
    return ['Chromium', 'chrome', 'ungoogled-chromium'].map((name) => join(mac, name))
  }
  const linux = join(root, 'linux64')
  return [join(linux, 'chrome'), join(linux, 'chromium')]
}

export function browserCandidates(input: LocateInput): string[] {
  return [input.configured ?? '', input.envPath ?? '', ...bundledCandidates(input)].filter(Boolean)
}

export function missingEngineMessage(configured?: string): string {
  if (configured) {
    return `The browser path in Settings was not found (${configured}). Silohaus will not open Google Chrome or Edge.`
  }
  return `${FINGERPRINT_ENGINE_LABEL} is not installed. Silohaus will not open Google Chrome or Edge. Download the patched browser, or set its path in Settings.`
}

export function locateBrowser(input: LocateInput): { path: string; source: 'configured' | 'bundled' } | null {
  const exists = input.exists ?? existsSync
  const bundled = new Set(bundledCandidates(input))
  for (const candidate of browserCandidates(input)) {
    if (!exists(candidate)) continue
    return { path: candidate, source: bundled.has(candidate) ? 'bundled' : 'configured' }
  }
  return null
}
