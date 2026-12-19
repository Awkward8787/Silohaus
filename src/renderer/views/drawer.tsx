import { useEffect, useRef, useState } from 'react'
import type { ProfileDetail, ProfileDraft, Snapshot } from '../../shared/bridge'
import { CORES, OS_VERSIONS, SCREENS, chromeDeviceMemory } from '../../shared/fingerprint/catalog'
import { newFingerprintSeed } from '../../shared/fingerprint/engine'
import { generateFingerprint } from '../../shared/fingerprint/generate'
import type { Fingerprint, OsKind } from '../../shared/types'
import { backend } from '../api'
import { MarkGlyph, swatch } from '../App'

const TABS = ['General', 'Proxy', 'Fingerprint', 'Storage', 'Cookies', 'Extensions', 'Security'] as const
const COLORS = ['clay', 'moss', 'sand', 'tide', 'plum', 'ink']
const MARKS = ['silo', 'arch', 'ring', 'split']

export function ProfileDrawer({ snap, profileId, onClose, onError, onNotice }: { snap: Snapshot; profileId: string | null; onClose: () => void; onError: (message: string | null) => void; onNotice: (message: string | null) => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>('General')
  const [draft, setDraft] = useState<ProfileDraft | null>(null)
  const [password, setPassword] = useState('')
  const [cookieText, setCookieText] = useState('')
  const [folderName, setFolderName] = useState('')
  const [tagName, setTagName] = useState('')
  const dialogRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!profileId) {
      setDraft(blank(generateFingerprint({ os: 'windows' })))
      return
    }
    void backend().getProfile(profileId).then((profile) => {
      if (profile) setDraft(toDraft(profile))
    })
  }, [profileId])

  useEffect(() => {
    const root = dialogRef.current
    if (!root) return
    const focusable = () =>
      [...root.querySelectorAll<HTMLElement>('button, input, select, textarea, [href], [tabindex]:not([tabindex="-1"])')].filter((item) => !item.hasAttribute('disabled'))
    focusable()[0]?.focus()
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
      if (event.key !== 'Tab') return
      const items = focusable()
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    root.addEventListener('keydown', onKey)
    return () => root.removeEventListener('keydown', onKey)
  }, [onClose, tab, draft])

  if (!draft) return null
  const fp = draft.fingerprint

  function patch(partial: Partial<ProfileDraft>) {
    setDraft({ ...draft!, ...partial })
  }
  function patchFp(partial: Partial<Fingerprint>) {
    patch({ fingerprint: { ...fp, ...partial, deviceMemory: chromeDeviceMemory(partial.ramGb ?? fp.ramGb) } })
  }

  async function save() {
    try {
      const saved = await backend().saveProfile(draft!, profileId ?? undefined)
      if (password) await backend().setPassword(saved.id, password)
      onClose()
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Could not save the profile')
    }
  }

  return (
    <div className="scrim" onMouseDown={onClose}>
      <aside ref={dialogRef} className="drawer" role="dialog" aria-modal="true" aria-label={profileId ? 'Edit profile' : 'New profile'} onMouseDown={(event) => event.stopPropagation()}>
        <header>
          <h2>{profileId ? draft.name : 'New profile'}</h2>
          <div className="actions">
            <button className="btn-quiet" type="button" onClick={onClose}>Cancel</button>
            <button className="btn" type="button" onClick={() => void save()}>Save</button>
          </div>
        </header>
        <div className="tabs" role="tablist">
          {TABS.map((item, index) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={tab === item}
              tabIndex={tab === item ? 0 : -1}
              onClick={() => setTab(item)}
              onKeyDown={(event) => {
                if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return
                event.preventDefault()
                const next = event.key === 'ArrowRight' ? (index + 1) % TABS.length : event.key === 'ArrowLeft' ? (index - 1 + TABS.length) % TABS.length : event.key === 'Home' ? 0 : TABS.length - 1
                setTab(TABS[next])
                event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
              }}
            >{item}</button>
          ))}
        </div>
        <div className="panel">
          {tab === 'General' ? (
            <>
              <label className="field"><span>Name</span><input id="profile-name" value={draft.name} onChange={(event) => patch({ name: event.target.value })} /></label>
              <div className="field"><span>Icon</span><div className="marks">{MARKS.map((mark) => COLORS.map((color) => (
                <button key={`${mark}-${color}`} type="button" className="mark" style={{ background: swatch(color) }} aria-pressed={draft.icon === mark && draft.iconColor === color} aria-label={`${mark} ${color}`} onClick={() => patch({ icon: mark, iconColor: color })}>
                  <MarkGlyph id={mark} />
                </button>
              )))}</div></div>
              <label className="field"><span>Folder</span>
                <select value={draft.folderId ?? ''} onChange={(event) => patch({ folderId: event.target.value || null })}>
                  <option value="">No folder</option>
                  {snap.folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
                </select>
              </label>
              <div className="row2">
                <input aria-label="New folder" value={folderName} placeholder="New folder" onChange={(event) => setFolderName(event.target.value)} />
                <button className="btn-quiet" type="button" onClick={() => void backend().createFolder(folderName).then(() => setFolderName(''))}>Add folder</button>
              </div>
              <div className="field"><span>Tags</span>
                {snap.tags.map((tag) => (
                  <label key={tag.id} className="checkline">
                    <input type="checkbox" checked={draft.tagIds.includes(tag.id)} onChange={(event) => patch({ tagIds: event.target.checked ? [...draft.tagIds, tag.id] : draft.tagIds.filter((id) => id !== tag.id) })} />
                    <span>{tag.name}</span>
                  </label>
                ))}
                <div className="row2">
                  <input aria-label="New tag" value={tagName} placeholder="New tag" onChange={(event) => setTagName(event.target.value)} />
                  <button className="btn-quiet" type="button" onClick={() => void backend().createTag(tagName, '#d5e2d6').then(() => setTagName(''))}>Add tag</button>
                </div>
              </div>
              <label className="field"><span>Notes</span><textarea rows={4} value={draft.notes} onChange={(event) => patch({ notes: event.target.value })} /></label>
              <label className="field"><span>Start pages, one URL per line</span>
                <textarea rows={4} value={draft.startPages.join('\n')} onChange={(event) => patch({ startPages: event.target.value.split('\n').map((line) => line.trim()).filter(Boolean).slice(0, 20) })} />
              </label>
              <label className="checkline"><input type="checkbox" checked={draft.openCheck} onChange={(event) => patch({ openCheck: event.target.checked })} /><span>Open the proxy and fingerprint check when this profile starts</span></label>
              <label className="field"><span>Bookmarks, one per line as name::https://…</span>
                <textarea rows={4} value={draft.bookmarks.map((item) => `${item.name}::${item.url}`).join('\n')} onChange={(event) => patch({ bookmarks: event.target.value.split('\n').map(parseBookmark).filter((item): item is { name: string; url: string } => item !== null).slice(0, 100) })} />
              </label>
            </>
          ) : null}
          {tab === 'Proxy' ? (
            <>
              <label className="field"><span>Saved proxy</span>
                <select value={draft.proxyId ?? ''} onChange={(event) => patch({ proxyId: event.target.value || null })}>
                  <option value="">No proxy</option>
                  {snap.proxies.map((proxy) => <option key={proxy.id} value={proxy.id}>{proxy.name} · {proxy.host}:{proxy.port}</option>)}
                </select>
              </label>
              <label className="field"><span>Require a working proxy</span>
                <select value={draft.requireProxy} onChange={(event) => patch({ requireProxy: event.target.value as ProfileDraft['requireProxy'] })}>
                  <option value="inherit">Use the setting in Settings</option>
                  <option value="on">On for this profile</option>
                  <option value="off">Off for this profile</option>
                </select>
                <p className="help">When this is on, Silohaus checks the proxy through the local forwarder before the window opens.</p>
              </label>
            </>
          ) : null}
          {tab === 'Fingerprint' ? (
            <>
              <div className="row2">
                <label className="field"><span>Operating system</span>
                  <select disabled={Boolean(profileId)} value={fp.os} onChange={(event) => patch({ fingerprint: generateFingerprint({ os: event.target.value as OsKind }) })}>
                    <option value="windows">Windows</option>
                    <option value="macos-intel">macOS Intel</option>
                    <option value="macos-arm">macOS Apple silicon</option>
                  </select>
                </label>
                <label className="field"><span>OS version</span>
                  <select disabled={Boolean(profileId)} value={fp.osVersion} onChange={(event) => patchFp({ osVersion: event.target.value, clientHints: { ...fp.clientHints, platformVersion: OS_VERSIONS[fp.os].find((item) => item.id === event.target.value)?.platformVersion ?? fp.clientHints.platformVersion } })}>
                    {OS_VERSIONS[fp.os].map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                  </select>
                </label>
              </div>
              <p className="help">Engine: {snap.engine.label}. The seed is applied by that browser.{profileId ? ' The operating system stays fixed after the profile is created.' : ''}</p>
              <label className="field"><span>Engine seed</span><input readOnly value={String(fp.fingerprintSeed || '')} /></label>
              <div className="actions">
                <button className="btn-quiet" type="button" onClick={() => patchFp({ fingerprintSeed: newFingerprintSeed() })}>New seed</button>
                <button className="btn-quiet" type="button" onClick={() => patch({ fingerprint: { ...generateFingerprint({ os: fp.os, osVersion: fp.osVersion }), timezoneMode: fp.timezoneMode, localeMode: fp.localeMode, geolocationMode: fp.geolocationMode, webrtc: fp.webrtc, blockUnproxiedUdp: fp.blockUnproxiedUdp, spoofCanvas: fp.spoofCanvas, spoofAudio: fp.spoofAudio, spoofGpu: fp.spoofGpu, spoofFonts: fp.spoofFonts, spoofClientRects: fp.spoofClientRects, brand: fp.brand, brandVersion: fp.brandVersion } })}>Regenerate fingerprint</button>
              </div>
              <div className="row2">
                <label className="field"><span>Brand</span>
                  <select value={fp.brand || 'Chrome'} onChange={(event) => patchFp({ brand: event.target.value as Fingerprint['brand'] })}>
                    <option>Chrome</option>
                    <option>Edge</option>
                    <option>Opera</option>
                    <option>Vivaldi</option>
                  </select>
                </label>
                <label className="field"><span>Brand version</span><input value={fp.brandVersion || ''} onChange={(event) => patchFp({ brandVersion: event.target.value })} /></label>
              </div>
              <label className="field"><span>Screen</span>
                <select value={fp.screen.id} onChange={(event) => patchFp({ screen: SCREENS[fp.os].find((item) => item.id === event.target.value) ?? fp.screen })}>
                  {SCREENS[fp.os].map((item) => <option key={item.id} value={item.id}>{item.width}×{item.height} @{item.scale}</option>)}
                </select>
              </label>
              <ModeFields draft={draft} patchFp={patchFp} />
              <label className="field"><span>CPU cores</span>
                <select value={fp.cores} onChange={(event) => patchFp({ cores: Number(event.target.value) })}>
                  {CORES[fp.os].map((count) => <option key={count} value={count}>{count}</option>)}
                </select>
              </label>
              <p className="help">Device memory is 8, 16, or 32 GB, chosen from the engine seed. WebGL and GPU strings are also derived from that seed.</p>
              <label className="checkline"><input type="checkbox" checked={fp.spoofCanvas !== false} onChange={(event) => patchFp({ spoofCanvas: event.target.checked })} /><span>Spoof canvas</span></label>
              <label className="checkline"><input type="checkbox" checked={fp.spoofGpu !== false} onChange={(event) => patchFp({ spoofGpu: event.target.checked })} /><span>Spoof WebGL and GPU</span></label>
              <label className="checkline"><input type="checkbox" checked={fp.spoofAudio !== false} onChange={(event) => patchFp({ spoofAudio: event.target.checked })} /><span>Spoof audio</span></label>
              <label className="checkline"><input type="checkbox" checked={fp.spoofFonts !== false} onChange={(event) => patchFp({ spoofFonts: event.target.checked })} /><span>Spoof fonts</span></label>
              <label className="checkline"><input type="checkbox" checked={fp.spoofClientRects !== false} onChange={(event) => patchFp({ spoofClientRects: event.target.checked })} /><span>Spoof ClientRects</span></label>
              <p className="help">Unchecked surfaces are passed as --disable-spoofing and report the real value. A proxy always blocks unproxied UDP.</p>
            </>
          ) : null}
          {tab === 'Storage' ? (
            <>
              <p className="help">Storage stays in this profile’s folder. Turning cookies or saved passwords off asks Chrome to block them. History and service workers remain in the folder either way.</p>
              {(['cookies', 'passwords'] as const).map((key) => (
                <label key={key} className="checkline">
                  <input type="checkbox" checked={draft.storage[key]} onChange={(event) => patch({ storage: { ...draft.storage, [key]: event.target.checked } })} />
                  <span>{key}</span>
                </label>
              ))}
            </>
          ) : null}
          {tab === 'Cookies' ? (
            <>
              <p className="help">{draft ? '' : ''}Paste JSON, Mozilla raw JSON, or a Netscape cookie file. {profileId ? `${draft.name} has ${cookieCount(snap, profileId)} stored cookies.` : 'Save the profile before importing.'}</p>
              <textarea rows={8} value={cookieText} aria-label="Cookie import" onChange={(event) => setCookieText(event.target.value)} />
              <div className="actions">
                <button className="btn" type="button" disabled={!profileId} onClick={() => void backend().importCookies(profileId!, cookieText).then((count) => onNotice(`Imported ${count} cookies`))}>Import</button>
                <button className="btn-quiet" type="button" disabled={!profileId} onClick={() => void backend().exportCookies(profileId!, 'json', password)}>Export JSON</button>
                <button className="btn-quiet" type="button" disabled={!profileId} onClick={() => void backend().exportCookies(profileId!, 'netscape', password)}>Export Netscape</button>
              </div>
            </>
          ) : null}
          {tab === 'Extensions' ? (
            <>
              <p className="help">Silohaus loads its own fingerprint script in every profile. Extensions you add here are loaded in addition.</p>
              {snap.extensions.map((extension) => (
                <label key={extension.id} className="checkline">
                  <input type="checkbox" checked={draft.extensionIds.includes(extension.id)} onChange={(event) => patch({ extensionIds: event.target.checked ? [...draft.extensionIds, extension.id] : draft.extensionIds.filter((id) => id !== extension.id) })} />
                  <span>{extension.name}{extension.path ? '' : ' · folder not set'}</span>
                </label>
              ))}
            </>
          ) : null}
          {tab === 'Security' ? (
            <>
              <label className="field"><span>Profile password</span><input type="password" value={password} autoComplete="new-password" placeholder={profileId ? 'Enter to change. Leave blank to keep.' : 'Optional'} onChange={(event) => setPassword(event.target.value)} /></label>
              <p className="help">The password locks cookie export. Proxy passwords and stored cookies are encrypted with the operating system keychain when it is available.</p>
              <label className="field"><span>Extra Chrome switches</span><input value={draft.launchSwitches} onChange={(event) => patch({ launchSwitches: event.target.value })} /></label>
              <label className="checkline"><input type="checkbox" checked={draft.protectFromApi} onChange={(event) => patch({ protectFromApi: event.target.checked })} /><span>Refuse API actions that would trash this profile</span></label>
            </>
          ) : null}
        </div>
      </aside>
    </div>
  )
}

