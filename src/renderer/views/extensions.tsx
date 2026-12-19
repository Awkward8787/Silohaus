import { useState } from 'react'
import type { Snapshot } from '../../shared/bridge'
import { backend } from '../api'

export function ExtensionsView({ snap, onError }: { snap: Snapshot; onError: (message: string | null) => void }) {
  const [storeUrl, setStoreUrl] = useState('')
  async function pick() {
    const path = await backend().pickExtension()
    if (!path) return
    try {
      await backend().addExtensionPath(path.split(/[\\/]/).filter(Boolean).pop() ?? 'Extension', path)
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Could not add the extension')
    }
  }
  return (
    <>
      <header className="top"><div><h1>Extensions</h1><p className="counts">Unpacked folders are loaded into the profiles you choose.</p></div>
        <button className="btn" type="button" onClick={() => void pick()}>Add folder</button>
      </header>
      <div className="panel">
        <label className="field"><span>Chrome Web Store URL or extension id</span><input value={storeUrl} onChange={(event) => setStoreUrl(event.target.value)} /></label>
        <p className="help">The id is saved. Silohaus does not download a CRX: Chrome rejects most packages that were not installed by the browser. Point the entry at an unpacked folder to load it.</p>
        <button className="btn-quiet" type="button" onClick={() => void backend().addExtensionStore(storeUrl).then(() => setStoreUrl('')).catch((error: unknown) => onError(error instanceof Error ? error.message : 'Could not save the id'))}>Save id</button>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Source</th><th>Path</th><th></th></tr></thead>
          <tbody>
            {snap.extensions.map((extension) => (
              <tr key={extension.id}>
                <td>{extension.name}</td>
                <td>{extension.source === 'store' ? 'Web Store id' : 'Unpacked'}</td>
                <td>{extension.path ?? extension.storeId ?? 'None'}</td>
                <td><button className="btn-danger" type="button" onClick={() => void backend().deleteExtension(extension.id)}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {snap.extensions.length === 0 ? <div className="empty"><h2>No extensions</h2><p>Add an unpacked extension folder. The fingerprint script is separate and loads in every profile.</p></div> : null}
      </div>
    </>
  )
}
