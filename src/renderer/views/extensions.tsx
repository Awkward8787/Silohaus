import { useState } from 'react'
import type { Snapshot } from '../../shared/bridge'
import { backend } from '../api'
import { ConfirmDialog, runTask } from '../ui'

export function ExtensionsView({ snap, onError, onNotice }: { snap: Snapshot; onError: (message: string | null) => void; onNotice: (message: string | null) => void }) {
  const [storeUrl, setStoreUrl] = useState('')
  const [removeId, setRemoveId] = useState<string | null>(null)
  const removing = snap.extensions.find((extension) => extension.id === removeId)
  async function pick() {
    const path = await backend().pickExtension()
    if (!path) return
    await runTask(() => backend().addExtensionPath(path.split(/[\\/]/).filter(Boolean).pop() ?? 'Extension', path), { onError, onNotice }, 'Extension added', 'Could not add the extension')
  }
  return (
    <>
      <header className="top"><div><h1>Extensions</h1><p className="counts">Unpacked folders are loaded into the profiles you choose.</p></div>
        <button className="btn" type="button" onClick={() => void pick()}>Add folder</button>
      </header>
      <div className="panel">
        <label className="field"><span>Chrome Web Store URL or extension id</span><input value={storeUrl} onChange={(event) => setStoreUrl(event.target.value)} /></label>
        <p className="help">The id is saved. Silohaus does not download a CRX. Point the entry at an unpacked folder to load it.</p>
        <button className="btn-quiet" type="button" onClick={() => void runTask(() => backend().addExtensionStore(storeUrl), { onError, onNotice }, 'Extension id saved', 'Could not save the id').then((ok) => { if (ok) setStoreUrl('') })}>Save id</button>
      </div>
      {snap.extensions.length === 0 ? <div className="empty"><h2>No extensions</h2><p>Add an unpacked extension folder. fingerprint-chromium applies the fingerprint. Extensions here load beside it.</p></div> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Source</th><th>Path</th><th></th></tr></thead>
            <tbody>
              {snap.extensions.map((extension) => (
                <tr key={extension.id}>
                  <td>{extension.name}</td>
                  <td>{extension.source === 'store' ? 'Web Store id' : 'Unpacked'}</td>
                  <td className="mono">{extension.path ?? extension.storeId ?? 'None'}</td>
                  <td><button className="btn-danger" type="button" onClick={() => setRemoveId(extension.id)}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {removing ? <ConfirmDialog title={`Remove ${removing.name}?`} message="Profiles that listed this extension will open without it." confirmLabel="Remove" onCancel={() => setRemoveId(null)} onConfirm={() => { const id = removing.id; setRemoveId(null); void runTask(() => backend().deleteExtension(id), { onError, onNotice }, 'Extension removed', 'Could not remove the extension') }} /> : null}
    </>
  )
}
