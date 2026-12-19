import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hoistChrome } from './chromium-archive.mjs'

describe('hoistChrome', () => {
  it('moves Chrome out of the archive’s top folder', async () => {
    const root = await mkdtemp(join(tmpdir(), 'chrome-'))
    await mkdir(join(root, 'chrome-win64'), { recursive: true })
    await writeFile(join(root, 'chrome-win64', 'chrome.exe'), 'binary')
    await hoistChrome(root, 'chrome.exe')
    expect(existsSync(join(root, 'chrome.exe'))).toBe(true)
  })
})
