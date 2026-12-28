import type { ProfileSummary } from './profiles/query'
import type {
  BookmarkEntry,
  CheckResult,
  FailureReason,
  Fingerprint,
  ProxyFreshness,
  ProxyProtocol,
  ProxyRequirement,
  Settings,
  StorageToggles
} from './types'

export interface ProfileListItem extends ProfileSummary {
  icon: string
  iconColor: string
  proxyLabel: string | null
  proxyFreshness: ProxyFreshness
  live: 'checking' | 'ok' | 'lost' | 'direct' | null
  exitIp: string | null
  country: string | null
  starting: boolean
}

export interface LicenseView {
  state: 'dev' | 'active' | 'grace' | 'readonly' | 'missing'
  email: string | null
  keyHint: string | null
  expiresAt: number | null
  message: string
  readonly: boolean
  renewUrl: string
}

export interface UpdateView {
  state: 'unavailable' | 'current' | 'available' | 'error'
  message: string
  version?: string
}

export interface ProfileDetail {
  id: string
  name: string
  icon: string
  iconColor: string
  folderId: string | null
  notes: string
  proxyId: string | null
  templateId: string | null
  tagIds: string[]
  extensionIds: string[]
  startPages: string[]
  openCheck: boolean
  bookmarks: BookmarkEntry[]
  storage: StorageToggles
  fingerprint: Fingerprint
  passwordSet: boolean
  requireProxy: ProxyRequirement
  protectFromApi: boolean
  launchSwitches: string
  trashedAt: number | null
  createdAt: number
  updatedAt: number
  lastLaunchAt: number | null
  launchCount: number
  oneTime: boolean
  lastError: string | null
  cookieCount: number
}

export type ProfileDraft = Omit<ProfileDetail, 'id' | 'passwordSet' | 'trashedAt' | 'createdAt' | 'updatedAt' | 'lastLaunchAt' | 'launchCount' | 'lastError' | 'cookieCount'>

export interface ProxyView {
  id: string
  name: string
  protocol: ProxyProtocol
  host: string
  port: number
  username: string | null
  hasPassword: boolean
  changeIpUrl: string | null
  usage: number
  check: CheckResult | null
}

export interface FolderView { id: string; name: string }
export interface TagView { id: string; name: string; color: string }
export interface ExtensionView { id: string; name: string; source: 'unpacked' | 'store'; path: string | null; storeId: string | null }
export interface CookieRobotView {
  ok: boolean
  visited: string[]
  failed: Array<{ url: string; error: string }>
  cookiesCollected: number
  message?: string
}

export interface TemplateView {
  id: string
  name: string
  active: boolean
  body: {
    os?: Fingerprint['os']
    osVersion?: string
    proxyMode: 'none' | 'specific' | 'random'
    proxyId?: string
    proxyIds?: string[]
    tagIds: string[]
    folderId?: string | null
    startPages: string[]
    openCheck: boolean
    notes?: string
    bookmarks?: BookmarkEntry[]
    extensionIds?: string[]
    storage?: Partial<StorageToggles>
    fingerprint?: Partial<Fingerprint>
    requireProxy?: ProxyRequirement
    protectFromApi?: boolean
    launchSwitches?: string
  }
}

export interface Snapshot {
  version: string
  profiles: ProfileListItem[]
  trash: ProfileListItem[]
  proxies: ProxyView[]
  folders: FolderView[]
  tags: TagView[]
  extensions: ExtensionView[]
  templates: TemplateView[]
  settings: Settings
  counts: { profiles: number; running: number; trash: number; proxies: number }
  apiError: string | null
  engine: { label: string; version: string | null; path: string | null }
  license: LicenseView
}

export interface LaunchResponse {
  ok: boolean
  action?: 'block' | 'confirm'
  message?: string
  profileId?: string
  wsEndpoint?: string
  debugPort?: number
  exitIp?: string | null
  country?: string | null
  failureReason?: FailureReason | null
}

export interface BulkPatch {
  addTagIds?: string[]
  removeTagIds?: string[]
  folderId?: string | null
  proxyId?: string | null
}

export interface SilohausApi {
  snapshot(): Promise<Snapshot>
  getProfile(id: string): Promise<ProfileDetail | null>
  saveProfile(draft: ProfileDraft, id?: string, password?: string): Promise<ProfileDetail>
  cloneProfile(id: string): Promise<ProfileDetail>
  trash(ids: string[]): Promise<void>
  restore(ids: string[]): Promise<void>
  purge(): Promise<number>
  bulk(ids: string[], patch: BulkPatch): Promise<void>
  start(id: string, launchAnyway?: boolean, password?: string): Promise<LaunchResponse>
  stop(id: string, force?: boolean): Promise<void>
  startMany(ids: string[]): Promise<LaunchResponse[]>
  stopMany(ids: string[]): Promise<void>
  licenseStatus(): Promise<LicenseView>
  activateLicense(input: { email: string; key?: string; deviceName?: string }): Promise<LicenseView>
  refreshLicense(): Promise<LicenseView>
  checkForUpdates(): Promise<UpdateView>
  exportProfiles(ids: string[]): Promise<string>
  setPassword(id: string, password: string | null): Promise<void>
  importCookies(id: string, text: string): Promise<number>
  exportCookies(id: string, format: 'json' | 'mozilla' | 'netscape', password: string): Promise<string>
  cookieRobot(id: string, input: { urls: string[]; dwellMs?: number; headless?: boolean; password?: string }): Promise<CookieRobotView>
  saveProxy(input: { id?: string; name: string; raw: string; changeIpUrl?: string; keepPassword?: boolean }): Promise<ProxyView>
  importProxies(text: string, namePrefix?: string): Promise<{ added: number; errors: string[] }>
  deleteProxies(ids: string[]): Promise<void>
  checkProxies(ids: string[], compareDirect: boolean): Promise<CheckResult[]>
  checkText(raw: string, compareDirect: boolean): Promise<CheckResult>
  changeIp(id: string): Promise<CheckResult>
  directIp(): Promise<string | null>
  createFolder(name: string): Promise<FolderView>
  createTag(name: string, color: string): Promise<TagView>
  deleteTag(id: string): Promise<void>
  saveTemplate(input: { id?: string; name: string; active: boolean; body: TemplateView['body'] }): Promise<TemplateView>
  deleteTemplate(id: string): Promise<void>
  addExtensionPath(name: string, path: string): Promise<ExtensionView>
  addExtensionStore(input: string): Promise<ExtensionView>
  deleteExtension(id: string): Promise<void>
  pickExtension(): Promise<string | null>
  updateSettings(patch: Partial<Settings>): Promise<Settings>
  regenerateToken(): Promise<string>
  onEvent(listener: () => void): () => void
  onCommand(listener: (command: string) => void): () => void
}
