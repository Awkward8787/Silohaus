import { useEffect, useMemo, useRef, useState } from 'react'
import type { ProfileListItem, Snapshot } from '../../shared/bridge'
import { queryProfiles, type ProfileQuery } from '../../shared/profiles/query'
import { freshnessLabel } from '../../shared/proxy/status'
import { generateFingerprint, hostFingerprintOs } from '../../shared/fingerprint/generate'
import { backend } from '../api'
import { ProfileMark, formatWhen } from '../App'
import { RowMenu, SelectBox, runTask } from '../ui'
import { ProfileDrawer } from './drawer'

const COLUMN_LABELS: Record<string, string> = {
  status: 'Status',
  name: 'Name',
  proxy: 'Proxy',
  tags: 'Tags',
  folder: 'Folder',
  launched: 'Last launch',
  created: 'Created',
  os: 'OS',
  notes: 'Notes',
  launches: 'Launches',
  cookies: 'Cookies',
  id: 'ID',
  action: 'Actions'
}
export function ProfilesView({ snap, onError, onNotice }: { snap: Snapshot; onError: (message: string | null) => void; onNotice: (message: string | null) => void }) {
  const [query, setQuery] = useState<ProfileQuery>({
    search: '',
    proxy: 'any',
    password: 'any',
    status: 'any',
    sort: 'created',
    direction: 'desc',
    page: 1,
    pageSize: snap.settings.pageSize
  })
  const [selected, setSelected] = useState<string[]>([])
  const [drawer, setDrawer] = useState<'new' | string | null>(null)
  const [confirm, setConfirm] = useState<{ id: string; message: string } | null>(null)
  const [columnsOpen, setColumnsOpen] = useState(false)
  const [pending, setPending] = useState<string[]>([])
  const opener = useRef<HTMLElement | null>(null)
  const columns = snap.settings.columns

  const result = useMemo(() => queryProfiles(snap.profiles, query), [snap.profiles, query])
  const rows = result.rows as ProfileListItem[]

  async function start(id: string, launchAnyway = false) {
    onError(null)
    setPending((current) => current.includes(id) ? current : [...current, id])
    try {
      const response = await backend().start(id, launchAnyway)
      if (!response.ok && response.action === 'confirm') setConfirm({ id, message: response.message ?? 'Launch anyway?' })
      else if (!response.ok) onError(response.message ?? 'Launch stopped')
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Launch stopped')
    } finally {
      setPending((current) => current.filter((item) => item !== id))
    }
  }

  async function startSelected() {
    for (const id of selected) {
      const row = snap.profiles.find((item) => item.id === id)
      if (row && !row.running) await start(id)
    }
  }

  async function stopSelected() {
    try {
      await backend().stopMany(selected)
      onError(null)
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Stop failed')
    }
  }

  useEffect(() => {
    function openNew() {
      setDrawer('new')
    }
    window.addEventListener('silohaus-new-profile', openNew)
    return () => window.removeEventListener('silohaus-new-profile', openNew)
  }, [])

  function closeDrawer() {
    setDrawer(null)
    opener.current?.focus()
  }

  async function quick() {
    try {
    const template = snap.templates.find((item) => item.active)
    const os = template?.body.os ?? hostFingerprintOs()
    const fingerprint = generateFingerprint({ os, osVersion: template?.body.osVersion })
    const profile = await backend().saveProfile({
      name: `Profile ${snap.counts.profiles + 1}`,
      icon: 'silo',
      iconColor: 'moss',
      folderId: template?.body.folderId ?? null,
      notes: template?.body.notes ?? '',
      proxyId: template?.body.proxyMode === 'specific' ? template.body.proxyId ?? null : null,
      templateId: template?.id ?? null,
      tagIds: template?.body.tagIds ?? [],
      extensionIds: [],
      startPages: template?.body.startPages ?? [],
      openCheck: template?.body.openCheck ?? true,
      bookmarks: [],
      storage: { cookies: true, passwords: true, extensions: true, localStorage: true, history: true, bookmarks: true, serviceWorkers: true },
      fingerprint,
      requireProxy: 'inherit',
      protectFromApi: false,
      launchSwitches: '',
      oneTime: false
    })
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setDrawer(profile.id)
    onNotice(`Created ${profile.name}`)
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Could not create the profile')
    }
  }

  return (
    <>
      <header className="top">
        <div>
          <h1>Profiles</h1>
          <p className="counts">
            <b>{snap.counts.profiles}</b> profiles · <b>{snap.counts.running}</b> running
          </p>
        </div>
        <div className="actions">
          <button className="btn-quiet" type="button" onClick={() => void quick()}>Quick profile</button>
          <button className="btn" type="button" onClick={(event) => { opener.current = event.currentTarget; setDrawer('new') }}>New profile</button>
        </div>
      </header>
      <div className="toolbar">
        <input className="search" value={query.search} placeholder="Search name, tags, or folders" aria-label="Search profiles" onChange={(event) => setQuery({ ...query, search: event.target.value, page: 1 })} />
        <SelectBox label="Proxy filter" value={query.proxy} options={[{ value: 'any', label: 'Any proxy' }, { value: 'none', label: 'No proxy' }, ...snap.proxies.map((proxy) => ({ value: proxy.id, label: proxy.name }))]} onChange={(value) => setQuery({ ...query, proxy: value as ProfileQuery['proxy'], page: 1 })} />
        <SelectBox label="Password filter" value={query.password} options={[{ value: 'any', label: 'Password: any' }, { value: 'set', label: 'Password set' }, { value: 'unset', label: 'No password' }]} onChange={(value) => setQuery({ ...query, password: value as ProfileQuery['password'], page: 1 })} />
        <SelectBox label="Status filter" value={query.status} options={[{ value: 'any', label: 'Any status' }, { value: 'running', label: 'Running' }, { value: 'stopped', label: 'Stopped' }, { value: 'error', label: 'Error' }]} onChange={(value) => setQuery({ ...query, status: value as ProfileQuery['status'], page: 1 })} />
        <SelectBox label="Sort" value={`${query.sort}:${query.direction}`} options={[{ value: 'created:desc', label: 'Newest' }, { value: 'created:asc', label: 'Oldest' }, { value: 'name:asc', label: 'Name A-Z' }, { value: 'launched:desc', label: 'Last launch' }]} onChange={(value) => {
          const [sort, direction] = value.split(':') as [ProfileQuery['sort'], ProfileQuery['direction']]
          setQuery({ ...query, sort, direction })
        }} />
        <button className="btn-quiet" type="button" onClick={() => setColumnsOpen((open) => !open)}>Columns</button>
      </div>
      {columnsOpen ? (
        <div className="filters">
          {['status', 'name', 'proxy', 'tags', 'folder', 'launched', 'created', 'os', 'notes', 'launches', 'cookies', 'id', 'action'].map((id) => (
            <label key={id} className="checkline">
              <input
                type="checkbox"
                checked={columns.includes(id)}
                onChange={(event) => {
                  const next = event.target.checked ? [...columns, id] : columns.filter((item) => item !== id)
                  void backend().updateSettings({ columns: next })
                }}
              />
              <span>{COLUMN_LABELS[id] ?? id}</span>
            </label>
          ))}
        </div>
      ) : null}
      {selected.length ? (
        <div className="bulk">
          <span>{selected.length} selected</span>
          <SelectBox label="Add tag" value="" options={[{ value: '', label: 'Add tag' }, ...snap.tags.map((tag) => ({ value: tag.id, label: tag.name }))]} onChange={(value) => { if (value) void runTask(() => backend().bulk(selected, { addTagIds: [value] }), { onError, onNotice }, 'Tag added', 'Could not add the tag') }} />
          <SelectBox label="Set folder" value="" options={[{ value: '', label: 'Set folder' }, ...snap.folders.map((folder) => ({ value: folder.id, label: folder.name }))]} onChange={(value) => void runTask(() => backend().bulk(selected, { folderId: value || null }), { onError, onNotice }, 'Folder updated', 'Could not set the folder')} />
          <SelectBox label="Set proxy" value="" options={[{ value: '', label: 'Set proxy' }, ...snap.proxies.map((proxy) => ({ value: proxy.id, label: proxy.name }))]} onChange={(value) => void runTask(() => backend().bulk(selected, { proxyId: value || null }), { onError, onNotice }, 'Proxy updated', 'Could not set the proxy')} />
          <button className="btn" type="button" onClick={() => void startSelected()} disabled={snap.license.readonly}>Start</button>
          <button className="btn-quiet" type="button" onClick={() => void stopSelected()}>Stop</button>
          <button className="btn-quiet" type="button" onClick={() => void runTask(() => backend().exportProfiles(selected), { onError, onNotice }, 'Export ready', 'Could not export profiles')}>Export</button>
          <button className="btn-danger" type="button" onClick={() => void runTask(() => backend().trash(selected), { onError, onNotice }, 'Moved to trash', 'Could not move profiles to trash').then((ok) => { if (ok) setSelected([]) })}>Move to trash</button>
        </div>
      ) : null}
      {rows.length === 0 ? (
        <div className="empty">
          <h2>{snap.profiles.length === 0 ? 'No profiles yet' : 'No profiles match'}</h2>
          <p>Each profile opens in its own fingerprint-chromium window, with a separate cookie store, proxy, and fingerprint.</p>
          {snap.profiles.length === 0 ? <button className="btn" type="button" onClick={() => setDrawer('new')}>New profile</button> : null}
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th><input aria-label="Select all on this page" type="checkbox" checked={rows.every((row) => selected.includes(row.id))} onChange={(event) => setSelected(event.target.checked ? rows.map((row) => row.id) : [])} /></th>
                {columns.includes('status') ? <th>Status</th> : null}
                {columns.includes('name') ? <th>Name</th> : null}
                {columns.includes('proxy') ? <th>Proxy</th> : null}
                {columns.includes('tags') ? <th className="col-optional">Tags</th> : null}
                {columns.includes('folder') ? <th className="col-optional">Folder</th> : null}
                {columns.includes('launched') ? <th>Last launch</th> : null}
                {columns.includes('created') ? <th className="col-optional">Created</th> : null}
                {columns.includes('os') ? <th>OS</th> : null}
                {columns.includes('notes') ? <th className="col-optional">Notes</th> : null}
                {columns.includes('launches') ? <th className="col-optional">Launches</th> : null}
                {columns.includes('cookies') ? <th className="col-optional">Cookies</th> : null}
                {columns.includes('id') ? <th className="col-optional">ID</th> : null}
                {columns.includes('action') ? <th>Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className={selected.includes(row.id) ? 'selected' : undefined}>
                  <td><input aria-label={`Select ${row.name}`} type="checkbox" checked={selected.includes(row.id)} onChange={(event) => setSelected(event.target.checked ? [...selected, row.id] : selected.filter((id) => id !== row.id))} /></td>
                  {columns.includes('status') ? <td><Live row={row} /></td> : null}
                  {columns.includes('name') ? (
                    <td>
                      <div className="name-cell">
                        <ProfileMark id={row.icon} color={row.iconColor} />
                        <button className="name-link" type="button" onClick={(event) => { opener.current = event.currentTarget; setDrawer(row.id) }}>{row.name}</button>
                      </div>
                    </td>
                  ) : null}
                  {columns.includes('proxy') ? <td className="mono">{row.proxyLabel ? <span className="status"><i className={`dot ${row.proxyFreshness}`} />{row.proxyLabel}<span className="sub">{freshnessLabel(row.proxyFreshness)}{row.country ? ` · ${row.country}` : ''}</span></span> : 'No proxy'}</td> : null}
                  {columns.includes('tags') ? <td className="col-optional"><span className="chips">{row.tagNames.map((tag) => <span className="chip" key={tag}>{tag}</span>)}</span></td> : null}
                  {columns.includes('folder') ? <td className="col-optional">{row.folderName ?? 'None'}</td> : null}
                  {columns.includes('launched') ? <td>{formatWhen(row.lastLaunchAt)}</td> : null}
                  {columns.includes('created') ? <td className="col-optional">{formatWhen(row.createdAt)}</td> : null}
                  {columns.includes('os') ? <td>{row.os}</td> : null}
                  {columns.includes('notes') ? <td className="col-optional">{row.notes || 'None'}</td> : null}
                  {columns.includes('launches') ? <td className="col-optional">{row.launchCount}</td> : null}
                  {columns.includes('cookies') ? <td className="col-optional">{row.cookieCount}</td> : null}
                  {columns.includes('id') ? <td className="sub col-optional">{row.id}</td> : null}
                  {columns.includes('action') ? (
                    <td>
                      <div className="actions">
                        {row.running ? <button className="btn-quiet launch-btn" type="button" onClick={() => void backend().stop(row.id)}>Stop</button> : <button className="btn launch-btn" type="button" disabled={pending.includes(row.id) || row.starting || snap.license.readonly} onClick={() => void start(row.id)}>{pending.includes(row.id) || row.starting ? 'Starting' : 'Start'}</button>}
                        <RowMenu label={`Actions for ${row.name}`} items={[
                          { id: 'edit', label: 'Edit', onSelect: () => { opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setDrawer(row.id) } },
                          { id: 'clone', label: 'Clone', onSelect: () => void runTask(() => backend().cloneProfile(row.id), { onError, onNotice }, `Cloned ${row.name}`, 'Could not clone the profile') },
                          { id: 'trash', label: 'Move to trash', onSelect: () => void runTask(() => backend().trash([row.id]), { onError, onNotice }, 'Moved to trash', 'Could not move the profile to trash') }
                        ]} />
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="pager">
        <span>{result.total} matching</span>
        <button className="btn-quiet" type="button" disabled={query.page <= 1} onClick={() => setQuery({ ...query, page: query.page - 1 })}>Previous</button>
        <span>Page {query.page}</span>
        <button className="btn-quiet" type="button" disabled={query.page * query.pageSize >= result.total} onClick={() => setQuery({ ...query, page: query.page + 1 })}>Next</button>
      </div>
      {drawer ? <ProfileDrawer snap={snap} profileId={drawer === 'new' ? null : drawer} onClose={closeDrawer} onError={onError} onNotice={onNotice} /> : null}
      {confirm ? (
        <div className="dialog-wrap">
          <div className="dialog" role="dialog" aria-labelledby="launch-title">
            <h2 id="launch-title">Proxy check failed</h2>
            <p>{confirm.message}</p>
            <div className="actions">
              <button className="btn-quiet" type="button" onClick={() => setConfirm(null)}>Cancel</button>
              <button className="btn" type="button" onClick={() => { const id = confirm.id; setConfirm(null); void start(id, true) }}>Launch anyway</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}

function Live({ row }: { row: ProfileListItem }) {
  if (row.running && row.live === 'checking') return <span className="pill checking">Checking</span>
  if (row.running && row.live === 'ok') return <span className="pill live">Live <code>{row.exitIp ?? ''}</code></span>
  if (row.running && row.live === 'lost') return <span className="pill halted">Halted <code>{row.error || 'Proxy lost'}</code></span>
  if (!row.running && row.error) return <span className="pill halted">Blocked <code>{row.error}</code></span>
  if (row.running) return <span className="pill">Direct</span>
  return <span className="pill">Idle</span>
}
