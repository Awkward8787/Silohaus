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
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 4000)
    return () => window.clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    setError(null)
  }, [route])
  useEffect(() => {
    if (!window.silohaus) return
    return backend().onCommand((command) => {
      if (command === 'settings') setRoute('settings')
      else if (command === 'check-proxies') setRoute('proxies')
      else if (command === 'new-profile') window.dispatchEvent(new Event('silohaus-new-profile'))
      else if (command.startsWith('theme:')) {
        const next = command.slice('theme:'.length) as ThemePreference
        void backend().updateSettings({ theme: next }).then(() => setTheme(next))
      }
    })
  }, [])
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const meta = event.metaKey || event.ctrlKey
      if (!meta) return
      if (event.key.toLowerCase() === 'n') {
        event.preventDefault()
        setRoute('profiles')
        window.dispatchEvent(new Event('silohaus-new-profile'))
      } else if (event.key.toLowerCase() === 'f') {
        const search = document.querySelector<HTMLInputElement>('input.search')
        if (search) {
          event.preventDefault()
          search.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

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
              {id === 'trash' && snap ? <span className="sub" aria-label={`${snap.counts.trash} in trash`}>{snap.counts.trash}</span> : null}
            </button>
          ))}
        </nav>
        <div className="side-foot">{snap ? `Version ${snap.version}` : 'Loading'}</div>
      </aside>
      <section className="main">
        {notice ? <div className="toast" role="status"><span>{notice}</span><button className="btn-quiet" type="button" onClick={() => setNotice(null)}>Dismiss</button></div> : null}
        {error ? <div className="banner bad" role="alert"><span>{error}</span><button className="btn-quiet" type="button" onClick={() => setError(null)}>Dismiss</button></div> : null}
        {snap?.apiError ? <div className="banner bad">Local API: {snap.apiError}</div> : null}
        {!snap ? <p className="empty">Loading the local library…</p> : null}
        {snap && route === 'profiles' ? <ProfilesView snap={snap} onError={showError} onNotice={showNotice} /> : null}
        {snap && route === 'proxies' ? <ProxiesView snap={snap} onError={showError} onNotice={showNotice} /> : null}
        {snap && route === 'templates' ? <TemplatesView snap={snap} onError={showError} onNotice={showNotice} /> : null}
        {snap && route === 'extensions' ? <ExtensionsView snap={snap} onError={showError} onNotice={showNotice} /> : null}
        {snap && route === 'trash' ? <TrashView snap={snap} onError={showError} onNotice={showNotice} /> : null}
        {snap && route === 'check' ? <CheckView snap={snap} onError={showError} /> : null}
        {snap && route === 'settings' ? <SettingsView snap={snap} onError={showError} onNotice={showNotice} /> : null}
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
    <svg width="32" height="32" viewBox="0 0 1024 1024" aria-hidden="true">
      <defs>
        <radialGradient id="silohaus-bg" cx="50%" cy="36%" r="78%"><stop offset="0" stopColor="#121722" /><stop offset="1" stopColor="#0A0C10" /></radialGradient>
        <linearGradient id="silohaus-lit" x1="0" y1="0" x2="0.25" y2="1"><stop offset="0" stopColor="#F4F7FB" /><stop offset="0.5" stopColor="#E8EDF5" /><stop offset="1" stopColor="#C3CDDD" /></linearGradient>
        <linearGradient id="silohaus-shade" x1="1" y1="1" x2="0.75" y2="0"><stop offset="0" stopColor="#D5DDEA" /><stop offset="1" stopColor="#9FADC4" /></linearGradient>
        <linearGradient id="silohaus-cob" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6EA0FF" /><stop offset="1" stopColor="#3B76F0" /></linearGradient>
      </defs>
      <rect width="1024" height="1024" fill="url(#silohaus-bg)" />
      <path d="M 272.00 346.00 A 170.00 170.00 0 0 1 442.00 176.00 L 708.00 176.00 A 44.00 44.00 0 0 1 752.00 220.00 L 752.00 302.00 A 10.00 10.00 0 0 1 742.00 312.00 L 424.00 312.00 A 16.00 16.00 0 0 0 408.00 328.00 L 408.00 428.00 A 16.00 16.00 0 0 0 424.00 444.00 L 493.00 444.00 A 10.00 10.00 0 0 1 503.00 454.00 L 503.00 570.00 A 10.00 10.00 0 0 1 493.00 580.00 L 316.00 580.00 A 44.00 44.00 0 0 1 272.00 536.00 Z" fill="url(#silohaus-lit)" />
      <g transform="rotate(180 512.0 512.0)"><path d="M 272.00 346.00 A 170.00 170.00 0 0 1 442.00 176.00 L 708.00 176.00 A 44.00 44.00 0 0 1 752.00 220.00 L 752.00 302.00 A 10.00 10.00 0 0 1 742.00 312.00 L 424.00 312.00 A 16.00 16.00 0 0 0 408.00 328.00 L 408.00 428.00 A 16.00 16.00 0 0 0 424.00 444.00 L 493.00 444.00 A 10.00 10.00 0 0 1 503.00 454.00 L 503.00 570.00 A 10.00 10.00 0 0 1 493.00 580.00 L 316.00 580.00 A 44.00 44.00 0 0 1 272.00 536.00 Z" fill="url(#silohaus-shade)" /></g>
      <rect x="497.00" y="444.00" width="30.00" height="136.00" rx="6.60" fill="url(#silohaus-cob)" />
    </svg>
  )
}

export function MarkGlyph({ id }: { id: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      {id === 'arch' ? <path d="M3 14 V8 A6 6 0 0 1 15 8 V14" fill="none" stroke="currentColor" strokeWidth="1.6" /> : null}
      {id === 'ring' ? <circle cx="9" cy="9" r="5" fill="none" stroke="currentColor" strokeWidth="1.6" /> : null}
      {id === 'split' ? <path d="M4 5 H14 M4 9 H14 M4 13 H14" stroke="currentColor" strokeWidth="1.6" /> : null}
      {id === 'silo' || (id !== 'arch' && id !== 'ring' && id !== 'split') ? (
        <>
          <path d="M4 15 V8 H14 V15" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M3 8 L9 3 L15 8" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </>
      ) : null}
    </svg>
  )
}

export function swatchClass(id: string): string {
  const known = ['clay', 'moss', 'sand', 'tide', 'plum', 'ink']
  return `swatch-${known.includes(id) ? id : 'moss'}`
}

export function ProfileMark({ id, color }: { id: string; color: string }) {
  return (
    <span className={`tile ${swatchClass(color)}`} aria-hidden="true">
      <MarkGlyph id={id} />
    </span>
  )
}

export function formatWhen(value: number | null): string {
  if (!value) return 'Never'
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(value)
}
