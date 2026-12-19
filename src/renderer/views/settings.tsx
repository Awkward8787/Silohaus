import { useState } from 'react'
import type { Snapshot } from '../../shared/bridge'
import type { Settings } from '../../shared/types'
import { backend } from '../api'

export function SettingsView({ snap, onError }: { snap: Snapshot; onError: (message: string | null) => void }) {
  const [settings, setSettings] = useState<Settings>(snap.settings)
  const [token, setToken] = useState(snap.settings.apiToken)
  function patch(partial: Partial<Settings>) {
    setSettings({ ...settings, ...partial })
  }
  async function save() {
    try {
      const next = await backend().updateSettings(settings)
      setSettings(next)
      setToken(next.apiToken)
      onError(null)
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Could not save settings')
    }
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
          <select value={settings.theme} onChange={(event) => patch({ theme: event.target.value as Settings['theme'] })}>
            <option value="system">Match this computer</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <label className="checkline"><input type="checkbox" checked={settings.requireProxy} onChange={(event) => patch({ requireProxy: event.target.checked })} /><span>Require a working proxy before launch</span></label>
        <label className="field"><span>When the proxy check fails</span>
          <select value={settings.guardMode} onChange={(event) => patch({ guardMode: event.target.value as Settings['guardMode'] })}>
            <option value="block">Stop the launch</option>
            <option value="warn">Ask, and allow launch anyway</option>
          </select>
        </label>
        <div className="row2">
          <label className="field"><span>Trash retention, hours</span><input type="number" min={1} value={settings.trashHours} onChange={(event) => patch({ trashHours: Number(event.target.value) })} /></label>
          <label className="field"><span>Check timeout, ms</span><input type="number" min={1000} value={settings.checkTimeoutMs} onChange={(event) => patch({ checkTimeoutMs: Number(event.target.value) })} /></label>
        </div>
        <div className="row2">
          <label className="field"><span>Re-check running proxies, minutes</span><input type="number" min={1} value={settings.recheckMinutes} onChange={(event) => patch({ recheckMinutes: Number(event.target.value) })} /></label>
          <label className="field"><span>Rows per page</span>
            <select value={settings.pageSize} onChange={(event) => patch({ pageSize: Number(event.target.value) as Settings['pageSize'] })}>
              {[10, 25, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
            </select>
          </label>
        </div>
        <label className="checkline"><input type="checkbox" checked={settings.compareDirectIp} onChange={(event) => patch({ compareDirectIp: event.target.checked })} /><span>Compare with the direct IP during launch checks</span></label>
        <label className="field"><span>Chrome path</span><input value={settings.chromiumPath} placeholder="Leave blank to use bundled fingerprint-chromium. Chrome and Edge are not used." onChange={(event) => patch({ chromiumPath: event.target.value })} /></label>
        <label className="checkline"><input type="checkbox" checked={settings.apiEnabled} onChange={(event) => patch({ apiEnabled: event.target.checked })} /><span>Local API on 127.0.0.1</span></label>
        <label className="field"><span>Port</span><input type="number" value={settings.apiPort} onChange={(event) => patch({ apiPort: Number(event.target.value) })} /></label>
        <label className="field"><span>API token</span><input readOnly value={token} /></label>
        <p className="help">Send it as Authorization: Bearer. The check page uses a separate one-time key and does not include this token. Regenerating the token stops older scripts immediately.</p>
        <button className="btn-quiet" type="button" onClick={() => void backend().regenerateToken().then(setToken)}>Regenerate token</button>
      </div>
    </>
  )
}
