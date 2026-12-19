import { useState } from 'react'
import type { Snapshot } from '../../shared/bridge'
import { backend } from '../api'

export function TemplatesView({ snap, onError }: { snap: Snapshot; onError: (message: string | null) => void }) {
  const [name, setName] = useState('')
  const [os, setOs] = useState<'windows' | 'macos-intel' | 'macos-arm'>('windows')
  async function save() {
    try {
      await backend().saveTemplate({
        name,
        active: snap.templates.length === 0,
        body: { os, proxyMode: 'none', tagIds: [], startPages: [], openCheck: true }
      })
      setName('')
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Could not save the template')
    }
  }
  return (
    <>
      <header className="top"><div><h1>Templates</h1><p className="counts">Quick profile uses the active template.</p></div></header>
      <div className="panel">
        <div className="row2">
          <label className="field"><span>Name</span><input value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label className="field"><span>OS</span>
            <select value={os} onChange={(event) => setOs(event.target.value as typeof os)}>
              <option value="windows">Windows</option>
              <option value="macos-intel">macOS Intel</option>
              <option value="macos-arm">macOS Apple silicon</option>
            </select>
          </label>
        </div>
        <button className="btn" type="button" onClick={() => void save()}>Save template</button>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>OS</th><th>Active</th><th></th></tr></thead>
          <tbody>
            {snap.templates.map((template) => (
              <tr key={template.id}>
                <td>{template.name}</td>
                <td>{template.body.os ?? 'Any'}</td>
                <td>{template.active ? 'Active' : 'Inactive'}</td>
                <td className="actions">
                  {!template.active ? <button className="btn-quiet" type="button" onClick={() => void backend().saveTemplate({ ...template, active: true })}>Make active</button> : null}
                  <button className="btn-danger" type="button" onClick={() => void backend().deleteTemplate(template.id)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {snap.templates.length === 0 ? <div className="empty"><h2>No templates</h2><p>A template sets the OS, start pages, and tags for a new profile. The fingerprint is still generated per profile.</p></div> : null}
      </div>
    </>
  )
}
