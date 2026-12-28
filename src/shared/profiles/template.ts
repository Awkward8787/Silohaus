import type { ProfileDraft, ProxyView, TemplateView } from '../bridge'
import { generateFingerprint, hostFingerprintOs } from '../fingerprint/generate'
import type { StorageToggles } from '../types'

const DEFAULT_STORAGE: StorageToggles = {
  cookies: true,
  passwords: true,
  extensions: true,
  localStorage: true,
  history: true,
  bookmarks: true,
  serviceWorkers: true
}

export function pickTemplateProxy(
  body: TemplateView['body'] | undefined,
  proxies: Array<Pick<ProxyView, 'id'>>,
  rng: () => number = Math.random
): string | null {
  if (!body || body.proxyMode === 'none') return null
  const validIds = new Set(proxies.map((proxy) => proxy.id))
  if (body.proxyMode === 'specific') {
    return body.proxyId && validIds.has(body.proxyId) ? body.proxyId : null
  }
  if (body.proxyMode === 'random') {
    const pool =
      body.proxyIds && body.proxyIds.length > 0
        ? body.proxyIds.filter((id) => validIds.has(id))
        : proxies.map((proxy) => proxy.id)
    if (pool.length === 0) return null
    const index = Math.min(pool.length - 1, Math.floor(rng() * pool.length))
    return pool[index] ?? null
  }
  return null
}

export function resolveTemplateDraft(input: {
  template?: TemplateView | null
  proxies: Array<Pick<ProxyView, 'id'>>
  name: string
  rng?: () => number
}): ProfileDraft {
  const { template, proxies, name, rng } = input
  const body = template?.body
  const os = body?.os ?? hostFingerprintOs()
  const baseFp = generateFingerprint({ os, osVersion: body?.osVersion })
  const fingerprint = body?.fingerprint ? { ...baseFp, ...body.fingerprint } : baseFp
  const storage: StorageToggles = {
    ...DEFAULT_STORAGE,
    ...(body?.storage ?? {})
  }
  return {
    name,
    icon: 'silo',
    iconColor: 'moss',
    folderId: body?.folderId ?? null,
    notes: body?.notes ?? '',
    proxyId: pickTemplateProxy(body, proxies, rng),
    templateId: template?.id ?? null,
    tagIds: [...(body?.tagIds ?? [])],
    extensionIds: [...(body?.extensionIds ?? [])],
    startPages: [...(body?.startPages ?? [])],
    openCheck: body?.openCheck ?? true,
    bookmarks: [...(body?.bookmarks ?? [])],
    storage,
    fingerprint,
    requireProxy: body?.requireProxy ?? 'inherit',
    protectFromApi: Boolean(body?.protectFromApi),
    launchSwitches: body?.launchSwitches ?? '',
    oneTime: false
  }
}
