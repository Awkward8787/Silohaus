import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ApiHttpError, routeApi } from '../shared/api/route'
import type { LaunchResponse, ProfileDraft, ProfileListItem, SilohausApi, Snapshot } from '../shared/bridge'
import { pageConfig, renderCheckPage } from '../shared/fingerprint/check-page'
import { checkExtensionUrl } from '../shared/fingerprint/extension-page'
import { CHROME_FULL_VERSION, generateFingerprint, hostFingerprintOs, resolveLaunchFingerprint } from '../shared/fingerprint/generate'
import { FINGERPRINT_ENGINE_LABEL } from '../shared/fingerprint/engine'
import { parseCookies, formatCookies } from '../shared/cookies/convert'
import { chromeStoreId } from '../shared/extensions/crx'
import { launchGate } from '../shared/proxy/guard'
import { parseProxy, parseProxyList, upstreamProxyUrl } from '../shared/proxy/parse'
import { readDirectBaseline, readDnsLeak, type DirectBaseline } from '../shared/dns/leak'
import { buildLaunchArgs } from '../shared/launch/args'
import { verifyLaunchLocks } from '../shared/launch/locks'
import { mapPool, runProxyCheck } from '../shared/proxy/check'
import { proxyFreshness } from '../shared/proxy/status'
import { resolveTemplateDraft } from '../shared/profiles/template'
import type { BookmarkEntry, CheckResult, Fingerprint, ProxyRequirement, StorageToggles } from '../shared/types'
import { startApiServer } from './api/server'
import { getAllCookies, preparePage, type PersistentCdp } from './browser/cdp'
import { runCookieRobotOnCdp } from './browser/cookie-robot'
import { downloadAndUnpackStoreExtension } from './browser/extensions'
import { chromiumHashMatches } from './browser/integrity'
import { chromeVersion, launchChromium, profilePaths, sweepStaleLocks } from './browser/launch'
import { createLicenseClient } from './license/client'
import { checkForAppUpdate } from './updates'
import { engineBlock, locateBrowser, missingEngineMessage } from './browser/locate'
import { writeProfileFiles } from './browser/profile-files'
import { stageExtension } from './browser/stage'
import { openDatabase } from './db/schema'
import { createStore, type ProfileInput } from './db/store'
import { fetchViaForwarder, probeUpstream, startForwarder } from './proxy/forwarder'
import { createSecretBox, type SafeStorageLike } from './secrets/box'

interface Session {
  profileId: string
  pid: number
  debugPort: number
  wsEndpoint: string
  forwarder: { port: number; token: string; close: () => Promise<void> } | null
  cdp: PersistentCdp | null
  stopping: boolean
  live: 'checking' | 'ok' | 'lost' | 'direct'
  exitIp: string | null
  country: string | null
  exitAsn: string | null
  exitIsp: string | null
  directIp: string | null
  key: string
  fingerprint: Fingerprint
  stopHandle: (force?: boolean) => Promise<void>
  timer?: ReturnType<typeof setInterval>
}

export interface Backend {
  api: Omit<SilohausApi, 'onEvent' | 'onCommand'>
  close: () => Promise<void>
  notify: () => void
  setNotifier: (notify: () => void) => void
}

