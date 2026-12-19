import { ipcMain, type BrowserWindow } from 'electron'
import type { Backend } from './services'

const METHODS = [
  'snapshot',
  'getProfile',
  'saveProfile',
  'cloneProfile',
  'trash',
  'restore',
  'purge',
  'bulk',
  'start',
  'stop',
  'exportProfiles',
  'setPassword',
  'importCookies',
  'exportCookies',
  'saveProxy',
  'importProxies',
  'deleteProxies',
  'checkProxies',
  'checkText',
  'changeIp',
  'directIp',
  'createFolder',
  'createTag',
  'deleteTag',
  'saveTemplate',
  'deleteTemplate',
  'addExtensionPath',
  'addExtensionStore',
  'deleteExtension',
  'pickExtension',
  'updateSettings',
  'regenerateToken'
] as const

export function registerIpc(backend: Backend, _window: BrowserWindow) {
  ipcMain.removeHandler('silohaus')
  ipcMain.handle('silohaus', async (_event, method: string, args: unknown[]) => {
    if (!METHODS.includes(method as (typeof METHODS)[number])) throw new Error('Unknown call')
    const fn = backend.api[method as keyof typeof backend.api] as (...input: unknown[]) => unknown
    return fn(...(Array.isArray(args) ? args : []))
  })
}
