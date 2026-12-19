import type { Snapshot } from '../../shared/bridge'
import { backend } from '../api'
import { formatWhen } from '../App'

export function TrashView({ snap, onError }: { snap: Snapshot; onError: (message: string | null) => void }) {
  const hours = snap.settings.trashHours
  return (
    <>
      <header className="top">
        <div>
          <h1>Trash</h1>
          <p className="counts">Profiles stay here for {hours} hours, then they are removed on the next launch of Silohaus.</p>
        </div>
        <button className="btn-danger" type="button" onClick={() => {
          if (!window.confirm(`Delete all ${snap.trash.length} profiles in trash now? This cannot be undone.`)) return
          void backend().purge().catch((error: unknown) => onError(error instanceof Error ? error.message : 'Could not empty trash'))
        }}>Delete all now</button>
      </header>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Trashed</th><th></th></tr></thead>
          <tbody>
            {snap.trash.map((profile) => (
              <tr key={profile.id}>
                <td>{profile.name}</td>
                <td>{formatWhen(profile.trashedAt)}</td>
                <td><button className="btn" type="button" onClick={() => void backend().restore([profile.id])}>Restore</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {snap.trash.length === 0 ? <div className="empty"><h2>Trash is empty</h2><p>Move a profile to trash from the profile list. Restore puts it back with the same fingerprint and cookies.</p></div> : null}
      </div>
    </>
  )
}
