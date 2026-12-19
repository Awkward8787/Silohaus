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

export function browserCandidates(input: LocateInput): string[] {
  const home = homedir()
  const bundled =
    input.platform === 'win32'
      ? join(input.resourcesDir, 'chromium', 'win64', 'chrome.exe')
      : input.platform === 'darwin'
        ? join(
            input.resourcesDir,
            'chromium',
            input.arch === 'arm64' ? 'mac-arm64' : 'mac-x64',
            'Google Chrome for Testing.app',
            'Contents',
            'MacOS',
            'Google Chrome for Testing'
          )
        : join(input.resourcesDir, 'chromium', 'linux64', 'chrome')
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
  return [input.configured ?? '', input.envPath ?? '', bundled, ...system].filter(Boolean)
}

export function locateBrowser(input: LocateInput): { path: string; source: 'configured' | 'bundled' | 'system' } | null {
  const exists = input.exists ?? existsSync
  const candidates = browserCandidates(input)
  for (const candidate of candidates) {
    if (!exists(candidate)) continue
    const source = candidate === input.configured ? 'configured' : candidate.includes(`${join('chromium', '')}`) || candidate.includes('chromium/') || candidate.includes('chromium\\') ? 'bundled' : 'system'
    return { path: candidate, source }
  }
  return null
}
