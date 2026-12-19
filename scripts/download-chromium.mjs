import { join } from 'node:path'
import versionFile from '../chromium-version.json' with { type: 'json' }
import { downloadChrome } from './chromium-archive.mjs'

const requested = process.argv.slice(2)
const platforms = requested.length ? requested : ['mac-arm64', 'mac-x64', 'win64']

for (const platform of platforms) {
  await downloadChrome(platform, versionFile.version, join('resources', 'chromium'))
  console.log(`Downloaded Chrome for Testing ${versionFile.version} for ${platform}`)
}
