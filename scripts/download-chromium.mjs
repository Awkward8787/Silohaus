import { join } from 'node:path'
import versionFile from '../chromium-version.json' with { type: 'json' }
import { downloadChrome } from './chromium-archive.mjs'

const requested = process.argv.slice(2)
const platforms = requested.length ? requested : ['macos', 'win64']

for (const platform of platforms) {
  const hash = versionFile.sha256?.[platform]
  await downloadChrome(platform, versionFile.version, join('resources', 'chromium'), hash)
  console.log(`Downloaded fingerprint-chromium ${versionFile.version} for ${platform}`)
}
