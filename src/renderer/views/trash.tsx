import { useState } from 'react'
import type { Snapshot } from '../../shared/bridge'
import { backend } from '../api'
import { formatWhen } from '../App'
import { ConfirmDialog, runTask } from '../ui'

export function TrashView({ snap, onError, onNotice }: { snap: Snapshot; onError: (message: string | null) => void; onNotice: (message: string | null) => void }) {
  const hours = snap.settings.trashHours
  const [confirm, setConfirm] = useState(false)
  return (
    <>
      <header className="top">
        <div>
          <h1>Trash</h1>
          <p className="counts">Profiles stay here for {hours} hours, then they are removed on the next launch of Silohaus.</p>
        </div>
        <button className="btn-danger" type="button" disabled={snap.trash.length === 0} onClick={() => setConfirm(true)}>Delete all now</button>
      </header>
      {snap.trash.length === 0 ? <div className="empty"><h2>Trash is empty</h2><p>Move a profile to trash from the profile list. Restore puts it back with the same fingerprint and cookies.</p></div> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Trashed</th><th></th></tr></thead>
            <tbody>
              {snap.trash.map((profile) => (
                <tr key={profile.id}>
                  <td>{profile.name}</td>
                  <td>{formatWhen(profile.trashedAt)}</td>
                  <td><button className="btn" type="button" onClick={() => void runTask(() => backend().restore([profile.id]), { onError, onNotice }, 'Profile restored', 'Could not restore the profile')}>Restore</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {confirm ? <ConfirmDialog title="Delete everything in trash?" message={`Delete all ${snap.trash.length} profiles in trash now? This cannot be undone. Profiles that are not in trash stay on this computer.`} confirmLabel="Delete all" onCancel={() => setConfirm(false)} onConfirm={() => { setConfirm(false); void runTask(() => backend().purge(), { onError, onNotice }, 'Trash emptied', 'Could not empty trash') }} /> : null}
    </>
  )
}
