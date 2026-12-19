import { useState } from 'react'
import type { Snapshot } from '../../shared/bridge'
import { freshnessLabel, proxyFreshness } from '../../shared/proxy/status'
import { backend } from '../api'

function ProxyDot({ check }: { check: Snapshot['proxies'][number]['check'] }) {
  const kind = proxyFreshness(check, Date.now())
  return <span className="status"><i className={`dot ${kind}`} />{freshnessLabel(kind)}</span>
}

export function ProxiesView({ snap, onError, onNotice }: { snap: Snapshot; onError: (message: string | null) => void; onNotice: (message: string | null) => void }) {
  const [raw, setRaw] = useState('')
  const [name, setName] = useState('')
  const [changeIpUrl, setChangeIpUrl] = useState('')
  const [bulk, setBulk] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [compare, setCompare] = useState(snap.settings.compareDirectIp)

  async function add() {
    try {
      await backend().saveProxy({ name: name || 'Proxy', raw, changeIpUrl })
      setRaw('')
      setName('')
      setChangeIpUrl('')
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Could not save the proxy')
    }
  }

  return (
    <>
      <header className="top">
        <div>
          <h1>Proxies</h1>
          <p className="counts"><b>{snap.counts.proxies}</b> saved. There is no proxy limit.</p>
        </div>
        <button className="btn" type="button" disabled={!selected.length} onClick={() => void backend().checkProxies(selected, compare)}>Check selected</button>
      </header>
      <div className="panel">
        <div className="row2">
          <label className="field"><span>Name</span><input value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label className="field"><span>Proxy</span><input value={raw} placeholder="socks5://user:pass@host:1080" onChange={(event) => setRaw(event.target.value)} /></label>
        </div>
        <label className="field"><span>Change-IP URL</span><input value={changeIpUrl} onChange={(event) => setChangeIpUrl(event.target.value)} /></label>
        <button className="btn" type="button" onClick={() => void add()}>Save proxy</button>
        <label className="field"><span>Bulk import, one proxy per line</span><textarea rows={5} value={bulk} onChange={(event) => setBulk(event.target.value)} /></label>
        <button className="btn-quiet" type="button" onClick={() => void backend().importProxies(bulk, 'Imported').then((result) => {
          if (result.errors.length) onError(result.errors.join(' '))
          else onNotice(`Added ${result.added}`)
        })}>Import</button>
        <label className="checkline"><input type="checkbox" checked={compare} onChange={(event) => setCompare(event.target.checked)} /><span>Fail the check when the exit IP matches this computer’s direct IP</span></label>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th></th><th>Status</th><th>Name</th><th>Endpoint</th><th>Exit</th><th>Profiles</th><th></th></tr></thead>
          <tbody>
            {snap.proxies.map((proxy) => (
              <tr key={proxy.id}>
                <td><input aria-label={`Select ${proxy.name}`} type="checkbox" checked={selected.includes(proxy.id)} onChange={(event) => setSelected(event.target.checked ? [...selected, proxy.id] : selected.filter((id) => id !== proxy.id))} /></td>
                <td><ProxyDot check={proxy.check} /></td>
                <td>{proxy.name}</td>
                <td>{proxy.protocol}://{proxy.host}:{proxy.port}</td>
                <td>{proxy.check?.ok ? `${proxy.check.exitIp ?? ''} ${proxy.check.country ?? ''} ${proxy.check.latencyMs ?? ''} ms` : proxy.check?.failureDetail ?? 'None'}</td>
                <td>{proxy.usage}</td>
                <td className="actions">
                  <button className="btn-quiet" type="button" onClick={() => void backend().checkProxies([proxy.id], compare)}>Check</button>
                  {proxy.changeIpUrl ? <button className="btn-quiet" type="button" onClick={() => void backend().changeIp(proxy.id)}>Change IP</button> : null}
                  <button className="btn-danger" type="button" onClick={() => {
                    if (!window.confirm(`Delete ${proxy.name}? Saved profiles that use it will keep the assignment until you choose another proxy.`)) return
                    void backend().deleteProxies([proxy.id])
                  }}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {snap.proxies.length === 0 ? <div className="empty"><h2>No proxies yet</h2><p>HTTP, HTTPS, SOCKS4, and SOCKS5. Credentials stay in the local forwarder and are not put on the Chrome command line.</p></div> : null}
      </div>
    </>
  )
}
