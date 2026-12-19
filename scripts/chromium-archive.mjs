import { execFile } from 'node:child_process'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, readdir, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'

const exec = promisify(execFile)

export async function unzipArchive(zipPath, destination) {
  await mkdir(destination, { recursive: true })
  if (process.platform === 'win32') {
    await exec('powershell.exe', [
      '-NoProfile',
      '-Command',
      `Expand-Archive -LiteralPath '${zipPath.replaceAll("'", "''")}' -DestinationPath '${destination.replaceAll("'", "''")}' -Force`
    ])
    return
  }
  await exec('unzip', ['-q', zipPath, '-d', destination])
}

/** Chrome for Testing zips contain one top folder. Move the app up to `root`. */
export async function hoistChrome(root, marker) {
  if (existsSync(join(root, marker))) return
  const entries = await readdir(root, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const nested = join(root, entry.name)
    if (!existsSync(join(nested, marker))) continue
    for (const child of await readdir(nested)) {
      await rename(join(nested, child), join(root, child))
    }
    await rm(nested, { recursive: true, force: true })
    return
  }
  throw new Error(`Chrome archive in ${root} has no ${marker}`)
}

export async function downloadChrome(platform, version, resourcesRoot = join('resources', 'chromium')) {
  const url = `https://storage.googleapis.com/chrome-for-testing-public/${version}/${platform}/chrome-${platform}.zip`
  const root = join(resourcesRoot, platform)
  const marker = platform.startsWith('mac') ? 'Google Chrome for Testing.app' : 'chrome.exe'
  await rm(root, { recursive: true, force: true })
  await mkdir(root, { recursive: true })
  const zipPath = join(tmpdir(), `silohaus-chrome-${platform}.zip`)
  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error(`Could not download ${url}: ${response.status}`)
  await pipeline(Readable.fromWeb(response.body), createWriteStream(zipPath))
  try {
    await unzipArchive(zipPath, root)
    await hoistChrome(root, marker)
  } finally {
    await rm(zipPath, { force: true })
  }
}
