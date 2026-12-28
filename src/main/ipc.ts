import { ipcMain, type BrowserWindow } from 'electron'
import { ipcArgsValid } from './ipc-guard'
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
  'startMany',
  'stopMany',
  'licenseStatus',
  'activateLicense',
  'refreshLicense',
  'checkForUpdates',
  'exportProfiles',
  'setPassword',
  'importCookies',
  'exportCookies',
  'cookieRobot',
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
  ipcMain.handle('silohaus', async (event, method: unknown, args: unknown) => {
    if (typeof method !== 'string' || !METHODS.includes(method as (typeof METHODS)[number])) throw new Error('Unknown call')
    const problem = ipcArgsValid(method, args, Boolean(event.senderFrame && event.sender.mainFrame === event.senderFrame))
    if (problem) throw new Error(problem)
    const fn = backend.api[method as keyof typeof backend.api] as (...input: unknown[]) => unknown
    return fn(...(Array.isArray(args) ? args : []))
  })
}
