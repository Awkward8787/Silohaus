import { contextBridge, ipcRenderer } from 'electron'
import type { SilohausApi } from '../shared/bridge'

function call<K extends keyof SilohausApi>(method: K) {
  return (...args: unknown[]) => ipcRenderer.invoke('silohaus', method, args)
}

const api: SilohausApi = {
  snapshot: call('snapshot') as SilohausApi['snapshot'],
  getProfile: call('getProfile') as SilohausApi['getProfile'],
  saveProfile: call('saveProfile') as SilohausApi['saveProfile'],
  cloneProfile: call('cloneProfile') as SilohausApi['cloneProfile'],
  trash: call('trash') as SilohausApi['trash'],
  restore: call('restore') as SilohausApi['restore'],
  purge: call('purge') as SilohausApi['purge'],
  bulk: call('bulk') as SilohausApi['bulk'],
  start: call('start') as SilohausApi['start'],
  stop: call('stop') as SilohausApi['stop'],
  startMany: call('startMany') as SilohausApi['startMany'],
  stopMany: call('stopMany') as SilohausApi['stopMany'],
  licenseStatus: call('licenseStatus') as SilohausApi['licenseStatus'],
  activateLicense: call('activateLicense') as SilohausApi['activateLicense'],
  refreshLicense: call('refreshLicense') as SilohausApi['refreshLicense'],
  checkForUpdates: call('checkForUpdates') as SilohausApi['checkForUpdates'],
  exportProfiles: call('exportProfiles') as SilohausApi['exportProfiles'],
  setPassword: call('setPassword') as SilohausApi['setPassword'],
  importCookies: call('importCookies') as SilohausApi['importCookies'],
  exportCookies: call('exportCookies') as SilohausApi['exportCookies'],
  cookieRobot: call('cookieRobot') as SilohausApi['cookieRobot'],
  saveProxy: call('saveProxy') as SilohausApi['saveProxy'],
  importProxies: call('importProxies') as SilohausApi['importProxies'],
  deleteProxies: call('deleteProxies') as SilohausApi['deleteProxies'],
  checkProxies: call('checkProxies') as SilohausApi['checkProxies'],
  checkText: call('checkText') as SilohausApi['checkText'],
  changeIp: call('changeIp') as SilohausApi['changeIp'],
  directIp: call('directIp') as SilohausApi['directIp'],
  createFolder: call('createFolder') as SilohausApi['createFolder'],
  createTag: call('createTag') as SilohausApi['createTag'],
  deleteTag: call('deleteTag') as SilohausApi['deleteTag'],
  saveTemplate: call('saveTemplate') as SilohausApi['saveTemplate'],
  deleteTemplate: call('deleteTemplate') as SilohausApi['deleteTemplate'],
  addExtensionPath: call('addExtensionPath') as SilohausApi['addExtensionPath'],
  addExtensionStore: call('addExtensionStore') as SilohausApi['addExtensionStore'],
  deleteExtension: call('deleteExtension') as SilohausApi['deleteExtension'],
  pickExtension: call('pickExtension') as SilohausApi['pickExtension'],
  updateSettings: call('updateSettings') as SilohausApi['updateSettings'],
  regenerateToken: call('regenerateToken') as SilohausApi['regenerateToken'],
  onEvent(listener) {
    const wrapped = () => listener()
    ipcRenderer.on('silohaus:event', wrapped)
    return () => ipcRenderer.removeListener('silohaus:event', wrapped)
  },
  onCommand(listener) {
    const wrapped = (_event: unknown, command: string) => listener(command)
    ipcRenderer.on('silohaus:command', wrapped)
    return () => ipcRenderer.removeListener('silohaus:command', wrapped)
  }
}

contextBridge.exposeInMainWorld('silohaus', api)
