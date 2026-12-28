import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { chromeStoreCrxUrl } from '../../shared/extensions/crx'
import { downloadAndUnpackStoreExtension } from './extensions'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** Builds a minimal uncompressed (method 0) ZIP archive with one file. */
function makeSimpleZip(filename: string, contents: string): Uint8Array {
  const nameBuf = Buffer.from(filename, 'utf8')
  const dataBuf = Buffer.from(contents, 'utf8')

  const local = Buffer.alloc(30 + nameBuf.length)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(0, 6)
  local.writeUInt16LE(0, 8)
  local.writeUInt32LE(dataBuf.length, 18)
  local.writeUInt32LE(dataBuf.length, 22)
  local.writeUInt16LE(nameBuf.length, 26)
  nameBuf.copy(local, 30)

  const cdOffset = local.length + dataBuf.length
  const central = Buffer.alloc(46 + nameBuf.length)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(20, 4)
  central.writeUInt16LE(20, 6)
  central.writeUInt16LE(0, 10)
  central.writeUInt32LE(dataBuf.length, 20)
  central.writeUInt32LE(dataBuf.length, 24)
  central.writeUInt16LE(nameBuf.length, 28)
  central.writeUInt32LE(0, 42)
  nameBuf.copy(central, 46)

  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(1, 8)
  eocd.writeUInt16LE(1, 10)
  eocd.writeUInt32LE(central.length, 12)
  eocd.writeUInt32LE(cdOffset, 16)

  return new Uint8Array(Buffer.concat([local, dataBuf, central, eocd]))
}

function wrapCrx3(zip: Uint8Array): Uint8Array {
  const header = Buffer.alloc(12)
  header.write('Cr24', 0, 'ascii')
  header.writeUInt32LE(3, 4)
  header.writeUInt32LE(0, 8)
  return new Uint8Array(Buffer.concat([header, Buffer.from(zip)]))
}

describe('store extensions downloader & unpacker', () => {
  it('builds the Chrome Web Store CRX URL and unpacks a CRX3 extension with manifest name', async () => {
    const storeId = 'abcdefghijklmnopabcdefghijklmnop'
    const url = chromeStoreCrxUrl(storeId, '148.0.7778.215')
    expect(url).toContain('clients2.google.com/service/update2/crx')
    expect(url).toContain(storeId)

    const dir = mkdtempSync(join(tmpdir(), 'silohaus-ext-'))
    dirs.push(dir)
    const dest = join(dir, storeId)
    const crx = wrapCrx3(makeSimpleZip('manifest.json', JSON.stringify({ manifest_version: 3, name: 'uBlock Test', version: '1.0' })))

    const result = await downloadAndUnpackStoreExtension(storeId, dest, {
      fetchBytes: async () => ({ status: 200, bytes: crx })
    })

    expect(result.name).toBe('uBlock Test')
    expect(result.path).toBe(dest)
    expect(existsSync(join(dest, 'manifest.json'))).toBe(true)
    expect(JSON.parse(readFileSync(join(dest, 'manifest.json'), 'utf8')).name).toBe('uBlock Test')
  })
})
