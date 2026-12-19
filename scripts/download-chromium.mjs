import { createWriteStream } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import versionFile from '../chromium-version.json' with { type: 'json' }

const exec = promisify(execFile)
const version = versionFile.version
const requested = process.argv.slice(2)
const platforms = requested.length ? requested : ['mac-arm64', 'mac-x64', 'win64']

for (const platform of platforms) {
  const url = `https://storage.googleapis.com/chrome-for-testing-public/${version}/${platform}/chrome-${platform}.zip`
  const root = join('resources', 'chromium', platform)
  await rm(root, { recursive: true, force: true })
  await mkdir(root, { recursive: true })
  const zipPath = join(root, 'chrome.zip')
  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error(`Could not download ${url}: ${response.status}`)
  await pipeline(Readable.fromWeb(response.body), createWriteStream(zipPath))
  await exec('unzip', ['-q', zipPath, '-d', root])
  await rm(zipPath, { force: true })
  console.log(`Downloaded Chrome for Testing ${version} for ${platform}`)
}
