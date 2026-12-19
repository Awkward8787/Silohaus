import { closeSync, existsSync, openSync, readSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { FINGERPRINT_ENGINE_LABEL } from '../../shared/fingerprint/engine'

export const FINGERPRINT_MARKER = 'fingerprint-platform'

export interface LocateInput {
  platform: NodeJS.Platform
  arch: string
  resourcesDir: string
  configured?: string
  envPath?: string
  exists?: (path: string) => boolean
  readFile?: (path: string) => Buffer | null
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

export function engineFiles(binary: string): string[] {
  const dir = dirname(binary)
  return [
    binary,
    join(dir, 'chrome.dll'),
    join(dir, '..', 'Frameworks', 'Chromium Framework.framework', 'Chromium Framework'),
    join(dir, '..', 'Frameworks', 'Chromium Framework.framework', 'Versions', 'Current', 'Chromium Framework')
  ]
}

export function bufferHasFingerprintMarker(data: Buffer): boolean {
  return data.includes(FINGERPRINT_MARKER) || data.includes(Buffer.from(FINGERPRINT_MARKER, 'utf16le'))
}

export function fileHasFingerprintMarker(path: string): boolean {
  const marker = Buffer.from(FINGERPRINT_MARKER)
  const marker16 = Buffer.from(FINGERPRINT_MARKER, 'utf16le')
  const overlap = marker16.length
  let fd: number
  try {
    fd = openSync(path, 'r')
  } catch {
    return false
  }
  const chunk = Buffer.alloc(1024 * 1024)
  let previous = Buffer.alloc(0)
  try {
    let read = 0
    while ((read = readSync(fd, chunk, 0, chunk.length, null)) > 0) {
      const window = Buffer.concat([previous, chunk.subarray(0, read)])
      if (window.includes(marker) || window.includes(marker16)) return true
      previous = window.subarray(Math.max(0, window.length - overlap))
    }
  } finally {
    closeSync(fd)
  }
  return false
}

export function isFingerprintEngine(binary: string, readFile?: (path: string) => Buffer | null): boolean {
  for (const file of engineFiles(binary)) {
    if (readFile) {
      const data = readFile(file)
      if (data && bufferHasFingerprintMarker(data)) return true
      continue
    }
    if (fileHasFingerprintMarker(file)) return true
  }
  return false
}

export function missingEngineMessage(configured?: string, unpatched = false): string {
  if (unpatched && configured) {
    return `${configured} is not fingerprint-chromium. Silohaus will not open Google Chrome or Edge, because those builds ignore the fingerprint switches.`
  }
  if (configured) {
    return `The browser path in Settings was not found (${configured}). Silohaus will not open Google Chrome or Edge.`
  }
  return `${FINGERPRINT_ENGINE_LABEL} is not installed. Silohaus will not open Google Chrome or Edge. Download the patched browser, or set its path in Settings.`
}

/** An explicit path that exists but is not the patched engine. Stock Chrome and Edge stop here. */
export function engineBlock(input: LocateInput): string | null {
  const exists = input.exists ?? existsSync
  for (const candidate of [input.configured, input.envPath]) {
    if (!candidate || !exists(candidate)) continue
    if (!isFingerprintEngine(candidate, input.readFile)) return candidate
  }
  return null
}

export function locateBrowser(input: LocateInput): { path: string; source: 'configured' | 'bundled' } | null {
  if (engineBlock(input)) return null
  const exists = input.exists ?? existsSync
  const bundled = new Set(bundledCandidates(input))
  for (const candidate of browserCandidates(input)) {
    if (!exists(candidate) || !isFingerprintEngine(candidate, input.readFile)) continue
    return { path: candidate, source: bundled.has(candidate) ? 'bundled' : 'configured' }
  }
  return null
}
