import { useState } from 'react'
import type { Snapshot } from '../../shared/bridge'
import { parseBookmarkLine } from '../../shared/bookmarks'
import { hostFingerprintOs } from '../../shared/fingerprint/generate'
import type { StorageToggles } from '../../shared/types'
import { backend } from '../api'
import { ConfirmDialog, SelectBox, runTask } from '../ui'

const DEFAULT_STORAGE: StorageToggles = {
  cookies: true,
  passwords: true,
  extensions: true,
  localStorage: true,
  history: true,
  bookmarks: true,
  serviceWorkers: true
}

export function TemplatesView({ snap, onError, onNotice }: { snap: Snapshot; onError: (message: string | null) => void; onNotice: (message: string | null) => void }) {
  const [name, setName] = useState('')
  const [os, setOs] = useState<'windows' | 'macos-arm'>(hostFingerprintOs() === 'macos-arm' ? 'macos-arm' : 'windows')
  const [proxyMode, setProxyMode] = useState<'none' | 'specific' | 'random'>('none')
  const [proxyId, setProxyId] = useState('')
  const [startPagesText, setStartPagesText] = useState('')
  const [bookmarksText, setBookmarksText] = useState('')
  const [notes, setNotes] = useState('')
  const [openCheck, setOpenCheck] = useState(true)
  const [tagIds, setTagIds] = useState<string[]>([])
  const [extensionIds, setExtensionIds] = useState<string[]>([])
  const [storage, setStorage] = useState<StorageToggles>(DEFAULT_STORAGE)
  const [removeId, setRemoveId] = useState<string | null>(null)
  const removing = snap.templates.find((template) => template.id === removeId)

  function toggleId(list: string[], id: string, setter: (next: string[]) => void) {
    setter(list.includes(id) ? list.filter((item) => item !== id) : [...list, id])
  }

  function resetForm() {
    setName('')
    setProxyMode('none')
    setProxyId('')
    setStartPagesText('')
    setBookmarksText('')
    setNotes('')
    setOpenCheck(true)
    setTagIds([])
    setExtensionIds([])
    setStorage(DEFAULT_STORAGE)
  }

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
        <div className="row2">
          <label className="field"><span>Proxy mode</span>
            <SelectBox
              label="Template proxy mode"
              value={proxyMode}
              options={[
                { value: 'none', label: 'No proxy' },
                { value: 'specific', label: 'Specific proxy' },
                { value: 'random', label: 'Random proxy' }
              ]}
              onChange={setProxyMode}
            />
          </label>
          {proxyMode === 'specific' ? (
            <label className="field"><span>Proxy</span>
              <SelectBox
                label="Template proxy"
                value={proxyId}
                options={[{ value: '', label: 'Select a proxy' }, ...snap.proxies.map((proxy) => ({ value: proxy.id, label: proxy.name }))]}
                onChange={setProxyId}
              />
            </label>
          ) : (
            <label className="field"><span>Notes</span><input value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
          )}
        </div>
        <div className="row2">
          <label className="field"><span>Start pages (one URL per line)</span><textarea rows={2} value={startPagesText} onChange={(event) => setStartPagesText(event.target.value)} /></label>
          <label className="field"><span>Bookmarks (Name::https://url per line)</span><textarea rows={2} value={bookmarksText} onChange={(event) => setBookmarksText(event.target.value)} /></label>
        </div>
        {snap.tags.length > 0 ? (
          <div className="field">
            <span>Tags</span>
            <div className="actions">
              {snap.tags.map((tag) => (
                <label key={tag.id} className="checkline">
                  <input type="checkbox" checked={tagIds.includes(tag.id)} onChange={() => toggleId(tagIds, tag.id, setTagIds)} />
                  <span>{tag.name}</span>
                </label>
              ))}
            </div>
          </div>
        ) : null}
        {snap.extensions.length > 0 ? (
          <div className="field">
            <span>Extensions</span>
            <div className="actions">
              {snap.extensions.map((ext) => (
                <label key={ext.id} className="checkline">
                  <input type="checkbox" checked={extensionIds.includes(ext.id)} onChange={() => toggleId(extensionIds, ext.id, setExtensionIds)} />
                  <span>{ext.name}</span>
                </label>
              ))}
            </div>
          </div>
        ) : null}
        <div className="actions">
          <label className="checkline"><input type="checkbox" checked={openCheck} onChange={(event) => setOpenCheck(event.target.checked)} /><span>Open check page</span></label>
          <label className="checkline"><input type="checkbox" checked={storage.cookies} onChange={(event) => setStorage({ ...storage, cookies: event.target.checked })} /><span>Cookies</span></label>
          <label className="checkline"><input type="checkbox" checked={storage.localStorage} onChange={(event) => setStorage({ ...storage, localStorage: event.target.checked })} /><span>LocalStorage</span></label>
          <label className="checkline"><input type="checkbox" checked={storage.history} onChange={(event) => setStorage({ ...storage, history: event.target.checked })} /><span>History</span></label>
          <label className="checkline"><input type="checkbox" checked={storage.bookmarks} onChange={(event) => setStorage({ ...storage, bookmarks: event.target.checked })} /><span>Bookmarks</span></label>
          <label className="checkline"><input type="checkbox" checked={storage.extensions} onChange={(event) => setStorage({ ...storage, extensions: event.target.checked })} /><span>Extensions</span></label>
          <label className="checkline"><input type="checkbox" checked={storage.serviceWorkers} onChange={(event) => setStorage({ ...storage, serviceWorkers: event.target.checked })} /><span>Service Workers</span></label>
        </div>
        <button className="btn" type="button" onClick={() => {
          const startPages = startPagesText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
          const bookmarks = bookmarksText.split(/\r?\n/).map(parseBookmarkLine).filter((item): item is { name: string; url: string } => item !== null)
          void runTask(() => backend().saveTemplate({
            name,
            active: snap.templates.length === 0,
            body: {
              os,
              proxyMode,
              proxyId: proxyMode === 'specific' ? proxyId || undefined : undefined,
              tagIds,
              extensionIds,
              startPages,
              bookmarks,
              storage,
              notes,
              openCheck
            }
          }), { onError, onNotice }, 'Template saved', 'Could not save the template').then((ok) => { if (ok) resetForm() })
        }}>Save template</button>
      </div>
      {snap.templates.length === 0 ? <div className="empty"><h2>No templates</h2><p>A template sets the OS, proxy mode, start pages, bookmarks, extensions, storage, and tags for a new profile. The fingerprint is still generated per profile.</p></div> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>OS</th><th>Proxy</th><th>Active</th><th></th></tr></thead>
            <tbody>
              {snap.templates.map((template) => (
                <tr key={template.id}>
                  <td>{template.name}</td>
                  <td>{template.body.os === 'macos-intel' ? 'macos-arm' : template.body.os ?? 'Any'}</td>
                  <td>{template.body.proxyMode}</td>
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
