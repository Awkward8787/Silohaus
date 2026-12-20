import { describe, expect, it } from 'vitest'
import { ipcArgsValid } from './ipc-guard'

describe('ipc argument guard', () => {
  it('rejects a subframe and a malformed id list', () => {
    expect(ipcArgsValid('start', ['profile-1'], false)).toMatch(/app window/)
    expect(ipcArgsValid('start', 'profile-1', true)).toMatch(/list/)
    expect(ipcArgsValid('trash', [[{}], 'nope'], true)).toMatch(/list of ids/)
    expect(ipcArgsValid('start', ['profile-1'], true)).toBeNull()
    expect(ipcArgsValid('activateLicense', [{ email: 'a@b.c', key: 'SILO-1' }], true)).toBeNull()
  })
})