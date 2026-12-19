import { useCallback, useEffect, useState } from 'react'
import type { Snapshot } from '../shared/bridge'
import type { ThemePreference } from '../shared/types'
import { themeStyle, themes } from '../shared/theme'
import { backend } from './api'
import { CheckView } from './views/check'
import { ExtensionsView } from './views/extensions'
import { ProfilesView } from './views/profiles'
import { ProxiesView } from './views/proxies'
import { SettingsView } from './views/settings'
import { TemplatesView } from './views/templates'
import { TrashView } from './views/trash'

const ROUTES = [
  ['profiles', 'Profiles'],
  ['proxies', 'Proxies'],
  ['templates', 'Templates'],
  ['extensions', 'Extensions'],
  ['trash', 'Trash'],
  ['check', 'Check'],
  ['settings', 'Settings']
] as const

type Route = (typeof ROUTES)[number][0]

export function App() {
  const [route, setRoute] = useState<Route>('profiles')
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const showError = useCallback((message: string | null) => {
    setError(message)
    if (message) setNotice(null)
  }, [])
  const showNotice = useCallback((message: string | null) => {
    setNotice(message)
    if (message) setError(null)
  }, [])
  const [theme, setTheme] = useState<ThemePreference>('system')

  const reload = useCallback(async () => {
    if (!window.silohaus) return
    const next = await backend().snapshot()
    setSnap(next)
    setTheme(next.settings.theme)
  }, [])

  useEffect(() => {
    if (!window.silohaus) return
    let stop = () => undefined as void
    reload().catch((reason: unknown) => showError(reason instanceof Error ? reason.message : 'Could not load Silohaus'))
    stop = backend().onEvent(() => {
      reload().catch(() => undefined)
    })
    return () => stop()
  }, [reload, showError])

  useTheme(theme)

  if (!window.silohaus) {
    return (
      <main className="empty">
        <h1>Silohaus</h1>
        <p>This window is not connected to the desktop app. Start it with <code>npm run dev</code>.</p>
      </main>
    )
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <SiloMark />
          <div>
            <strong>Silohaus</strong>
            <span>Local profiles</span>
          </div>
        </div>
        <nav className="nav" aria-label="Main">
          {ROUTES.map(([id, label]) => (
            <button key={id} type="button" aria-current={route === id ? 'page' : undefined} onClick={() => setRoute(id)}>
              {label}
              {id === 'trash' && snap ? <span className="sub">{snap.counts.trash}</span> : null}
            </button>
          ))}
        </nav>
        <div className="side-foot">{snap ? `Version ${snap.version}` : 'Loading'}</div>
      </aside>
      <section className="main">
        {notice ? <div className="banner ok" role="status">{notice}</div> : null}
        {error ? <div className="banner bad" role="alert">{error}</div> : null}
        {snap?.apiError ? <div className="banner bad">Local API: {snap.apiError}</div> : null}
        {!snap ? <p className="empty">Loading the local library…</p> : null}
        {snap && route === 'profiles' ? <ProfilesView snap={snap} onError={showError} onNotice={showNotice} /> : null}
        {snap && route === 'proxies' ? <ProxiesView snap={snap} onError={showError} onNotice={showNotice} /> : null}
        {snap && route === 'templates' ? <TemplatesView snap={snap} onError={showError} /> : null}
        {snap && route === 'extensions' ? <ExtensionsView snap={snap} onError={showError} /> : null}
        {snap && route === 'trash' ? <TrashView snap={snap} onError={showError} /> : null}
        {snap && route === 'check' ? <CheckView snap={snap} onError={showError} /> : null}
        {snap && route === 'settings' ? <SettingsView snap={snap} onError={showError} /> : null}
      </section>
    </div>
  )
}

function useTheme(preference: ThemePreference) {
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setSystemDark(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])
  useEffect(() => {
    const mode = preference === 'system' ? (systemDark ? 'dark' : 'light') : preference
    const root = document.documentElement
    root.dataset.theme = mode
    for (const [key, value] of Object.entries(themeStyle(themes[mode]))) root.style.setProperty(key, value)
  }, [preference, systemDark])
}

export function SiloMark() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <rect x="6" y="10" width="16" height="12" rx="2" fill="currentColor" />
      <path d="M8 10 L14 4 L20 10" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  )
}

export function MarkGlyph({ id }: { id: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      {id === 'arch' ? <path d="M3 14 V8 A6 6 0 0 1 15 8 V14" fill="none" stroke="#1c1915" strokeWidth="1.6" /> : null}
      {id === 'ring' ? <circle cx="9" cy="9" r="5" fill="none" stroke="#1c1915" strokeWidth="1.6" /> : null}
      {id === 'split' ? <path d="M4 5 H14 M4 9 H14 M4 13 H14" stroke="#1c1915" strokeWidth="1.6" /> : null}
      {id === 'silo' || (id !== 'arch' && id !== 'ring' && id !== 'split') ? (
        <>
          <path d="M4 15 V8 H14 V15" fill="none" stroke="#1c1915" strokeWidth="1.6" />
          <path d="M3 8 L9 3 L15 8" fill="none" stroke="#1c1915" strokeWidth="1.6" />
        </>
      ) : null}
    </svg>
  )
}

export function ProfileMark({ id, color }: { id: string; color: string }) {
  return (
    <span className="tile" style={{ background: swatch(color) }} aria-hidden="true">
      <MarkGlyph id={id} />
    </span>
  )
}

export function swatch(id: string): string {
  const colors: Record<string, string> = {
    clay: '#e7d3c4',
    moss: '#d5e2d6',
    sand: '#efe3c4',
    tide: '#d5e0ea',
    plum: '#e4d7ea',
    ink: '#d9d6d2'
  }
  return colors[id] ?? colors.moss
}

export function formatWhen(value: number | null): string {
  if (!value) return 'Never'
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(value)
}
