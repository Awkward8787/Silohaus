import { useEffect, useRef, useState } from 'react'
import type { ProfileDetail, ProfileDraft, Snapshot } from '../../shared/bridge'
import { CORES, OS_VERSIONS, SCREENS, chromeDeviceMemory } from '../../shared/fingerprint/catalog'
import { newFingerprintSeed } from '../../shared/fingerprint/engine'
import { generateFingerprint, hostFingerprintOs } from '../../shared/fingerprint/generate'
import type { Fingerprint, OsKind } from '../../shared/types'
import { backend } from '../api'
import { MarkGlyph, swatchClass } from '../App'
import { ConfirmDialog, runTask, SelectBox } from '../ui'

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
  const [saved, setSaved] = useState('')
  const [discard, setDiscard] = useState(false)
  const dialogRef = useRef<HTMLElement>(null)
  const closeRef = useRef<() => void>(() => undefined)

  useEffect(() => {
    if (!profileId) {
      const next = blank(generateFingerprint({ os: hostFingerprintOs() }))
      setDraft(next)
      setSaved(JSON.stringify(next))
      return
    }
    void backend().getProfile(profileId).then((profile) => {
      if (!profile) return
      const next = toDraft(profile)
      setDraft(next)
      setSaved(JSON.stringify(next))
    }).catch((error: unknown) => onError(error instanceof Error ? error.message : 'Could not open the profile'))
  }, [profileId, onError])

  const drawerReady = draft !== null
  useEffect(() => {
    const root = dialogRef.current
    if (!root) return
    const focusable = () =>
      [...root.querySelectorAll<HTMLElement>('button, input, select, textarea, [href], [tabindex]:not([tabindex="-1"])')].filter((item) => !item.hasAttribute('disabled'))
    root.querySelector<HTMLElement>('#profile-name')?.focus()
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') closeRef.current()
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
  }, [profileId, drawerReady])

  function requestClose() {
    if (draft && JSON.stringify(draft) !== saved) setDiscard(true)
    else onClose()
  }
  closeRef.current = requestClose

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
    <div className="scrim" onMouseDown={requestClose}>
      <aside ref={dialogRef} className="drawer" role="dialog" aria-modal="true" aria-label={profileId ? 'Edit profile' : 'New profile'} onMouseDown={(event) => event.stopPropagation()}>
        <header>
          <h2>{profileId ? draft.name : 'New profile'}</h2>
          <div className="actions">
            <button className="btn-quiet" type="button" onClick={requestClose}>Cancel</button>
            <button className="btn" type="button" onClick={() => void save()}>Save</button>
          </div>
        </header>
        <div className="tabs" role="tablist">
          {TABS.map((item, index) => (
            <button
              key={item}
              id={`tab-${item}`}
              type="button"
              role="tab"
              aria-selected={tab === item}
              aria-controls={`panel-${item}`}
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
        <div className="panel" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
          {tab === 'General' ? (
            <>
              <label className="field"><span>Name</span><input id="profile-name" value={draft.name} onChange={(event) => patch({ name: event.target.value })} /></label>
              <div className="field"><span>Mark</span><div className="marks">{MARKS.map((mark) => (
                <button key={mark} type="button" className="mark" aria-pressed={draft.icon === mark} aria-label={mark} onClick={() => patch({ icon: mark })}>
                  <MarkGlyph id={mark} />
                </button>
              ))}</div></div>
              <div className="field"><span>Color</span><div className="marks">{COLORS.map((color) => (
                <button key={color} type="button" className={`mark ${swatchClass(color)}`} aria-pressed={draft.iconColor === color} aria-label={color} onClick={() => patch({ iconColor: color })} />
              ))}</div></div>
              <label className="field"><span>Folder</span>
                <SelectBox label="Folder" value={draft.folderId ?? ''} options={[{ value: '', label: 'No folder' }, ...snap.folders.map((folder) => ({ value: folder.id, label: folder.name }))]} onChange={(value) => patch({ folderId: value || null })} />
              </label>
              <div className="row2">
                <input aria-label="New folder" value={folderName} placeholder="New folder" onChange={(event) => setFolderName(event.target.value)} />
                <button className="btn-quiet" type="button" onClick={() => void runTask(() => backend().createFolder(folderName), { onError, onNotice }, 'Folder added', 'Could not add the folder').then((ok) => { if (ok) setFolderName('') })}>Add folder</button>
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
                  <button className="btn-quiet" type="button" onClick={() => void runTask(() => backend().createTag(tagName, 'moss'), { onError, onNotice }, 'Tag added', 'Could not add the tag').then((ok) => { if (ok) setTagName('') })}>Add tag</button>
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
                <SelectBox label="Saved proxy" value={draft.proxyId ?? ''} options={[{ value: '', label: 'No proxy' }, ...snap.proxies.map((proxy) => ({ value: proxy.id, label: `${proxy.name} · ${proxy.host}:${proxy.port}` }))]} onChange={(value) => patch({ proxyId: value || null })} />
              </label>
              <label className="field"><span>Require a working proxy</span>
                <SelectBox label="Require a working proxy" value={draft.requireProxy} options={[{ value: 'inherit', label: 'Use the setting in Settings' }, { value: 'on', label: 'On for this profile' }, { value: 'off', label: 'Off for this profile' }]} onChange={(value) => patch({ requireProxy: value })} />
                <p className="help">When this is on, Silohaus checks the proxy through the local forwarder before the window opens.</p>
              </label>
            </>
          ) : null}
          {tab === 'Fingerprint' ? (
            <>
              <div className="row2">
                <label className="field"><span>Operating system</span>
                  <SelectBox label="Operating system" disabled={Boolean(profileId)} value={fp.os === 'macos-intel' ? 'macos-arm' : fp.os} options={[{ value: 'windows', label: 'Windows' }, { value: 'macos-arm', label: 'macOS' }]} onChange={(value) => patch({ fingerprint: generateFingerprint({ os: value as OsKind }) })} />
                </label>
                <label className="field"><span>OS version</span>
                  <SelectBox label="OS version" disabled={Boolean(profileId)} value={fp.osVersion} options={OS_VERSIONS[fp.os].map((item) => ({ value: item.id, label: item.label }))} onChange={(value) => patchFp({ osVersion: value, clientHints: { ...fp.clientHints, platformVersion: OS_VERSIONS[fp.os].find((item) => item.id === value)?.platformVersion ?? fp.clientHints.platformVersion } })} />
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
                  <SelectBox label="Brand" value={fp.brand === 'Edge' ? 'Edge' : 'Chrome'} options={[{ value: 'Chrome', label: 'Chrome' }, { value: 'Edge', label: 'Edge' }]} onChange={(value) => patchFp({ brand: value === 'Edge' ? 'Edge' : 'Chrome' })} />
                </label>
                <label className="field"><span>Brand version</span><input value={fp.brandVersion || ''} onChange={(event) => patchFp({ brandVersion: event.target.value })} /></label>
              </div>
              <label className="field"><span>Screen</span>
                <SelectBox label="Screen" value={fp.screen.id} options={SCREENS[fp.os].map((item) => ({ value: item.id, label: `${item.width}×${item.height} @${item.scale}` }))} onChange={(value) => patchFp({ screen: SCREENS[fp.os].find((item) => item.id === value) ?? fp.screen })} />
              </label>
              <ModeFields draft={draft} patchFp={patchFp} />
              <label className="field"><span>CPU cores</span>
                <SelectBox label="CPU cores" value={fp.cores} options={CORES[fp.os].map((count) => ({ value: count, label: String(count) }))} onChange={(value) => patchFp({ cores: value })} />
              </label>
              <p className="help">The engine reports 8 GB of device memory, matching Chrome. WebGL and GPU strings come from the seed.</p>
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
              <p className="help">Cookies and saved passwords can be turned off for this profile. Other site data stays in the profile folder.</p>
              {([['cookies', 'Save cookies'], ['passwords', 'Save passwords']] as const).map(([key, label]) => (
                <label key={key} className="checkline">
                  <input type="checkbox" checked={draft.storage[key]} onChange={(event) => patch({ storage: { ...draft.storage, [key]: event.target.checked } })} />
                  <span>{label}</span>
                </label>
              ))}
            </>
          ) : null}
          {tab === 'Cookies' ? (
            <>
              <p className="help">Paste JSON, Mozilla raw JSON, or a Netscape cookie file. {profileId ? `${draft.name} has ${cookieCount(snap, profileId)} stored cookies.` : 'Save the profile before importing.'}</p>
              <textarea rows={8} value={cookieText} aria-label="Cookie import" onChange={(event) => setCookieText(event.target.value)} />
              <div className="actions">
                <button className="btn" type="button" disabled={!profileId} onClick={() => void runTask(async () => { const count = await backend().importCookies(profileId!, cookieText); onNotice(`Imported ${count} cookies`) }, { onError, onNotice }, undefined, 'Could not import cookies')}>Import</button>
                <button className="btn-quiet" type="button" disabled={!profileId} onClick={() => void runTask(() => backend().exportCookies(profileId!, 'json', password), { onError, onNotice }, 'Exported JSON cookies', 'Could not export cookies. Check the profile password.')}>Export JSON</button>
                <button className="btn-quiet" type="button" disabled={!profileId} onClick={() => void runTask(() => backend().exportCookies(profileId!, 'netscape', password), { onError, onNotice }, 'Exported Netscape cookies', 'Could not export cookies. Check the profile password.')}>Export Netscape</button>
              </div>
            </>
          ) : null}
          {tab === 'Extensions' ? (
            <>
              <p className="help">fingerprint-chromium applies the fingerprint in the browser. Extensions you add here load in addition.</p>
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
      {discard ? <ConfirmDialog title="Discard edits?" message="This profile has unsaved edits." confirmLabel="Discard" onCancel={() => setDiscard(false)} onConfirm={() => { setDiscard(false); onClose() }} /> : null}
    </div>
  )
}

function ModeFields({ draft, patchFp }: { draft: ProfileDraft; patchFp: (partial: Partial<Fingerprint>) => void }) {
  const fp = draft.fingerprint
  return (
    <>
      <div className="row2">
        <label className="field"><span>Timezone</span>
          <SelectBox label="Timezone" value={fp.timezoneMode} options={[{ value: 'ip', label: 'From the proxy IP' }, { value: 'system', label: 'This computer' }, { value: 'manual', label: 'Manual' }]} onChange={(value) => patchFp({ timezoneMode: value })} />
        </label>
        <label className="field"><span>Locale</span>
          <SelectBox label="Locale" value={fp.localeMode} options={[{ value: 'ip', label: 'From the proxy country' }, { value: 'system', label: 'This computer' }, { value: 'manual', label: 'Manual' }]} onChange={(value) => patchFp({ localeMode: value })} />
        </label>
      </div>
      {fp.timezoneMode === 'manual' ? <label className="field"><span>Timezone name</span><input value={fp.timezone} placeholder="Europe/Berlin" onChange={(event) => patchFp({ timezone: event.target.value })} /></label> : null}
      {fp.localeMode === 'manual' ? <label className="field"><span>Locale</span><input value={fp.locale} placeholder="en-US" onChange={(event) => patchFp({ locale: event.target.value, languages: [event.target.value, event.target.value.split('-')[0]] })} /></label> : null}
      <label className="field"><span>Geolocation</span>
        <SelectBox label="Geolocation" value={fp.geolocationMode} options={[{ value: 'ip', label: 'From the proxy IP' }, { value: 'system', label: 'Ask the browser, no override' }, { value: 'manual', label: 'Manual coordinates' }]} onChange={(value) => patchFp({ geolocationMode: value })} />
      </label>
      {draft.proxyId && (fp.timezoneMode === 'system' || fp.localeMode === 'system') ? <p className="help">This profile uses a proxy, and system timezone or language follows this computer. Choose the proxy IP or type a value before opening it.</p> : null}
      {fp.geolocationMode === 'manual' ? (
        <div className="row2">
          <input aria-label="Latitude" value={fp.latitude ?? ''} onChange={(event) => patchFp({ latitude: Number(event.target.value) })} />
          <input aria-label="Longitude" value={fp.longitude ?? ''} onChange={(event) => patchFp({ longitude: Number(event.target.value) })} />
        </div>
      ) : null}
      <label className="field"><span>WebRTC</span>
        <SelectBox label="WebRTC" value={fp.webrtc === 'disabled' ? 'disabled' : 'disable-udp'} options={[{ value: 'disable-udp', label: 'Altered, proxied UDP only' }, { value: 'disabled', label: 'Disabled' }]} onChange={(value) => patchFp({ webrtc: value, blockUnproxiedUdp: true })} />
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
