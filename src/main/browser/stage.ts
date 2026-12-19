import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderCheckPage, type PageConfig } from '../../shared/fingerprint/check-page'

const FILES = ['manifest.json', 'engine.js', 'inject.js', 'check.js']

export function stageExtension(sourceDir: string, destDir: string, config: PageConfig): string {
  mkdirSync(destDir, { recursive: true })
  for (const file of FILES) cpSync(join(sourceDir, file), join(destDir, file))
  const json = JSON.stringify(config).replace(/</g, '\\u003c')
  writeFileSync(join(destDir, 'config.js'), `globalThis.__SILOHAUS_CONFIG = ${json};\n`)
  writeFileSync(
    join(destDir, 'check.html'),
    renderCheckPage(config, readFileSync(join(sourceDir, 'engine.js'), 'utf8'), readFileSync(join(sourceDir, 'check.js'), 'utf8'))
  )
  return destDir
}