export function createBackend(options: {
  dbPath: string
  userData: string
  extensionSource: string
  resourcesDir: string
  version: string
  packaged?: boolean
  safeStorage?: SafeStorageLike
  encryptionAvailable?: boolean
  sandbox?: boolean
  saveText?: (filename: string, contents: string) => Promise<string | null>
  pickDirectory?: () => Promise<string | null>
}): Backend {
  mkdirSync(options.userData, { recursive: true })
  const db = openDatabase(options.dbPath)
  const secrets = createSecretBox({
    safeStorage: options.safeStorage,
    encryptionAvailable: options.encryptionAvailable,
    keyFile: join(options.userData, 'secret.key')
  })
  const store = createStore(db, secrets)
  store.ensureToken()
  const sessions = new Map<string, Session>()
  const inflight = new Map<string, Promise<LaunchResponse>>()
  sweepStaleLocks(join(options.userData, 'locks'))
  const license = createLicenseClient({ file: join(options.userData, 'license.json') })
  let baselineCache: { value: DirectBaseline; at: number } | null = null
  let notifier: () => void = () => undefined
  let apiServer: { close: () => Promise<void> } | null = null
  let apiError: string | null = null
  let engineReport: Snapshot['engine'] = { label: FINGERPRINT_ENGINE_LABEL, version: null, path: null }
  void refreshEngine()
  async function refreshEngine() {
    const located = locateBrowser({
      platform: process.platform,
      arch: process.arch,
      resourcesDir: options.resourcesDir,
      configured: store.getSettings().chromiumPath,
      envPath: process.env.SILOHAUS_CHROMIUM
    })
    if (!located) {
      engineReport = { label: 'fingerprint-chromium is not installed', version: null, path: null }
    } else {
      const version = await chromeVersion(located.path)
      engineReport = {
        label: version ? `Chromium ${version}` : located.path,
        version,
        path: located.path
      }
    }
    changed()
  }
  let directCache: { ip: string; at: number } | null = null
  function writableMessage(): string | null {
    const status = license.status()
    return status.readonly ? status.message : null
  }
  const purged = store.purgeTrash(store.getSettings().trashHours * 60 * 60 * 1000)
  for (const id of purged) removeProfileDir(options.userData, id)

  function changed() {
    notifier()
  }

  function toList(trashed: boolean): ProfileListItem[] {
    const proxies = new Map(store.listProxies().map((proxy) => [proxy.id, proxy]))
    return store.listSummaries(trashed).map((row) => {
      const proxy = row.proxyId ? proxies.get(row.proxyId) : undefined
      const session = sessions.get(row.id)
      return {
        ...row,
        running: Boolean(session),
        starting: inflight.has(row.id),
        error: session?.live === 'lost' ? 'Proxy lost' : row.error,
        proxyLabel: proxy ? `${proxy.protocol}://${proxy.host}:${proxy.port}` : null,
        proxyFreshness: proxyFreshness(proxy?.check ?? null, Date.now()),
        live: session?.live ?? null,
        exitIp: session?.exitIp ?? proxy?.check?.exitIp ?? null,
        country: session?.country ?? proxy?.check?.country ?? null
      }
    })
  }

  function snapshot(): Snapshot {
    const profiles = toList(false)
    const trash = toList(true)
    return {
      version: options.version,
      profiles,
      trash,
      proxies: store.listProxies(),
      folders: store.listFolders(),
      tags: store.listTags(),
      extensions: store.listExtensions(),
      templates: store.listTemplates(),
      settings: store.getSettings(),
      counts: {
        profiles: profiles.length,
        running: profiles.filter((item) => item.running).length,
        trash: trash.length,
        proxies: store.listProxies().length
      },
      apiError,
      engine: engineReport,
      license: license.status()
    }
  }

  async function directIp(): Promise<string | null> {
    const baseline = await directBaseline()
    return baseline.directIp
  }

  async function directBaseline(): Promise<DirectBaseline> {
    const read = await readDirectBaseline({
      cache: baselineCache,
      fetchText: async (url) => {
        const response = await fetch(url, { signal: AbortSignal.timeout(4000) })
        return { status: response.status, body: await response.text() }
      }
    })
    baselineCache = read.cache
    if (read.baseline.directIp) {
      directCache = { ip: read.baseline.directIp, at: Date.now() }
      return read.baseline
    }
    if (directCache && Date.now() - directCache.at < 5 * 60 * 1000) {
      return { ...read.baseline, directIp: directCache.ip }
    }
    try {
      const response = await fetch('https://ipinfo.io/json', { signal: AbortSignal.timeout(4000) })
      const body = (await response.json()) as { ip?: string }
      if (body.ip) {
        directCache = { ip: body.ip, at: Date.now() }
        return { ...read.baseline, directIp: body.ip }
      }
    } catch {
      /* The direct address stays unknown. Launch then fails closed. */
    }
    return read.baseline
  }

  async function checkParsed(parsed: ReturnType<typeof parseProxy>, compareDirect: boolean): Promise<CheckResult> {
    const settings = store.getSettings()
    const baseline = compareDirect ? await directBaseline() : null
    const ownIp = baseline?.directIp ?? null
    const result = await runProxyCheck({
      proxy: parsed,
      timeoutMs: settings.checkTimeoutMs,
      compareDirectIp: compareDirect,
      directIp: ownIp,
      directIpRequired: compareDirect,
      transport: { fetchGeo: (proxy, url, timeoutMs) => fetchThrough(proxy, url, timeoutMs) }
    })
    result.dns = await readDnsLeak({
      exitIp: result.exitIp,
      exitCountry: result.country,
      exitAsn: result.asn,
      exitIsp: result.isp,
      directIp: ownIp,
      directResolverIp: baseline?.directResolverIp,
      directResolverAsn: baseline?.directResolverAsn,
      fetchText: async (url) => {
        const response = await fetchThrough(parsed, url, settings.checkTimeoutMs)
        return { status: response.status, body: response.body }
      }
    })
    return result
  }

  async function fetchThrough(proxy: ReturnType<typeof parseProxy>, url: string, timeoutMs: number) {
    const forwarder = await startForwarder(upstreamProxyUrl(proxy))
    try {
      const response = await fetchViaForwarder(forwarder.port, url, timeoutMs, forwarder.token)
      if (response.status === 407) throw Object.assign(new Error('407'), { status: 407, code: 'AUTH' })
      if (response.status >= 500) {
        const probed = await probeUpstream(proxy, Math.min(timeoutMs, 3000))
        if (probed) throw probed
      }
      return response
    } finally {
      await forwarder.close()
    }
  }

  async function startProfile(id: string, extra: { launchAnyway?: boolean; headless?: boolean; flags?: string; password?: string } = {}): Promise<LaunchResponse> {
    const pending = inflight.get(id)
    if (pending) return pending
    const job = launchProfile(id, extra).finally(() => {
      inflight.delete(id)
      changed()
    })
    inflight.set(id, job)
    changed()
    return job
  }

  async function launchProfile(id: string, extra: { launchAnyway?: boolean; headless?: boolean; flags?: string; password?: string } = {}): Promise<LaunchResponse> {
    const denied = writableMessage()
    if (denied) return { ok: false, action: 'block', message: denied }
    const profile = store.getProfile(id)
    if (!profile) return { ok: false, message: 'Profile not found' }
    if (profile.passwordSet && !store.checkPassword(id, extra.password ?? '')) {
      return {
        ok: false,
        action: 'block',
        message: extra.password ? 'Profile password does not match' : 'Profile password is required'
      }
    }
    const existing = sessions.get(id)
    if (existing) {
      return { ok: true, profileId: id, wsEndpoint: existing.wsEndpoint, debugPort: existing.debugPort, exitIp: existing.exitIp, country: existing.country }
    }
    const settings = store.getSettings()
    const parsed = profile.proxyId ? store.proxySecrets(profile.proxyId) : null
    if (!parsed) {
      const early = launchGate({
        globalRequired: settings.requireProxy,
        globalMode: settings.guardMode,
        profileOverride: profile.requireProxy,
        hasProxy: false,
        checkOk: false,
        launchAnyway: Boolean(extra.launchAnyway)
      })
      if (early.action !== 'allow') return { ok: false, action: early.action, message: early.message }
    }
    let forwarder: { port: number; token: string; close: () => Promise<void> } | null = null
    let handedOff = false
    let check: CheckResult | null = null
    let ownIp: string | null = null
    let baseline: DirectBaseline | null = null
    try {
    if (parsed) {
      forwarder = await startForwarder(upstreamProxyUrl(parsed))
      baseline = await directBaseline()
      ownIp = baseline.directIp
      try {
        check = await runProxyCheck({
          proxy: parsed,
          timeoutMs: settings.checkTimeoutMs,
          compareDirectIp: settings.compareDirectIp,
          directIp: ownIp,
          transport: {
            fetchGeo: async (_proxy, url, timeoutMs) => {
              const response = await fetchViaForwarder(forwarder!.port, url, timeoutMs, forwarder!.token)
              if (response.status === 407) throw Object.assign(new Error('407'), { status: 407, code: 'AUTH' })
              return response
            }
          }
        })
        check.dns = await readDnsLeak({
          exitIp: check.exitIp,
          exitCountry: check.country,
          exitAsn: check.asn,
          exitIsp: check.isp,
          directIp: ownIp,
          directResolverIp: baseline?.directResolverIp,
          directResolverAsn: baseline?.directResolverAsn,
          fetchText: async (url) => {
            const response = await fetchViaForwarder(forwarder!.port, url, settings.checkTimeoutMs, forwarder!.token)
            return { status: response.status, body: response.body }
          }
        })
        if (profile.proxyId) store.saveCheck(profile.proxyId, check)
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Proxy check failed'
        const guardOn = launchGate({
          globalRequired: settings.requireProxy,
          globalMode: settings.guardMode,
          profileOverride: profile.requireProxy,
          hasProxy: true,
          checkOk: false,
          checkThrew: true,
          checkDetail: message,
          dnsVerdict: 'unreachable',
          dnsDetail: message,
          launchAnyway: Boolean(extra.launchAnyway)
        })
        return { ok: false, action: guardOn.action === 'allow' ? 'block' : guardOn.action, message: guardOn.message ?? message }
      }
    }
    const locateInput = {
      platform: process.platform,
      arch: process.arch,
      resourcesDir: options.resourcesDir,
      configured: settings.chromiumPath,
      envPath: process.env.SILOHAUS_CHROMIUM
    }
    const blocked = engineBlock(locateInput)
    if (blocked) return { ok: false, message: missingEngineMessage(blocked, true) }
    const located = locateBrowser(locateInput)
    if (!located) return { ok: false, message: missingEngineMessage(settings.chromiumPath) }
    const version = (await chromeVersion(located.path)) ?? CHROME_FULL_VERSION
    const resolved = resolveLaunchFingerprint(profile.fingerprint, {
      proxyTimezone: check?.timezone,
      proxyLatitude: check?.latitude,
      proxyLongitude: check?.longitude,
      proxyCountry: check?.country,
      systemTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      systemLocale: Intl.DateTimeFormat().resolvedOptions().locale,
      chromeVersion: version,
      proxied: Boolean(parsed)
    })
    if (parsed && resolved.geoSyncBlocked) return { ok: false, action: 'block', message: resolved.warnings.join(' ') }
    const paths = profilePaths(options.userData, id)
    const config = pageConfig(resolved.fingerprint, {
      proxy: Boolean(parsed),
      exitIp: check?.exitIp ?? null,
      exitCountry: check?.country ?? null,
      exitAsn: check?.asn ?? null,
      exitIsp: check?.isp ?? null,
      directIp: ownIp,
      engineLabel: engineReport.label
    })
    stageExtension(options.extensionSource, paths.extensionDir, config)
    const extensionPaths = [paths.extensionDir]
    if (profile.storage.extensions) {
      for (const extensionId of profile.extensionIds) {
        const extension = store.listExtensions().find((item) => item.id === extensionId)
        if (extension?.path && existsSync(extension.path)) extensionPaths.push(extension.path)
      }
    }
    writeProfileFiles(paths.userDataDir, profile.storage.bookmarks ? profile.bookmarks : [], profile.storage, Boolean(parsed))
    let preferences: Record<string, unknown> | null = null
    try {
      preferences = JSON.parse(readFileSync(join(paths.userDataDir, 'Default', 'Preferences'), 'utf8')) as Record<string, unknown>
    } catch {
      preferences = null
    }
    const bundled = located.source === 'bundled'
    const chromiumVerified = bundled ? await chromiumHashMatches(located.path, process.platform) : true
    const preview = buildLaunchArgs({
      userDataDir: paths.userDataDir,
      fingerprint: resolved.fingerprint,
      proxyPort: forwarder?.port ?? null,
      proxyToken: forwarder?.token,
      debugPort: 0,
      extensionDir: extensionPaths.join(','),
      extraSwitches: [profile.launchSwitches, extra.flags ?? ''].filter(Boolean).join(' '),
      headless: Boolean(extra.headless),
      sandbox: options.sandbox !== false && process.env.SILOHAUS_NO_SANDBOX !== '1',
      startUrl: 'about:blank'
    })
    const locks = verifyLaunchLocks({
      args: preview,
      proxyPort: forwarder?.port ?? null,
      token: forwarder?.token,
      upstreamUrl: parsed ? upstreamProxyUrl(parsed) : null,
      preferences: parsed ? preferences ?? {} : null,
      chromiumVerified
    })
    const decision = launchGate({
      globalRequired: settings.requireProxy,
      globalMode: settings.guardMode,
      profileOverride: profile.requireProxy,
      hasProxy: Boolean(parsed),
      checkOk: parsed ? Boolean(check?.ok) : false,
      checkDetail: check?.dns?.verdict === 'leak' ? check.dns.detail : check?.failureDetail ?? undefined,
      launchAnyway: Boolean(extra.launchAnyway),
      dnsVerdict: check?.dns?.verdict,
      dnsDetail: check?.dns?.detail,
      locksOk: parsed ? locks.ok : true,
      locksDetail: locks.failures.join(' '),
      directLookupFailed: Boolean(parsed && settings.compareDirectIp && !ownIp)
    })
    if (decision.action !== 'allow') {
      return { ok: false, action: decision.action, message: decision.message, failureReason: check?.failureReason ?? null }
    }
    const key = randomBytes(16).toString('hex')
    const urls = [...(profile.openCheck ? [checkExtensionUrl()] : []), ...profile.startPages]
    const handle = await launchChromium({
      binary: located.path,
      userDataDir: paths.userDataDir,
      lockFile: paths.lockFile,
      fingerprint: resolved.fingerprint,
      proxyPort: forwarder?.port ?? null,
      proxyToken: forwarder?.token,
      extensionDir: extensionPaths.join(','),
      extraSwitches: [profile.launchSwitches, extra.flags ?? ''].filter(Boolean).join(' '),
      headless: Boolean(extra.headless),
      sandbox: options.sandbox !== false && process.env.SILOHAUS_NO_SANDBOX !== '1',
      startUrl: 'about:blank'
    })
    let cdp: PersistentCdp
    try {
      cdp = await preparePage({
        wsEndpoint: handle.wsEndpoint,
        fingerprint: resolved.fingerprint,
        proxy: Boolean(parsed),
        exitIp: check?.exitIp ?? null,
        cookies: profile.storage.cookies ? store.exportCookies(id) : [],
        urls
      })
    } catch (error) {
      await handle.stop(true)
      throw error
    }
    const session: Session = {
      profileId: id,
      pid: handle.pid,
      debugPort: handle.debugPort,
      wsEndpoint: handle.wsEndpoint,
      forwarder,
      cdp,
      stopping: false,
      live: parsed ? (check?.ok ? 'ok' : 'lost') : 'direct',
      exitIp: check?.exitIp ?? null,
      country: check?.country ?? null,
      exitAsn: check?.asn ?? null,
      exitIsp: check?.isp ?? null,
      directIp: ownIp,
      key,
      fingerprint: resolved.fingerprint,
      stopHandle: (force) => handle.stop(force)
    }
    handle.onExit(() => {
      if (!session.stopping) void finishSession(id)
    })
    sessions.set(id, session)
    handedOff = true
    store.markLaunch(id, check && !check.ok ? check.failureDetail : null)
    armRecheck(session, parsed, profile.proxyId)
    changed()
    return { ok: true, profileId: id, wsEndpoint: handle.wsEndpoint, debugPort: handle.debugPort, exitIp: session.exitIp, country: session.country }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Launch failed'
      store.setError(id, message)
      changed()
      return { ok: false, message }
    } finally {
      if (!handedOff) await forwarder?.close().catch(() => undefined)
    }
  }

  function armRecheck(session: Session, parsed: ReturnType<typeof parseProxy> | null, proxyId: string | null) {
    if (!parsed || !proxyId) return
    const minutes = store.getSettings().recheckMinutes
    const timer = setInterval(() => {
      void recheck(session, parsed, proxyId)
    }, Math.max(1, minutes) * 60 * 1000)
    timer.unref?.()
    session.timer = timer
  }

  async function recheck(session: Session, parsed: ReturnType<typeof parseProxy>, proxyId: string) {
    session.live = 'checking'
    changed()
    const settings = store.getSettings()
    const result = await runProxyCheck({
      proxy: parsed,
      timeoutMs: settings.checkTimeoutMs,
      compareDirectIp: settings.compareDirectIp,
      directIp: settings.compareDirectIp ? await directIp() : null,
      transport: {
        fetchGeo: async (_proxy, url, timeoutMs) => {
          if (!session.forwarder) throw Object.assign(new Error('Forwarder is closed'), { code: 'FORWARDER' })
          return fetchViaForwarder(session.forwarder.port, url, timeoutMs, session.forwarder.token)
        }
      }
    })
    store.saveCheck(proxyId, result)
    session.live = result.ok ? 'ok' : 'lost'
    session.exitIp = result.exitIp
    session.country = result.country
    store.setError(session.profileId, result.ok ? null : result.failureDetail)
    changed()
  }

  async function finishSession(id: string, force = false) {
    const session = sessions.get(id)
    if (!session || session.stopping) return
    session.stopping = true
    if (session.timer) clearInterval(session.timer)
    if (!force && session.cdp) {
      try {
        const profile = store.getProfile(id)
        if (profile?.storage.cookies !== false) {
          const liveCookies = await getAllCookies(session.cdp.client, 1500)
          if (liveCookies.length > 0) store.importCookies(id, liveCookies)
        }
      } catch {
        /* Browser may already be closing; keep previously stored cookies. */
      }
    }
    try {
      session.cdp?.close()
    } catch {
      /* The debugging socket is already closed. */
    }
    await session.stopHandle(force).catch(() => undefined)
    await session.forwarder?.close().catch(() => undefined)
    sessions.delete(id)
    rmSync(profilePaths(options.userData, id).lockFile, { force: true })
    const profile = store.getProfile(id)
    if (profile?.oneTime) store.trash([id])
    changed()
  }

  async function stopProfile(id: string, force = false) {
    if (sessions.has(id)) await finishSession(id, force)
    else {
      const profile = store.getProfile(id)
      if (profile?.oneTime) {
        store.trash([id])
        changed()
      }
    }
  }

  function requireWritable() {
    const message = writableMessage()
    if (message) throw new Error(message)
  }

  const api: Omit<SilohausApi, 'onEvent' | 'onCommand'> = {
    snapshot: async () => snapshot(),
    getProfile: async (id) => store.getProfile(id),
    saveProfile: async (draft, id, password) => {
      requireWritable()
      if (id) {
        const existing = store.getProfile(id)
        if (existing?.passwordSet && !store.checkPassword(id, password ?? '')) {
          throw new Error('Profile password does not match')
        }
      }
      const input = draftToInput(draft)
      const saved = id ? store.updateProfile(id, input) : store.createProfile(input)
      changed()
      return saved
    },
    cloneProfile: async (id) => {
      requireWritable()
      const current = store.getProfile(id)
      if (!current) throw new Error('Profile not found')
      const copy = store.createProfile(draftToInput({ ...current, name: `Copy of ${current.name}` }))
      const cookies = store.exportCookies(id)
      if (cookies.length) store.importCookies(copy.id, cookies)
      changed()
      return store.getProfile(copy.id)!
    },
    trash: async (ids) => {
      requireWritable()
      for (const id of ids) if (sessions.has(id)) await stopProfile(id, true)
      store.trash(ids)
      changed()
    },
    restore: async (ids) => {
      store.restore(ids)
      changed()
    },
    purge: async () => {
      const ids = store.purgeTrash(0)
      for (const id of ids) removeProfileDir(options.userData, id)
      changed()
      return ids.length
    },
    bulk: async (ids, patch) => {
      store.bulk(ids, patch)
      changed()
    },
    start: (id, launchAnyway, password) => startProfile(id, { launchAnyway, password }),
    stop: (id, force) => stopProfile(id, force),
    startMany: async (ids) => {
      const results = []
      for (const id of ids) results.push(await startProfile(id))
      return results
    },
    stopMany: async (ids) => {
      for (const id of ids) await stopProfile(id)
    },
    licenseStatus: async () => license.status(),
    activateLicense: async (input: { email: string; key?: string; deviceName?: string }) => {
      const status = await license.activate(input)
      changed()
      return status
    },
    refreshLicense: async () => {
      const status = await license.refresh()
      changed()
      return status
    },
    checkForUpdates: async () => checkForAppUpdate({ packaged: Boolean(options.packaged) }),
    exportProfiles: async (ids) => {
      const payload = JSON.stringify(
        ids.map((id) => store.getProfile(id)).filter((item) => item !== null).map((item) => ({ ...item, fingerprint: item.fingerprint })),
        null,
        2
      )
      if (options.saveText) await options.saveText('profiles.json', payload)
      return payload
    },
    setPassword: async (id, password) => {
      store.setPassword(id, password)
      changed()
    },
    importCookies: async (id, text) => {
      const cookies = parseCookies(text)
      store.importCookies(id, cookies)
      changed()
      return cookies.length
    },
    exportCookies: async (id, format, password) => {
      const profile = store.getProfile(id)
      if (profile?.passwordSet && !store.checkPassword(id, password)) throw new Error('Profile password does not match')
      const session = sessions.get(id)
      let cookies = store.exportCookies(id)
      if (session?.cdp) {
        const liveCookies = await getAllCookies(session.cdp.client)
        if (liveCookies.length > 0 || cookies.length === 0) {
          cookies = liveCookies
          store.importCookies(id, liveCookies)
          changed()
        }
      }
      const text = formatCookies(cookies, format)
      if (options.saveText) await options.saveText(`cookies.${format === 'netscape' ? 'txt' : 'json'}`, text)
      return text
    },
    cookieRobot: async (id, input) => {
      requireWritable()
      const profile = store.getProfile(id)
      if (!profile) return { ok: false, visited: [], failed: [], cookiesCollected: 0, message: 'Profile not found' }
      if (profile.passwordSet && !store.checkPassword(id, input.password ?? '')) {
        return { ok: false, visited: [], failed: [], cookiesCollected: 0, message: 'Profile password does not match' }
      }
      const existing = sessions.get(id)
      let launchedHere = false
      if (!existing) {
        const started = await startProfile(id, { headless: input.headless !== false, password: input.password })
        if (!started.ok) {
          return { ok: false, visited: [], failed: [], cookiesCollected: 0, message: started.message ?? 'Could not start profile' }
        }
        launchedHere = true
      }
      try {
        const active = sessions.get(id)
        if (!active?.cdp) {
          return { ok: false, visited: [], failed: [], cookiesCollected: 0, message: 'CDP session is not available' }
        }
        const { result, cookies } = await runCookieRobotOnCdp({
          client: active.cdp.client,
          urls: input.urls,
          dwellMs: input.dwellMs
        })
        if (cookies.length > 0) {
          store.importCookies(id, cookies)
          changed()
        }
        return result
      } finally {
        if (launchedHere) await stopProfile(id)
      }
    },
    saveProxy: async (input) => {
      const parsed = parseProxy(input.raw)
      if (input.id) {
        store.updateProxy(input.id, { name: input.name, parsed, changeIpUrl: input.changeIpUrl, keepPassword: input.keepPassword && !parsed.password })
        changed()
        return store.getProxy(input.id)!
      }
      const created = store.createProxy({ name: input.name, parsed, changeIpUrl: input.changeIpUrl })
      changed()
      return created
    },
    importProxies: async (text, namePrefix) => {
      const result = parseProxyList(text, { namePrefix })
      for (const proxy of result.proxies) store.createProxy({ name: proxy.name, parsed: proxy })
      changed()
      return { added: result.proxies.length, errors: result.errors.map((error) => `Line ${error.line}: ${error.message}`) }
    },
    deleteProxies: async (ids) => {
      store.deleteProxies(ids)
      changed()
    },
    checkProxies: async (ids, compareDirect) => {
      const results = await mapPool(ids, 10, async (id) => {
        const parsed = store.proxySecrets(id)
        if (!parsed) return null
        const result = await checkParsed(parsed, compareDirect)
        store.saveCheck(id, result)
        return result
      })
      changed()
      return results.filter((result): result is CheckResult => result !== null)
    },
    checkText: async (raw, compareDirect) => checkParsed(parseProxy(raw), compareDirect),
    changeIp: async (id) => {
      const proxy = store.getProxy(id)
      const parsed = store.proxySecrets(id)
      if (!proxy || !parsed) throw new Error('Proxy not found')
      if (proxy.changeIpUrl) await fetch(proxy.changeIpUrl, { signal: AbortSignal.timeout(8000) })
      const result = await checkParsed(parsed, store.getSettings().compareDirectIp)
      store.saveCheck(id, result)
      changed()
      return result
    },
    directIp,
    createFolder: async (name) => {
      const folder = store.createFolder(name)
      changed()
      return folder
    },
    createTag: async (name, color) => {
      const tag = store.createTag(name, color)
      changed()
      return tag
    },
    deleteTag: async (id) => {
      store.deleteTag(id)
      changed()
    },
    saveTemplate: async (input) => {
      if (input.id) {
        store.updateTemplate(input.id, input)
        changed()
        return store.listTemplates().find((item) => item.id === input.id)!
      }
      const created = store.createTemplate(input)
      changed()
      return created
    },
    deleteTemplate: async (id) => {
      store.deleteTemplate(id)
      changed()
    },
    addExtensionPath: async (name, path) => {
      if (!existsSync(join(path, 'manifest.json'))) throw new Error('That folder has no manifest.json')
      const created = store.createExtension({ name, source: 'unpacked', path })
      changed()
      return created
    },
    addExtensionStore: async (input) => {
      const storeId = chromeStoreId(input)
      if (!storeId) throw new Error('Paste a Chrome Web Store URL or a 32-character extension id')
      const destDir = join(options.userData, 'extensions', storeId)
      const unpacked = await downloadAndUnpackStoreExtension(storeId, destDir, {
        chromeVersion: engineReport.version ?? undefined
      })
      const created = store.createExtension({
        name: unpacked.name,
        source: 'store',
        storeId,
        path: unpacked.path
      })
      changed()
      return created
    },
    deleteExtension: async (id) => {
      store.deleteExtension(id)
      changed()
    },
    pickExtension: async () => (options.pickDirectory ? options.pickDirectory() : null),
    updateSettings: async (patch) => {
      const next = store.updateSettings(patch)
      await listen()
      changed()
      return next
    },
    regenerateToken: async () => {
      const token = randomBytes(32).toString('hex')
      store.updateSettings({ apiToken: token })
      changed()
      return token
    }
  }

  async function listen() {
    const settings = store.getSettings()
    await apiServer?.close().catch(() => undefined)
    apiServer = null
    if (!settings.apiEnabled) return
    try {
      apiServer = await startApiServer(settings.apiPort, (request) =>
        routeApi(request, {
          token: store.ensureToken(),
          version: options.version,
          active: () =>
            [...sessions.values()].map((session) => ({
              uuid: session.profileId,
              ws_endpoint: session.wsEndpoint,
              debug_port: session.debugPort
            })),
          start: async (body) => {
            const id = String(body.uuid ?? '')
            const profile = store.getProfile(id)
            if (profile?.protectFromApi) throw new ApiHttpError(403, 'This profile is protected from the API')
            const result = await startProfile(id, {
              launchAnyway: Boolean(body.launch_anyway),
              headless: Boolean(body.headless),
              flags: Array.isArray(body.flags) ? body.flags.join(' ') : '',
              password: typeof body.password === 'string' ? body.password : undefined
            })
            return {
              uuid: id,
              ws_endpoint: result.wsEndpoint ?? null,
              debug_port: result.debugPort ?? null,
              state: result.ok ? 'running' : 'stopped',
              error: result.ok ? null : result.message
            }
          },
          stop: async (body) => {
            const id = String(body.uuid ?? '')
            const profile = store.getProfile(id)
            if (profile?.protectFromApi) throw new ApiHttpError(403, 'This profile is protected from the API')
            await stopProfile(id, Boolean(body.force))
            return { ok: true }
          },
          oneTime: async (body) => {
            requireWritable()
            const fingerprint = generateFingerprint({
              os: body.os === 'macos-arm' || body.os === 'macos-intel' ? body.os : 'windows'
            })
            let proxyId: string | null = null
            if (typeof body.proxy === 'string' && body.proxy) {
              const parsed = parseProxy(body.proxy)
              proxyId = store.createProxy({ name: 'One-time proxy', parsed }).id
            }
            const profile = store.createProfile({
              ...blankDraft(fingerprint),
              name: typeof body.name === 'string' && body.name ? body.name : 'One-time profile',
              proxyId,
              oneTime: true,
              openCheck: false
            })
            const result = await startProfile(profile.id, { headless: body.headless !== false, launchAnyway: Boolean(body.launch_anyway) })
            return { uuid: profile.id, ws_endpoint: result.wsEndpoint ?? null, debug_port: result.debugPort ?? null, error: result.ok ? null : result.message }
          },
          check: async (body) => {
            if (typeof body.uuid === 'string') {
              const parsed = store.proxySecrets(body.uuid)
              if (!parsed) return { ok: false, failureReason: 'unknown', failureDetail: 'Proxy not found' }
              const result = await checkParsed(parsed, Boolean(body.compare_direct))
              store.saveCheck(body.uuid, result)
              changed()
              return result
            }
            if (typeof body.proxy === 'string') return checkParsed(parseProxy(body.proxy), Boolean(body.compare_direct))
            return { ok: false, failureDetail: 'Provide a proxy id or a proxy string' }
          },
          listProfiles: () => toList(false),
          getProfile: (profileId) => store.getProfile(profileId),
          createProfile: async (body) => {
            requireWritable()
            const template =
              typeof body.templateId === 'string'
                ? store.listTemplates().find((item) => item.id === body.templateId) ?? null
                : null
            const requestedOs =
              body.os === 'windows' || body.os === 'macos-arm' || body.os === 'macos-intel'
                ? body.os
                : template?.body.os ?? hostFingerprintOs()
            const baseDraft = template
              ? resolveTemplateDraft({
                  template,
                  proxies: store.listProxies(),
                  name: typeof body.name === 'string' && body.name ? body.name : 'Profile'
                })
              : blankDraft(
                  generateFingerprint({
                    os: requestedOs,
                    osVersion: typeof body.osVersion === 'string' ? body.osVersion : undefined,
                    seed: typeof body.seed === 'string' ? body.seed : undefined
                  })
                )
            const merged = applyApiProfilePatch(baseDraft, body, store)
            const profile = store.createProfile(merged)
            changed()
            return profile
          },
          updateProfile: async (profileId, body) => {
            requireWritable()
            const current = store.getProfile(profileId)
            if (!current) throw new ApiHttpError(404, 'Profile not found')
            if (current.protectFromApi) throw new ApiHttpError(403, 'This profile is protected from the API')
            if (current.passwordSet && !store.checkPassword(profileId, typeof body.password === 'string' ? body.password : '')) {
              throw new ApiHttpError(403, 'Profile password does not match')
            }
            const input = applyApiProfilePatch(draftToInput(current), body, store)
            const saved = store.updateProfile(profileId, input)
            changed()
            return saved
          },
          deleteProfile: async (profileId) => {
            requireWritable()
            const current = store.getProfile(profileId)
            if (!current) throw new ApiHttpError(404, 'Profile not found')
            if (current.protectFromApi) throw new ApiHttpError(403, 'This profile is protected from the API')
            if (sessions.has(profileId)) await stopProfile(profileId, true)
            store.trash([profileId])
            changed()
            return { ok: true }
          },
          listProxies: () => store.listProxies(),
          createProxy: async (body) => {
            requireWritable()
            const raw = typeof body.raw === 'string' ? body.raw : typeof body.proxy === 'string' ? body.proxy : ''
            if (!raw.trim()) throw new ApiHttpError(400, 'Proxy string is required')
            const parsed = parseProxy(raw)
            const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : `${parsed.host}:${parsed.port}`
            const changeIpUrl = typeof body.changeIpUrl === 'string' ? body.changeIpUrl : undefined
            const created = store.createProxy({ name, parsed, changeIpUrl })
            changed()
            return created
          },
          deleteProxy: async (proxyId) => {
            requireWritable()
            const existing = store.getProxy(proxyId)
            if (!existing) throw new ApiHttpError(404, 'Proxy not found')
            store.deleteProxies([proxyId])
            changed()
            return { ok: true }
          },
          cookieRobot: async (body) => {
            const id = String(body.uuid ?? '')
            const profile = store.getProfile(id)
            if (!profile) throw new ApiHttpError(404, 'Profile not found')
            if (profile.protectFromApi) throw new ApiHttpError(403, 'This profile is protected from the API')
            const urls = Array.isArray(body.urls) ? body.urls.filter((u): u is string => typeof u === 'string') : []
            return api.cookieRobot(id, {
              urls,
              dwellMs: typeof body.dwellMs === 'number' ? body.dwellMs : undefined,
              headless: body.headless !== false,
              password: typeof body.password === 'string' ? body.password : undefined
            })
          },
          fingerprint: (id, key) => {
            const session = sessions.get(id)
            if (!session || !key || key !== session.key) return null
            const html = renderCheckPage(
              pageConfig(session.fingerprint, {
                proxy: Boolean(session.forwarder),
                exitIp: session.exitIp,
                exitCountry: session.country,
                exitAsn: session.exitAsn,
                exitIsp: session.exitIsp,
                directIp: session.directIp,
                engineLabel: engineReport.label
              })
            )
            return { status: 200, html }
          }
        })
      )
      apiError = null
    } catch (error) {
      apiError = error instanceof Error ? error.message : 'The local API port is already in use'
    }
  }

  return {
    api,
    close: async () => {
      for (const id of [...sessions.keys()]) await stopProfile(id, true)
      await apiServer?.close().catch(() => undefined)
      db.close()
    },
    notify: changed,
    setNotifier: (notify) => {
      notifier = notify
    }
  }

  function blankDraft(fingerprint: ProfileInput['fingerprint']): ProfileInput {
    return {
      name: 'Profile',
      icon: 'mark-1',
      iconColor: 'moss',
      folderId: null,
      notes: '',
      proxyId: null,
      templateId: null,
      tagIds: [],
      extensionIds: [],
      startPages: [],
      openCheck: true,
      bookmarks: [],
      storage: store.defaultStorage(),
      fingerprint,
      requireProxy: 'inherit',
      protectFromApi: false,
      launchSwitches: '',
      oneTime: false
    }
  }
}

