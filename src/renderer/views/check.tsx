import { useState } from 'react'
import type { Snapshot } from '../../shared/bridge'
import type { CheckResult } from '../../shared/types'
import { backend } from '../api'

function DnsBadge({ dns }: { dns: CheckResult['dns'] }) {
  if (!dns) return <span className="status"><i className="dot" />Not checked</span>
  const kind = dns.verdict === 'pass' ? 'verified' : dns.verdict === 'leak' ? 'failed' : dns.verdict === 'warn' ? 'stale' : dns.verdict === 'info' ? 'ok' : 'unchecked'
  const word = dns.verdict === 'pass' ? 'Pass' : dns.verdict === 'leak' ? 'Leak' : dns.verdict === 'warn' ? 'Caution' : dns.verdict === 'info' ? 'Info' : 'Unreachable'
  return <span className="status"><i className={`dot ${kind}`} />{word} {dns.resolverIp ?? ''} {dns.resolverCountry ?? ''} {dns.resolverAsn ?? ''}<span className="sub">{dns.detail}</span></span>
}

export function CheckView({ snap, onError }: { snap: Snapshot; onError: (message: string | null) => void }) {
  const [text, setText] = useState('')
  const [compare, setCompare] = useState(snap.settings.compareDirectIp)
  const [direct, setDirect] = useState<string | null>(null)
  const [results, setResults] = useState<Array<{ label: string; result: CheckResult }>>([])
  const [busy, setBusy] = useState(false)

  async function run() {
    onError(null)
    setBusy(true)
    const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'))
    const next: Array<{ label: string; result: CheckResult }> = []
    try {
      if (compare) setDirect(await backend().directIp())
      for (const line of lines) {
        try {
          next.push({ label: line, result: await backend().checkText(line, compare) })
        } catch (error) {
          onError(error instanceof Error ? error.message : 'Check failed')
        }
      }
      setResults(next)
    } finally {
      setBusy(false)
    }
  }

  async function checkSaved() {
    onError(null)
    setBusy(true)
    try {
      if (compare) setDirect(await backend().directIp())
      const ids = snap.proxies.map((proxy) => proxy.id)
      const checked = await backend().checkProxies(ids, compare)
      setResults(snap.proxies.flatMap((proxy, index) => (checked[index] ? [{ label: `${proxy.name} ${proxy.host}:${proxy.port}`, result: checked[index] }] : [])))
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Check failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <header className="top">
        <div>
          <h1>Check</h1>
          <p className="counts">Exit IP and a live DNS resolver check through each proxy. Engine: {snap.engine.label}. Timeout {snap.settings.checkTimeoutMs / 1000}s.</p>
        </div>
        <button className="btn" type="button" disabled={busy} onClick={() => void run()}>{busy ? 'Checking…' : 'Run check'}</button>
      </header>
      <div className="panel">
        <label className="field"><span>Proxies, one per line</span><textarea rows={6} value={text} onChange={(event) => setText(event.target.value)} /></label>
        <label className="checkline"><input type="checkbox" checked={compare} onChange={(event) => setCompare(event.target.checked)} /><span>Show my direct IP and fail a proxy that returns the same address</span></label>
        {direct ? <p>Direct IP: {direct}</p> : null}
        <button className="btn-quiet" type="button" disabled={busy || snap.proxies.length === 0} onClick={() => void checkSaved()}>Check saved proxies</button>
      </div>
      {results.length === 0 ? <div className="empty"><h2>No checks yet</h2><p>Paste proxies and run a check, or check the proxies already saved in Silohaus.</p></div> : (
      <div className="table-wrap">
        <table>
          <thead><tr><th>Result</th><th>Proxy</th><th>Exit IP</th><th>Place</th><th>ISP</th><th>Timezone</th><th>Latency</th><th>Detail</th><th>DNS</th></tr></thead>
          <tbody>
            {results.map((item) => (
              <tr key={item.label}>
                <td><span className="status"><i className={`dot ${item.result.ok ? 'verified' : 'failed'}`} />{item.result.ok ? 'Pass' : `Fail: ${item.result.failureReason ?? 'check'}`}</span></td>
                <td>{item.label}</td>
                <td className="mono">{item.result.exitIp ?? 'None'}</td>
                <td>{[item.result.city, item.result.region, item.result.country].filter(Boolean).join(', ') || 'None'}</td>
                <td className="mono">{item.result.isp ?? 'None'} {item.result.asn ?? ''}</td>
                <td>{item.result.timezone ?? 'None'}</td>
                <td>{item.result.latencyMs !== null ? `${item.result.latencyMs} ms` : 'None'}</td>
                <td>{item.result.failureDetail ?? item.result.protocol}</td>
                <td><DnsBadge dns={item.result.dns} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
    </>
  )
}
