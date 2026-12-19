import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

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
  const home = homedir()
  const bundled = bundledCandidates(input)
  const system =
    input.platform === 'darwin'
      ? [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          join(home, 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
        ]
      : input.platform === 'win32'
        ? [
            'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
            'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
          ]
        : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge']
  return [input.configured ?? '', input.envPath ?? '', ...bundled, ...system].filter(Boolean)
}

export function locateBrowser(input: LocateInput): { path: string; source: 'configured' | 'bundled' | 'system' } | null {
  const exists = input.exists ?? existsSync
  const bundled = new Set(bundledCandidates(input))
  const candidates = browserCandidates(input)
  for (const candidate of candidates) {
    if (!exists(candidate)) continue
    const source = candidate === input.configured ? 'configured' : bundled.has(candidate) ? 'bundled' : 'system'
    return { path: candidate, source }
  }
  return null
}
