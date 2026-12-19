import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderCheckConfigScript, renderCheckPage, type PageConfig } from '../../shared/fingerprint/check-page'

const FILES = ['manifest.json', 'engine.js', 'inject.js', 'check.js']

export function stageExtension(sourceDir: string, destDir: string, config: PageConfig): string {
  mkdirSync(destDir, { recursive: true })
  for (const file of FILES) cpSync(join(sourceDir, file), join(destDir, file))
  writeFileSync(join(destDir, 'config.js'), renderCheckConfigScript(config))
  writeFileSync(join(destDir, 'check.html'), renderCheckPage(config))
  return destDir
}
