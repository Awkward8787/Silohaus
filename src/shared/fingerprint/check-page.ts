import { blocksUnproxiedUdp, engineSeed, FINGERPRINT_ENGINE_LABEL, HOST_RESOLVER_RULES } from './engine'
import type { Fingerprint } from '../types'

export interface PageConfig {
  seed: string
  userAgent: string
  platform: string
  languages: string[]
  cores: number
  deviceMemory: number
  maxTouchPoints: number
  clientHints: Fingerprint['clientHints']
  screen: { width: number; height: number; availHeight: number; scale: number; colorDepth: number }
  webglVendor: string
  webglRenderer: string
  canvasNoise: boolean
  audioNoise: boolean
  clientRectsNoise: boolean
  webrtc: Fingerprint['webrtc']
  exitIp: string | null
  fonts: string[]
  media: { videoIn: number; audioIn: number; audioOut: number }
  expected: {
    proxy: boolean
    exitIp: string | null
    exitCountry: string | null
    exitAsn: string | null
    exitIsp: string | null
    directIp: string | null
    directResolverIp: string | null
    directResolverAsn: string | null
    blockUnproxiedUdp: boolean
    timezone: string | null
    userAgent: string
    platform: string
    webglRenderer: string
    spoofGpu: boolean
    brand: string
    webrtc: Fingerprint['webrtc']
  }
  engineLabel: string
  fingerprintSeed: number
  blockUnproxiedUdp: boolean
  hostResolverRules: string
}

export function pageConfig(
  fp: Fingerprint,
  expected: {
    proxy: boolean
    exitIp: string | null
    exitCountry?: string | null
    exitAsn?: string | null
    exitIsp?: string | null
    directIp?: string | null
    directResolverIp?: string | null
    directResolverAsn?: string | null
    engineLabel?: string | null
  }
): PageConfig {
  const taskbar = fp.os === 'windows' ? 40 : 32
  return {
    seed: fp.seed,
    userAgent: fp.userAgent,
    platform: fp.platform,
    languages: fp.languages,
    cores: fp.cores,
    deviceMemory: fp.deviceMemory,
    maxTouchPoints: fp.maxTouchPoints,
    clientHints: fp.clientHints,
    screen: {
      width: fp.screen.width,
      height: fp.screen.height,
      availHeight: fp.screen.height - taskbar,
      scale: fp.screen.scale,
      colorDepth: 24
    },
    webglVendor: fp.webglVendor,
    webglRenderer: fp.webglRenderer,
    canvasNoise: fp.canvasNoise,
    audioNoise: fp.audioNoise,
    clientRectsNoise: fp.clientRectsNoise,
    webrtc: fp.webrtc,
    exitIp: expected.exitIp,
    fonts: fp.fonts,
    media: { videoIn: fp.videoIn, audioIn: fp.audioIn, audioOut: fp.audioOut },
    expected: {
      proxy: expected.proxy,
      exitIp: expected.exitIp,
      exitCountry: expected.exitCountry ?? null,
      exitAsn: expected.exitAsn ?? null,
      exitIsp: expected.exitIsp ?? null,
      directIp: expected.directIp ?? null,
      directResolverIp: expected.directResolverIp ?? null,
      directResolverAsn: expected.directResolverAsn ?? null,
      blockUnproxiedUdp: blocksUnproxiedUdp(fp, expected.proxy),
      timezone: fp.timezone || null,
      userAgent: fp.userAgent,
      platform: fp.clientHints.platform,
      webglRenderer: fp.webglRenderer,
      spoofGpu: fp.spoofGpu !== false,
      brand: fp.brand || 'Chrome',
      webrtc: fp.webrtc
    },
    engineLabel: expected.engineLabel || FINGERPRINT_ENGINE_LABEL,
    fingerprintSeed: engineSeed(fp),
    blockUnproxiedUdp: blocksUnproxiedUdp(fp),
    hostResolverRules: expected.proxy ? HOST_RESOLVER_RULES : ''
  }
}

export function renderCheckConfigScript(config: PageConfig): string {
  const json = JSON.stringify(config).replaceAll('<', '\\u003c')
  return `window.__SILOHAUS_CHECK__ = ${json};\n`
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export function renderCheckPage(config: PageConfig): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Proxy and fingerprint</title>
  <style>
    :root { color-scheme: light dark; --bg: #f3f1eb; --ink: #1c1915; --muted: #5c564c; --surface: #fffcf8; --line: #e3ddd3; --ok: #0e5c34; --bad: #8e2424; --warn: #7a4206; }
    @media (prefers-color-scheme: dark) {
      :root { --bg: #12110f; --ink: #f4efe6; --muted: #d2cbc0; --surface: #1c1b18; --line: #3a362f; --ok: #9ed8b4; --bad: #f3b2ac; --warn: #f0c27a; }
    }
    body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.45 system-ui, "Segoe UI", sans-serif; }
    main { max-width: 760px; margin: 0 auto; padding: 32px 20px 64px; }
    h1 { font-size: 28px; line-height: 1.2; margin: 0 0 8px; }
    .lede { color: var(--muted); margin: 0 0 20px; }
    .summary { font-size: 20px; font-weight: 600; padding: 14px 16px; border: 1px solid var(--line); background: var(--surface); }
    .summary.pass { color: var(--ok); } .summary.fail { color: var(--bad); } .summary.incomplete { color: var(--warn); }
    article { margin-top: 12px; padding: 12px 16px; background: var(--surface); border: 1px solid var(--line); }
    h2 { font-size: 15px; margin: 0; }
    p { margin: 4px 0 0; }
    .state { font-weight: 600; }
    .pass .state { color: var(--ok); } .fail .state { color: var(--bad); } .warning .state { color: var(--warn); } .unreachable .state, .not_run .state, .info .state { color: var(--muted); }
  </style>
</head>
<body>
  <main>
    <h1>Proxy and fingerprint</h1>
    <p class="lede" id="lede">These readings come from this browser window. Engine ${escapeHtml(config.engineLabel)}. Seed ${config.fingerprintSeed}.</p>
    <section id="summary" class="summary incomplete">Checking this window…</section>
    <section id="checks"></section>
  </main>
  <script src="config.js"></script>
  <script src="engine.js"></script>
  <script src="check.js"></script>
</body>
</html>`
}
