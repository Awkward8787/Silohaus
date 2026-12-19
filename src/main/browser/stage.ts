import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PageConfig } from '../../shared/fingerprint/check-page'

const FILES = ['manifest.json', 'engine.js', 'inject.js', 'check.js']

export function stageExtension(sourceDir: string, destDir: string, config: PageConfig): string {
  mkdirSync(destDir, { recursive: true })
  for (const file of FILES) cpSync(join(sourceDir, file), join(destDir, file))
  const json = JSON.stringify(config).replace(/</g, '\\u003c')
  writeFileSync(join(destDir, 'config.js'), `globalThis.__SILOHAUS_CONFIG = ${json};\n`)
  return destDir
}
