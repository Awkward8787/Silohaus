import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { inflateRawSync } from 'node:zlib'

const exec = promisify(execFile)

export async function unzipArchive(zipPath, destination) {
  const data = await readFile(zipPath)
  await mkdir(destination, { recursive: true })
  let offset = 0
  while (offset + 30 <= data.length) {
    const signature = data.readUInt32LE(offset)
    if (signature === 0x02014b50 || signature === 0x06054b50) break
    if (signature !== 0x04034b50) throw new Error(`Zip header at ${offset} is not a file entry`)
    const flags = data.readUInt16LE(offset + 6)
    const method = data.readUInt16LE(offset + 8)
    const compressedSize = data.readUInt32LE(offset + 18)
    const nameLength = data.readUInt16LE(offset + 26)
    const extraLength = data.readUInt16LE(offset + 28)
    const nameStart = offset + 30
    const name = data.subarray(nameStart, nameStart + nameLength).toString('utf8').replaceAll('\\', '/')
    const dataStart = nameStart + nameLength + extraLength
    if (flags & 0x8) throw new Error(`Zip entry ${name} defers its size`)
    const compressed = data.subarray(dataStart, dataStart + compressedSize)
    offset = dataStart + compressedSize
    if (!name || name.endsWith('/')) continue
    const bytes = method === 0 ? compressed : method === 8 ? inflateRawSync(compressed) : null
    if (!bytes) throw new Error(`Zip entry ${name} uses compression method ${method}`)
    const target = safeZipPath(destination, name)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, bytes)
  }
}

function safeZipPath(root, name) {
  const parts = name.split('/').filter((part) => part && part !== '.' && part !== '..')
  return join(root, ...parts)
}

/** Release archives contain one top folder. Move the browser up to `root`. */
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
  const found = await readdir(root)
  throw new Error(`Chrome archive in ${root} has no ${marker}. Found: ${found.join(', ') || '(empty)'}`)
}

const RELEASE = 'https://github.com/adryfish/fingerprint-chromium/releases/download'

