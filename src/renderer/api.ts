import type { SilohausApi } from '../shared/bridge'

declare global {
  interface Window {
    silohaus?: SilohausApi
  }
}

export function backend(): SilohausApi {
  if (!window.silohaus) throw new Error('Silohaus is open outside the desktop app.')
  return window.silohaus
}
