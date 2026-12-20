export interface UpdateStatus {
  state: 'unavailable' | 'current' | 'available' | 'error'
  message: string
  version?: string
}

export const UPDATE_FEED = process.env.SILOHAUS_UPDATE_URL || 'https://api.silohaus.online/v1/updates'

export async function checkForAppUpdate(input: { packaged: boolean; env?: NodeJS.ProcessEnv }): Promise<UpdateStatus> {
  const env = input.env ?? process.env
  if (!input.packaged || env.VITEST === 'true' || env.SILOHAUS_LICENSE_DEV === '1') {
    return { state: 'unavailable', message: 'Update checks stay off in development builds.' }
  }
  try {
    const { autoUpdater } = await import('electron-updater')
    autoUpdater.autoDownload = false
    autoUpdater.setFeedURL({ provider: 'generic', url: UPDATE_FEED })
    const result = await autoUpdater.checkForUpdates()
    const next = result?.updateInfo?.version
    if (next && next !== autoUpdater.currentVersion?.version) {
      return { state: 'available', version: next, message: `Version ${next} is available.` }
    }
    return { state: 'current', message: 'This build is current.' }
  } catch (error) {
    return { state: 'error', message: error instanceof Error ? error.message : 'The update check did not finish.' }
  }
}
