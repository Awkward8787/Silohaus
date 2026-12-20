import { useState } from 'react'
import type { Snapshot } from '../../shared/bridge'
import { hostFingerprintOs } from '../../shared/fingerprint/generate'
import { backend } from '../api'
import { ConfirmDialog, SelectBox, runTask } from '../ui'

export function TemplatesView({ snap, onError, onNotice }: { snap: Snapshot; onError: (message: string | null) => void; onNotice: (message: string | null) => void }) {
  const [name, setName] = useState('')
  const [os, setOs] = useState<'windows' | 'macos-arm'>(hostFingerprintOs() === 'macos-arm' ? 'macos-arm' : 'windows')
  const [removeId, setRemoveId] = useState<string | null>(null)
  const removing = snap.templates.find((template) => template.id === removeId)
  return (
    <>
      <header className="top"><div><h1>Templates</h1><p className="counts">Quick profile uses the active template.</p></div></header>
      <div className="panel">
        <div className="row2">
          <label className="field"><span>Name</span><input value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label className="field"><span>OS</span>
            <SelectBox label="Template OS" value={os} options={[{ value: 'windows', label: 'Windows' }, { value: 'macos-arm', label: 'macOS' }]} onChange={setOs} />
          </label>
        </div>
        <button className="btn" type="button" onClick={() => void runTask(() => backend().saveTemplate({
          name,
          active: snap.templates.length === 0,
          body: { os, proxyMode: 'none', tagIds: [], startPages: [], openCheck: true }
        }), { onError, onNotice }, 'Template saved', 'Could not save the template').then((ok) => { if (ok) setName('') })}>Save template</button>
      </div>
      {snap.templates.length === 0 ? <div className="empty"><h2>No templates</h2><p>A template sets the OS, start pages, and tags for a new profile. The fingerprint is still generated per profile.</p></div> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>OS</th><th>Active</th><th></th></tr></thead>
            <tbody>
              {snap.templates.map((template) => (
                <tr key={template.id}>
                  <td>{template.name}</td>
                  <td>{template.body.os === 'macos-intel' ? 'macos-arm' : template.body.os ?? 'Any'}</td>
                  <td>{template.active ? 'Active' : 'Inactive'}</td>
                  <td className="actions">
                    {!template.active ? <button className="btn-quiet" type="button" onClick={() => void runTask(() => backend().saveTemplate({ ...template, active: true }), { onError, onNotice }, 'Template is active', 'Could not update the template')}>Make active</button> : null}
                    <button className="btn-danger" type="button" onClick={() => setRemoveId(template.id)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {removing ? <ConfirmDialog title={`Delete ${removing.name}?`} message="Quick profile will use another active template, or the host operating system." confirmLabel="Delete" onCancel={() => setRemoveId(null)} onConfirm={() => { const id = removing.id; setRemoveId(null); void runTask(() => backend().deleteTemplate(id), { onError, onNotice }, 'Template deleted', 'Could not delete the template') }} /> : null}
    </>
  )
}
