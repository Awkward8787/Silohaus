import { useState } from 'react'
import type { Snapshot } from '../../shared/bridge'
import { freshnessLabel, proxyFreshness } from '../../shared/proxy/status'
import { backend } from '../api'
import { ConfirmDialog, runTask } from '../ui'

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
  const [adding, setAdding] = useState(snap.proxies.length === 0)
  const [removeId, setRemoveId] = useState<string | null>(null)
  const removing = snap.proxies.find((proxy) => proxy.id === removeId)

  return (
    <>
      <header className="top">
        <div>
          <h1>Proxies</h1>
          <p className="counts"><b>{snap.counts.proxies}</b> saved. There is no proxy limit.</p>
        </div>
        <div className="actions">
          <button className="btn-quiet" type="button" onClick={() => setAdding((open) => !open)}>{adding ? 'Close' : 'Add proxy'}</button>
          <button className="btn" type="button" disabled={!selected.length} onClick={() => void runTask(() => backend().checkProxies(selected, compare), { onError, onNotice }, 'Proxy check finished', 'Could not check the proxies')}>Check selected</button>
        </div>
      </header>
      {snap.proxies.length === 0 ? <div className="empty"><h2>No proxies yet</h2><p>HTTP, HTTPS, SOCKS4, and SOCKS5. Credentials stay in the local forwarder and are not put on the browser command line.</p></div> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th></th><th>Status</th><th>Name</th><th>Endpoint</th><th>Exit</th><th>Profiles</th><th></th></tr></thead>
            <tbody>
              {snap.proxies.map((proxy) => (
                <tr key={proxy.id}>
                  <td><input aria-label={`Select ${proxy.name}`} type="checkbox" checked={selected.includes(proxy.id)} onChange={(event) => setSelected(event.target.checked ? [...selected, proxy.id] : selected.filter((id) => id !== proxy.id))} /></td>
                  <td><ProxyDot check={proxy.check} /></td>
                  <td>{proxy.name}</td>
                  <td className="mono">{proxy.protocol}://{proxy.host}:{proxy.port}</td>
                  <td className="mono">{proxy.check?.ok ? `${proxy.check.exitIp ?? ''} ${proxy.check.country ?? ''} ${proxy.check.latencyMs ?? ''} ms` : proxy.check?.failureDetail ?? 'None'}</td>
                  <td>{proxy.usage}</td>
                  <td className="actions">
                    <button className="btn-quiet" type="button" onClick={() => void runTask(() => backend().checkProxies([proxy.id], compare), { onError, onNotice }, 'Proxy check finished', 'Could not check the proxy')}>Check</button>
                    {proxy.changeIpUrl ? <button className="btn-quiet" type="button" onClick={() => void runTask(() => backend().changeIp(proxy.id), { onError, onNotice }, 'Change-IP request sent', 'Could not change the IP')}>Change IP</button> : null}
                    <button className="btn-danger" type="button" onClick={() => setRemoveId(proxy.id)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {adding ? (
        <div className="panel">
          <div className="row2">
            <label className="field"><span>Name</span><input value={name} onChange={(event) => setName(event.target.value)} /></label>
            <label className="field"><span>Proxy</span><input value={raw} placeholder="socks5://user:pass@host:1080" onChange={(event) => setRaw(event.target.value)} /></label>
          </div>
          <label className="field"><span>Change-IP URL</span><input value={changeIpUrl} onChange={(event) => setChangeIpUrl(event.target.value)} /></label>
          <button className="btn" type="button" onClick={() => void runTask(() => backend().saveProxy({ name: name || 'Proxy', raw, changeIpUrl }), { onError, onNotice }, 'Proxy saved', 'Could not save the proxy').then((ok) => { if (ok) { setRaw(''); setName(''); setChangeIpUrl('') } })}>Save proxy</button>
          <label className="field"><span>Bulk import, one proxy per line</span><textarea rows={5} value={bulk} onChange={(event) => setBulk(event.target.value)} /></label>
          <button className="btn-quiet" type="button" onClick={() => void runTask(async () => {
            const result = await backend().importProxies(bulk, 'Imported')
            if (result.errors.length) throw new Error(result.errors.join(' '))
            onNotice(`Added ${result.added}`)
          }, { onError, onNotice }, undefined, 'Could not import proxies').then((ok) => { if (ok) setBulk('') })}>Import</button>
          <label className="checkline"><input type="checkbox" checked={compare} onChange={(event) => setCompare(event.target.checked)} /><span>Fail the check when the exit IP matches this computer’s direct IP</span></label>
        </div>
      ) : null}
      {removing ? (
        <ConfirmDialog
          title={`Delete ${removing.name}?`}
          message="Saved profiles that use it keep the assignment until you choose another proxy."
          confirmLabel="Delete"
          onCancel={() => setRemoveId(null)}
          onConfirm={() => {
            const id = removing.id
            setRemoveId(null)
            void runTask(() => backend().deleteProxies([id]), { onError, onNotice }, 'Proxy deleted', 'Could not delete the proxy')
          }}
        />
      ) : null}
    </>
  )
}
