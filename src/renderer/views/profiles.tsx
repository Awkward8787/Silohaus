import { useMemo, useState } from 'react'
import type { ProfileListItem, Snapshot } from '../../shared/bridge'
import { queryProfiles, type ProfileQuery } from '../../shared/profiles/query'
import { freshnessLabel } from '../../shared/proxy/status'
import { generateFingerprint } from '../../shared/fingerprint/generate'
import { backend } from '../api'
import { ProfileMark, formatWhen } from '../App'
import { ProfileDrawer } from './drawer'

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
  const [menu, setMenu] = useState<string | null>(null)
  const [columnsOpen, setColumnsOpen] = useState(false)
  const columns = snap.settings.columns

  const result = useMemo(() => queryProfiles(snap.profiles, query), [snap.profiles, query])
  const rows = result.rows as ProfileListItem[]

  async function start(id: string, launchAnyway = false) {
    onError(null)
    const response = await backend().start(id, launchAnyway)
    if (!response.ok && response.action === 'confirm') setConfirm({ id, message: response.message ?? 'Launch anyway?' })
    else if (!response.ok) onError(response.message ?? 'Launch stopped')
  }

  async function quick() {
    const template = snap.templates.find((item) => item.active)
    const os = template?.body.os ?? 'windows'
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
    setDrawer(profile.id)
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
          <button className="btn" type="button" onClick={() => setDrawer('new')}>New profile</button>
        </div>
      </header>
      <div className="toolbar">
        <input className="search" value={query.search} placeholder="Search name, tags, or folders" aria-label="Search profiles" onChange={(event) => setQuery({ ...query, search: event.target.value, page: 1 })} />
        <select aria-label="Proxy filter" value={query.proxy} onChange={(event) => setQuery({ ...query, proxy: event.target.value as ProfileQuery['proxy'], page: 1 })}>
          <option value="any">Any proxy</option>
          <option value="none">No proxy</option>
          {snap.proxies.map((proxy) => <option key={proxy.id} value={proxy.id}>{proxy.name}</option>)}
        </select>
        <select aria-label="Password filter" value={query.password} onChange={(event) => setQuery({ ...query, password: event.target.value as ProfileQuery['password'], page: 1 })}>
          <option value="any">Password: any</option>
          <option value="set">Password set</option>
          <option value="unset">No password</option>
        </select>
        <select aria-label="Status filter" value={query.status} onChange={(event) => setQuery({ ...query, status: event.target.value as ProfileQuery['status'], page: 1 })}>
          <option value="any">Any status</option>
          <option value="running">Running</option>
          <option value="stopped">Stopped</option>
          <option value="error">Error</option>
        </select>
        <select aria-label="Sort" value={`${query.sort}:${query.direction}`} onChange={(event) => {
          const [sort, direction] = event.target.value.split(':') as [ProfileQuery['sort'], ProfileQuery['direction']]
          setQuery({ ...query, sort, direction })
        }}>
          <option value="created:desc">Newest</option>
          <option value="created:asc">Oldest</option>
          <option value="name:asc">Name A–Z</option>
          <option value="launched:desc">Last launch</option>
        </select>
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
              <span>{id}</span>
            </label>
          ))}
        </div>
      ) : null}
      {selected.length ? (
        <div className="bulk">
          <span>{selected.length} selected</span>
          <select aria-label="Add tag" defaultValue="" onChange={(event) => { if (event.target.value) void backend().bulk(selected, { addTagIds: [event.target.value] }) }}>
            <option value="">Add tag</option>
            {snap.tags.map((tag) => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
          </select>
          <select aria-label="Set folder" defaultValue="" onChange={(event) => void backend().bulk(selected, { folderId: event.target.value || null })}>
            <option value="">Set folder</option>
            {snap.folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
          </select>
          <select aria-label="Set proxy" defaultValue="" onChange={(event) => void backend().bulk(selected, { proxyId: event.target.value || null })}>
            <option value="">Set proxy</option>
            {snap.proxies.map((proxy) => <option key={proxy.id} value={proxy.id}>{proxy.name}</option>)}
          </select>
          <button className="btn-quiet" type="button" onClick={() => void backend().exportProfiles(selected)}>Export</button>
          <button className="btn-danger" type="button" onClick={() => void backend().trash(selected).then(() => setSelected([]))}>Move to trash</button>
        </div>
      ) : null}
      {rows.length === 0 ? (
        <div className="empty">
          <h2>{snap.profiles.length === 0 ? 'No profiles yet' : 'No profiles match'}</h2>
          <p>Each profile opens in its own Chrome window, with a separate cookie store, proxy, and fingerprint.</p>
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
                {columns.includes('tags') ? <th>Tags</th> : null}
                {columns.includes('folder') ? <th>Folder</th> : null}
                {columns.includes('launched') ? <th>Last launch</th> : null}
                {columns.includes('created') ? <th>Created</th> : null}
                {columns.includes('os') ? <th>OS</th> : null}
                {columns.includes('notes') ? <th>Notes</th> : null}
                {columns.includes('launches') ? <th>Launches</th> : null}
                {columns.includes('cookies') ? <th>Cookies</th> : null}
                {columns.includes('id') ? <th>ID</th> : null}
                {columns.includes('action') ? <th>Start</th> : null}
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
                        <button className="btn-quiet" type="button" onClick={() => setDrawer(row.id)}>{row.name}</button>
                      </div>
                    </td>
                  ) : null}
                  {columns.includes('proxy') ? <td>{row.proxyLabel ? <span className="status"><i className={`dot ${row.proxyFreshness}`} />{row.proxyLabel}<span className="sub">{freshnessLabel(row.proxyFreshness)}{row.country ? ` · ${row.country}` : ''}</span></span> : 'No proxy'}</td> : null}
                  {columns.includes('tags') ? <td><span className="chips">{row.tagNames.map((tag) => <span className="chip" key={tag}>{tag}</span>)}</span></td> : null}
                  {columns.includes('folder') ? <td>{row.folderName ?? 'None'}</td> : null}
                  {columns.includes('launched') ? <td>{formatWhen(row.lastLaunchAt)}</td> : null}
                  {columns.includes('created') ? <td>{formatWhen(row.createdAt)}</td> : null}
                  {columns.includes('os') ? <td>{row.os}</td> : null}
                  {columns.includes('notes') ? <td>{row.notes || 'None'}</td> : null}
                  {columns.includes('launches') ? <td>{row.launchCount}</td> : null}
                  {columns.includes('cookies') ? <td>{row.cookieCount}</td> : null}
                  {columns.includes('id') ? <td className="sub">{row.id}</td> : null}
                  {columns.includes('action') ? (
                    <td>
                      <div className="actions">
                        {row.running ? <button className="btn-quiet icon-btn" type="button" onClick={() => void backend().stop(row.id)}>Stop</button> : <button className="btn icon-btn" type="button" onClick={() => void start(row.id)}>Start</button>}
                        <span className="menu">
                          <button className="btn-quiet" type="button" aria-label={`Actions for ${row.name}`} onClick={() => setMenu(menu === row.id ? null : row.id)}>···</button>
                          {menu === row.id ? (
                            <div>
                              <button type="button" onClick={() => { setDrawer(row.id); setMenu(null) }}>Edit</button>
                              <button type="button" onClick={() => void backend().cloneProfile(row.id)}>Clone</button>
                              <button type="button" onClick={() => void backend().trash([row.id])}>Move to trash</button>
                            </div>
                          ) : null}
                        </span>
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
      {drawer ? <ProfileDrawer snap={snap} profileId={drawer === 'new' ? null : drawer} onClose={() => setDrawer(null)} onError={onError} onNotice={onNotice} /> : null}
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
  if (!row.running) return <span className="status"><i className="dot" />Stopped</span>
  if (row.live === 'checking') return <span className="status"><i className="dot checking" />Checking</span>
  if (row.live === 'lost') return <span className="status"><i className="dot lost" />Proxy lost</span>
  if (row.live === 'ok') return <span className="status"><i className="dot ok" />OK {row.exitIp}{row.country ? ` · ${row.country}` : ''}</span>
  return <span className="status"><i className="dot" />Direct</span>
}