export function sha256Of(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

export function assertSha256(bytes, expected, label) {
  const hash = sha256Of(bytes)
  if (!expected || hash !== expected) {
    throw new Error(`SHA-256 mismatch for ${label}. Expected ${expected || '(missing)'}, got ${hash}`)
  }
}

export async function writeIntegrityReceipt(root, { version, platform, archiveSha256, binaryPath }) {
  const binarySha256 = sha256Of(await readFile(binaryPath))
  const binaryRelativePath = relative(root, binaryPath).replaceAll('\\', '/')
  const receipt = { version, platform, archiveSha256, binaryRelativePath, binarySha256 }
  await writeFile(join(root, 'integrity.json'), JSON.stringify(receipt, null, 2))
  return receipt
}

export async function downloadChrome(platform, version, resourcesRoot = join('resources', 'chromium'), expectedSha256) {
  if (!expectedSha256) throw new Error(`No SHA-256 is pinned for ${platform}`)
  if (platform === 'macos') return downloadMacDmg(version, resourcesRoot, expectedSha256)
  if (platform === 'linux64') return downloadLinux(version, resourcesRoot, expectedSha256)
  if (platform !== 'win64') throw new Error(`Unknown fingerprint-chromium platform ${platform}`)
  const root = join(resourcesRoot, 'win64')
  const url = `${RELEASE}/${version}/ungoogled-chromium_${version}-1.1_windows_x64.zip`
  await downloadZip(url, root, 'chrome.exe', expectedSha256, version)
}

async function downloadZip(url, root, marker, expectedSha256, version) {
  await rm(root, { recursive: true, force: true })
  await mkdir(root, { recursive: true })
  const zipPath = join(tmpdir(), `silohaus-${marker}.zip`)
  await saveUrl(url, zipPath, expectedSha256, marker)
  try {
    await unzipArchive(zipPath, root)
    await hoistChrome(root, marker)
    await writeIntegrityReceipt(root, {
      version,
      platform: 'win64',
      archiveSha256: expectedSha256,
      binaryPath: join(root, marker)
    })
  } finally {
    await rm(zipPath, { force: true })
  }
}

async function downloadLinux(version, resourcesRoot, expectedSha256) {
  const root = join(resourcesRoot, 'linux64')
  const url = `${RELEASE}/${version}/ungoogled-chromium-${version}-1-x86_64_linux.tar.xz`
  await rm(root, { recursive: true, force: true })
  await mkdir(root, { recursive: true })
  const archive = join(tmpdir(), `silohaus-linux-${version}.tar.xz`)
  await saveUrl(url, archive, expectedSha256, 'linux64')
  try {
    await exec('tar', ['-xJf', archive, '-C', root])
    if (!existsSync(join(root, 'chrome')) && !existsSync(join(root, 'chromium'))) {
      try {
        await hoistChrome(root, 'chrome')
      } catch {
        await hoistChrome(root, 'chromium')
      }
    }
    const binaryPath = existsSync(join(root, 'chrome')) ? join(root, 'chrome') : join(root, 'chromium')
    await writeIntegrityReceipt(root, {
      version,
      platform: 'linux64',
      archiveSha256: expectedSha256,
      binaryPath
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'extract failed'
    throw new Error(`Could not unpack the Linux fingerprint-chromium archive. ${message}`)
  } finally {
    await rm(archive, { force: true })
  }
}

async function downloadMacDmg(version, resourcesRoot, expectedSha256) {
  if (process.platform !== 'darwin') {
    throw new Error('The macOS fingerprint-chromium package is a DMG. Run this download on macOS.')
  }
  const root = join(resourcesRoot, 'macos')
  await rm(root, { recursive: true, force: true })
  await mkdir(root, { recursive: true })
  const dmg = join(tmpdir(), `silohaus-${version}.dmg`)
  const mount = join(tmpdir(), `silohaus-mnt-${process.pid}`)
  await mkdir(mount, { recursive: true })
  await saveUrl(`${RELEASE}/${version}/ungoogled-chromium_${version}-1.1_macos.dmg`, dmg, expectedSha256, 'macos')
  await exec('hdiutil', ['attach', dmg, '-nobrowse', '-readonly', '-mountpoint', mount])
  try {
    const app = await findChromiumApp(mount)
    await exec('cp', ['-R', app, join(root, 'Chromium.app')])
    const binary = ['Chromium', 'chrome', 'ungoogled-chromium']
      .map((name) => join(root, 'Chromium.app', 'Contents', 'MacOS', name))
      .find((path) => existsSync(path))
    if (!binary) throw new Error('Chromium.app has no executable in Contents/MacOS')
    const { stdout } = await exec('file', [binary])
    const text = String(stdout)
    const arm = /arm64/.test(text)
    const intel = /x86_64/.test(text)
    const arch = arm && intel ? 'universal' : arm ? 'arm64' : intel ? 'x86_64' : 'unknown'
    await writeFile(join(root, 'arch.txt'), `${arch}\n${text}`)
    if (arch === 'unknown') throw new Error(`Unrecognized Chromium binary: ${text}`)
    await writeIntegrityReceipt(root, {
      version,
      platform: 'macos',
      archiveSha256: expectedSha256,
      binaryPath: binary
    })
  } finally {
    await exec('hdiutil', ['detach', mount]).catch(() => exec('hdiutil', ['detach', '-force', mount]))
    await rm(dmg, { force: true })
    await rm(mount, { recursive: true, force: true })
  }
}

async function findChromiumApp(mount) {
  const queue = [mount]
  while (queue.length) {
    const dir = queue.shift()
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.name === 'Chromium.app') return path
      if (entry.isDirectory() && dir.split('/').length - mount.split('/').length < 3) queue.push(path)
    }
  }
  throw new Error('The DMG does not contain Chromium.app')
}

async function saveUrl(url, destination, expectedSha256, label) {
  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error(`Could not download ${url}: ${response.status}`)
  await pipeline(Readable.fromWeb(response.body), createWriteStream(destination))
  assertSha256(await readFile(destination), expectedSha256, label)
}
