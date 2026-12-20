export type OsKind = 'windows' | 'macos-intel' | 'macos-arm'
export type ProxyProtocol = 'http' | 'https' | 'socks4' | 'socks5'
export type WebRtcPolicy = 'ip' | 'real' | 'disable-udp' | 'disabled'
export type EngineBrand = 'Chrome' | 'Edge' | 'Opera' | 'Vivaldi'
export type GeoMode = 'ip' | 'system' | 'manual'
export type GuardMode = 'block' | 'warn'
export type ProxyRequirement = 'inherit' | 'on' | 'off'
export type ThemePreference = 'system' | 'light' | 'dark'
export type ProxyFreshness = 'verified' | 'failed' | 'unchecked' | 'stale'
export type FailureReason =
  | 'timeout'
  | 'auth'
  | 'refused'
  | 'dns'
  | 'direct_match'
  | 'direct_unknown'
  | 'http'
  | 'empty'
  | 'forwarder'
  | 'unknown'

export interface BrandVersion {
  brand: string
  version: string
}

export interface ClientHints {
  brands: BrandVersion[]
  fullVersionList: BrandVersion[]
  fullVersion: string
  platform: string
  platformVersion: string
  architecture: string
  bitness: string
  model: string
  mobile: boolean
  wow64: boolean
}

export interface ScreenSpec {
  id: string
  width: number
  height: number
  scale: number
}

export interface Fingerprint {
  os: OsKind
  osVersion: string
  seed: string
  fingerprintSeed: number
  brand: EngineBrand
  brandVersion: string
  spoofCanvas: boolean
  spoofAudio: boolean
  spoofGpu: boolean
  spoofFonts: boolean
  spoofClientRects: boolean
  blockUnproxiedUdp: boolean
  userAgent: string
  chromeVersion: string
  clientHints: ClientHints
  locale: string
  localeMode: GeoMode
  languages: string[]
  timezone: string
  timezoneMode: GeoMode
  geolocationMode: GeoMode
  latitude: number | null
  longitude: number | null
  screen: ScreenSpec
  cores: number
  ramGb: number
  deviceMemory: number
  webglVendor: string
  webglRenderer: string
  canvasNoise: boolean
  audioNoise: boolean
  clientRectsNoise: boolean
  webrtc: WebRtcPolicy
  fonts: string[]
  videoIn: number
  audioIn: number
  audioOut: number
  platform: string
  maxTouchPoints: number
}

export interface ParsedProxy {
  protocol: ProxyProtocol
  host: string
  port: number
  username?: string
  password?: string
}

export interface CookieRecord {
  domain: string
  name: string
  value: string
  path: string
  expires: number
  httpOnly: boolean
  secure: boolean
  sameSite: 'Lax' | 'Strict' | 'None'
}

export interface BookmarkEntry {
  name: string
  url: string
}

export interface StorageToggles {
  cookies: boolean
  passwords: boolean
  extensions: boolean
  localStorage: boolean
  history: boolean
  bookmarks: boolean
  serviceWorkers: boolean
}

export type DnsVerdict = 'pass' | 'info' | 'warn' | 'leak' | 'unreachable'

export interface DnsLeakResult {
  verdict: DnsVerdict
  resolverIp: string | null
  resolverCountry: string | null
  resolverAsn: string | null
  endpoint: string | null
  detail: string
  error: string | null
}

export interface CheckResult {
  ok: boolean
  checkedAt: number
  exitIp: string | null
  country: string | null
  region: string | null
  city: string | null
  isp: string | null
  asn: string | null
  dns: DnsLeakResult | null
  timezone: string | null
  latitude: number | null
  longitude: number | null
  latencyMs: number | null
  protocol: ProxyProtocol
  failureReason: FailureReason | null
  failureDetail: string | null
  matchesDirect: boolean | null
  endpoint: string | null
}

export interface Settings {
  theme: ThemePreference
  apiEnabled: boolean
  apiPort: number
  apiToken: string
  requireProxy: boolean
  guardMode: GuardMode
  trashHours: number
  checkTimeoutMs: number
  recheckMinutes: number
  compareDirectIp: boolean
  chromiumPath: string
  pageSize: 10 | 25 | 50 | 100
  columns: string[]
  columnWidths: Record<string, number>
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  apiEnabled: true,
  apiPort: 58888,
  apiToken: '',
  requireProxy: true,
  guardMode: 'block',
  trashHours: 72,
  checkTimeoutMs: 5000,
  recheckMinutes: 5,
  compareDirectIp: true,
  chromiumPath: '',
  pageSize: 25,
  columns: ['status', 'name', 'proxy', 'tags', 'folder', 'launched', 'action'],
  columnWidths: {}
}

export const COLUMN_OPTIONS = [
  { id: 'status', label: 'Status' },
  { id: 'name', label: 'Name' },
  { id: 'proxy', label: 'Proxy' },
  { id: 'tags', label: 'Tags' },
  { id: 'folder', label: 'Folder' },
  { id: 'launched', label: 'Last launch' },
  { id: 'created', label: 'Created' },
  { id: 'os', label: 'OS' },
  { id: 'notes', label: 'Notes' },
  { id: 'launches', label: 'Launches' },
  { id: 'cookies', label: 'Cookies' },
  { id: 'id', label: 'ID' },
  { id: 'action', label: 'Start' }
] as const