function ModeFields({ draft, patchFp }: { draft: ProfileDraft; patchFp: (partial: Partial<Fingerprint>) => void }) {
  const fp = draft.fingerprint
  return (
    <>
      <div className="row2">
        <label className="field"><span>Timezone</span>
          <select value={fp.timezoneMode} onChange={(event) => patchFp({ timezoneMode: event.target.value as Fingerprint['timezoneMode'] })}>
            <option value="ip">From the proxy IP</option>
            <option value="system">This computer</option>
            <option value="manual">Manual</option>
          </select>
        </label>
        <label className="field"><span>Locale</span>
          <select value={fp.localeMode} onChange={(event) => patchFp({ localeMode: event.target.value as Fingerprint['localeMode'] })}>
            <option value="ip">From the proxy country</option>
            <option value="system">This computer</option>
            <option value="manual">Manual</option>
          </select>
        </label>
      </div>
      {fp.timezoneMode === 'manual' ? <label className="field"><span>Timezone name</span><input value={fp.timezone} placeholder="Europe/Berlin" onChange={(event) => patchFp({ timezone: event.target.value })} /></label> : null}
      {fp.localeMode === 'manual' ? <label className="field"><span>Locale</span><input value={fp.locale} placeholder="en-US" onChange={(event) => patchFp({ locale: event.target.value, languages: [event.target.value, event.target.value.split('-')[0]] })} /></label> : null}
      <label className="field"><span>Geolocation</span>
        <select value={fp.geolocationMode} onChange={(event) => patchFp({ geolocationMode: event.target.value as Fingerprint['geolocationMode'] })}>
          <option value="ip">From the proxy IP</option>
          <option value="system">Ask the browser, no override</option>
          <option value="manual">Manual coordinates</option>
        </select>
      </label>
      {draft.proxyId && (fp.timezoneMode === 'system' || fp.localeMode === 'system') ? <p className="help">This profile uses a proxy, and system timezone or language follows this computer. Choose the proxy IP or type a value before opening it.</p> : null}
      {fp.geolocationMode === 'manual' ? (
        <div className="row2">
          <input aria-label="Latitude" value={fp.latitude ?? ''} onChange={(event) => patchFp({ latitude: Number(event.target.value) })} />
          <input aria-label="Longitude" value={fp.longitude ?? ''} onChange={(event) => patchFp({ longitude: Number(event.target.value) })} />
        </div>
      ) : null}
      <label className="field"><span>WebRTC</span>
        <select value={fp.webrtc === 'disabled' ? 'disabled' : 'disable-udp'} onChange={(event) => patchFp({ webrtc: event.target.value as Fingerprint['webrtc'], blockUnproxiedUdp: true })}>
          <option value="disable-udp">Altered / Proxied UDP only</option>
          <option value="disabled">Disabled / Strict</option>
        </select>
      </label>
    </>
  )
}

function blank(fingerprint: Fingerprint): ProfileDraft {
  return {
    name: '',
    icon: 'silo',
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
    storage: { cookies: true, passwords: true, extensions: true, localStorage: true, history: true, bookmarks: true, serviceWorkers: true },
    fingerprint,
    requireProxy: 'inherit',
    protectFromApi: false,
    launchSwitches: '',
    oneTime: false
  }
}

function toDraft(profile: ProfileDetail): ProfileDraft {
  return blank(profile.fingerprint) && {
    ...profile
  }
}

function parseBookmark(line: string): { name: string; url: string } | null {
  const split = line.indexOf('::')
  if (split === -1) return null
  const name = line.slice(0, split).trim()
  const url = line.slice(split + 2).trim()
  if (!name || !/^https?:\/\//i.test(url)) return null
  return { name, url }
}

function cookieCount(snap: Snapshot, id: string): number {
  return snap.profiles.find((item) => item.id === id)?.cookieCount ?? snap.trash.find((item) => item.id === id)?.cookieCount ?? 0
}