function draftToInput(draft: ProfileDraft): ProfileInput {
  return {
    name: draft.name,
    icon: draft.icon,
    iconColor: draft.iconColor,
    folderId: draft.folderId,
    notes: draft.notes,
    proxyId: draft.proxyId,
    templateId: draft.templateId,
    tagIds: draft.tagIds,
    extensionIds: draft.extensionIds,
    startPages: draft.startPages,
    openCheck: draft.openCheck,
    bookmarks: draft.bookmarks,
    storage: draft.storage,
    fingerprint: draft.fingerprint,
    requireProxy: draft.requireProxy,
    protectFromApi: draft.protectFromApi,
    launchSwitches: draft.launchSwitches,
    oneTime: draft.oneTime
  }
}

function removeProfileDir(root: string, id: string) {
  const paths = profilePaths(root, id)
  for (const target of [paths.userDataDir, paths.extensionDir, paths.lockFile]) {
    try {
      rmSync(target, { recursive: true, force: true })
    } catch {
      /* The folder may already be gone. */
    }
  }
}

export async function bootBackend(backend: Backend) {
  await backend.api.updateSettings({})
}

function applyApiProfilePatch(
  base: ProfileInput,
  body: Record<string, unknown>,
  store: ReturnType<typeof createStore>
): ProfileInput {
  let proxyId = base.proxyId
  if (body.proxyId === null || typeof body.proxyId === 'string') {
    proxyId = body.proxyId
  } else if (typeof body.proxy === 'string' && body.proxy.trim()) {
    const parsed = parseProxy(body.proxy)
    proxyId = store.createProxy({ name: `${parsed.host}:${parsed.port}`, parsed }).id
  }

  let fingerprint: Fingerprint = base.fingerprint
  if (body.fingerprint && typeof body.fingerprint === 'object') {
    const patch = body.fingerprint as Partial<Fingerprint>
    fingerprint = {
      ...base.fingerprint,
      ...patch,
      screen: patch.screen ? { ...base.fingerprint.screen, ...patch.screen } : base.fingerprint.screen,
      clientHints: patch.clientHints ? { ...base.fingerprint.clientHints, ...patch.clientHints } : base.fingerprint.clientHints
    }
  }

  const storage: StorageToggles =
    body.storage && typeof body.storage === 'object'
      ? { ...base.storage, ...(body.storage as Partial<StorageToggles>) }
      : base.storage

  const bookmarks: BookmarkEntry[] = Array.isArray(body.bookmarks)
    ? body.bookmarks.filter(
        (item): item is BookmarkEntry =>
          Boolean(item && typeof item === 'object' && typeof (item as BookmarkEntry).name === 'string' && typeof (item as BookmarkEntry).url === 'string')
      )
    : base.bookmarks

  const requireProxy: ProxyRequirement =
    body.requireProxy === 'inherit' || body.requireProxy === 'on' || body.requireProxy === 'off'
      ? body.requireProxy
      : base.requireProxy

  return {
    ...base,
    name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : base.name,
    icon: typeof body.icon === 'string' ? body.icon : base.icon,
    iconColor: typeof body.iconColor === 'string' ? body.iconColor : base.iconColor,
    folderId: body.folderId === null || typeof body.folderId === 'string' ? body.folderId : base.folderId,
    notes: typeof body.notes === 'string' ? body.notes : base.notes,
    proxyId,
    templateId: body.templateId === null || typeof body.templateId === 'string' ? body.templateId : base.templateId,
    tagIds: Array.isArray(body.tagIds) ? body.tagIds.filter((item): item is string => typeof item === 'string') : base.tagIds,
    extensionIds: Array.isArray(body.extensionIds)
      ? body.extensionIds.filter((item): item is string => typeof item === 'string')
      : base.extensionIds,
    startPages: Array.isArray(body.startPages)
      ? body.startPages.filter((item): item is string => typeof item === 'string')
      : base.startPages,
    openCheck: typeof body.openCheck === 'boolean' ? body.openCheck : base.openCheck,
    bookmarks,
    storage,
    fingerprint,
    requireProxy,
    protectFromApi: typeof body.protectFromApi === 'boolean' ? body.protectFromApi : base.protectFromApi,
    launchSwitches: typeof body.launchSwitches === 'string' ? body.launchSwitches : base.launchSwitches
  }
}
