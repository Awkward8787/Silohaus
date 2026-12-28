const ID_METHODS = new Set([
  'getProfile',
  'cloneProfile',
  'start',
  'stop',
  'setPassword',
  'importCookies',
  'exportCookies',
  'cookieRobot',
  'deleteTag',
  'deleteTemplate',
  'deleteExtension',
  'changeIp'
])

const LIST_METHODS = new Set(['trash', 'restore', 'purge', 'exportProfiles', 'deleteProxies', 'checkProxies', 'startMany', 'stopMany'])

export function ipcArgsValid(method: string, args: unknown, mainFrame: boolean): string | null {
  if (!mainFrame) return 'The call did not come from the app window.'
  if (args === undefined) return null
  if (!Array.isArray(args)) return 'Arguments must be a list.'
  if (args.length > 8) return 'Too many arguments.'
  if (ID_METHODS.has(method) && typeof args[0] !== 'string') return 'An id is required.'
  if (LIST_METHODS.has(method) && method !== 'purge') {
    if (!Array.isArray(args[0]) || args[0].some((item) => typeof item !== 'string')) return 'Expected a list of ids.'
  }
  if (method === 'saveProfile' && (args[0] === null || typeof args[0] !== 'object')) return 'A profile draft is required.'
  if (method === 'activateLicense') {
    const body = args[0] as { email?: unknown; key?: unknown } | undefined
    if (!body || typeof body.email !== 'string' || !body.email.trim()) return 'Email is required.'
    if (body.key !== undefined && typeof body.key !== 'string') return 'License key must be a string.'
  }
  return null
}
