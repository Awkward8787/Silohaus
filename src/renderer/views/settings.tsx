import { useState } from 'react'
import type { Snapshot } from '../../shared/bridge'
import type { Settings } from '../../shared/types'
import { backend } from '../api'
import { SelectBox, runTask } from '../ui'

export function SettingsView({ snap, onError, onNotice }: { snap: Snapshot; onError: (message: string | null) => void; onNotice: (message: string | null) => void }) {
  const [settings, setSettings] = useState<Settings>(snap.settings)
  const [token, setToken] = useState(snap.settings.apiToken)
  const [showToken, setShowToken] = useState(false)
  const [email, setEmail] = useState(snap.license.email ?? '')
  const [deviceName, setDeviceName] = useState('')
  function patch(partial: Partial<Settings>) {
    setSettings({ ...settings, ...partial })
  }
  async function save() {
    const ok = await runTask(async () => {
      const next = await backend().updateSettings(settings)
      setSettings(next)
      setToken(next.apiToken)
    }, { onError, onNotice }, 'Settings saved', 'Could not save settings')
    if (!ok) return
  }
  return (
    <>
      <header className="top">
        <div>
          <h1>Settings</h1>
          <p className="counts">Everything stays on this computer. There is no account.</p>
        </div>
        <button className="btn" type="button" onClick={() => void save()}>Save settings</button>
      </header>
      <div className="panel">
        <label className="field"><span>Theme</span>
          <SelectBox label="Theme" value={settings.theme} options={[{ value: 'system', label: 'Match this computer' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} onChange={(value) => patch({ theme: value })} />
        </label>
        <label className="checkline"><input type="checkbox" checked={settings.requireProxy} onChange={(event) => patch({ requireProxy: event.target.checked })} /><span>Require a working proxy before launch</span></label>
        <label className="field"><span>When the proxy check fails</span>
          <SelectBox label="When the proxy check fails" value={settings.guardMode} options={[{ value: 'block', label: 'Stop the launch' }, { value: 'warn', label: 'Ask, and allow launch anyway' }]} onChange={(value) => patch({ guardMode: value })} />
        </label>
        <div className="row2">
          <label className="field"><span>Trash retention, hours</span><input type="number" min={1} value={settings.trashHours} onChange={(event) => patch({ trashHours: Number(event.target.value) })} /></label>
          <label className="field"><span>Check timeout, ms</span><input type="number" min={1000} value={settings.checkTimeoutMs} onChange={(event) => patch({ checkTimeoutMs: Number(event.target.value) })} /></label>
        </div>
        <div className="row2">
          <label className="field"><span>Re-check running proxies, minutes</span><input type="number" min={1} value={settings.recheckMinutes} onChange={(event) => patch({ recheckMinutes: Number(event.target.value) })} /></label>
          <label className="field"><span>Rows per page</span>
            <SelectBox label="Rows per page" value={settings.pageSize} options={[10, 25, 50, 100].map((size) => ({ value: size as Settings['pageSize'], label: String(size) }))} onChange={(value) => patch({ pageSize: value })} />
          </label>
        </div>
        <label className="checkline"><input type="checkbox" checked={settings.compareDirectIp} onChange={(event) => patch({ compareDirectIp: event.target.checked })} /><span>Compare with the direct IP during launch checks</span></label>
        <label className="field"><span>Chrome path</span><input value={settings.chromiumPath} placeholder="Leave blank to use bundled fingerprint-chromium. Chrome and Edge are not used." onChange={(event) => patch({ chromiumPath: event.target.value })} /></label>
        <label className="checkline"><input type="checkbox" checked={settings.apiEnabled} onChange={(event) => patch({ apiEnabled: event.target.checked })} /><span>Local API on 127.0.0.1</span></label>
        <label className="field"><span>Port</span><input type="number" value={settings.apiPort} onChange={(event) => patch({ apiPort: Number(event.target.value) })} /></label>
        <label className="field"><span>API token</span><input readOnly type={showToken ? 'text' : 'password'} value={token} aria-label="API token" /></label>
        <div className="actions">
          <button className="btn-quiet" type="button" onClick={() => setShowToken((shown) => !shown)}>{showToken ? 'Hide' : 'Show'}</button>
          <button className="btn-quiet" type="button" onClick={() => void navigator.clipboard.writeText(token).then(() => onNotice('Token copied'))}>Copy</button>
          <button className="btn-quiet" type="button" onClick={() => void runTask(() => backend().regenerateToken().then(setToken), { onError, onNotice }, 'Token regenerated', 'Could not regenerate the token')}>Regenerate token</button>
        </div>
        <p className="help">Send it as Authorization: Bearer. The check page uses a separate one-time key and does not include this token. Regenerating the token stops older scripts immediately.</p>
        <h2>License</h2>
        <p className="help">{snap.license.message}</p>
        <p className="status"><span className={`pill ${snap.license.readonly ? 'halted' : 'live'}`}>{snap.license.state}</span> {snap.license.keyHint ?? ''}</p>
        <div className="row2">
          <label className="field"><span>Account email</span><input type="email" value={email} placeholder="you@example.com" onChange={(event) => setEmail(event.target.value)} /></label>
          <label className="field"><span>Device name (optional)</span><input value={deviceName} placeholder="Defaults to this computer’s hostname" onChange={(event) => setDeviceName(event.target.value)} /></label>
        </div>
        <div className="actions">
          <button className="btn" type="button" onClick={() => void runTask(async () => { const status = await backend().activateLicense({ email, deviceName: deviceName || undefined }); if (status.readonly) throw new Error(status.message) }, { onError, onNotice }, 'License activated', 'Could not activate the license')}>Sign in</button>
          <button className="btn-quiet" type="button" onClick={() => void runTask(() => backend().refreshLicense(), { onError, onNotice }, 'License refreshed', 'Could not refresh the license')}>Refresh</button>
          <a className="btn-quiet" href={snap.license.renewUrl} target="_blank" rel="noreferrer">Renew</a>
        </div>
        <h2>Updates</h2>
        <p className="help">Checks the Silohaus update feed. Development builds do not download updates.</p>
        <button className="btn-quiet" type="button" onClick={() => void runTask(async () => { const status = await backend().checkForUpdates(); onNotice(status.message) }, { onError, onNotice }, undefined, 'Could not check for updates')}>Check for updates</button>
      </div>
    </>
  )
}
