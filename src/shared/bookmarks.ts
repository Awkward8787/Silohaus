import type { BookmarkEntry } from './types'

export function parseBookmarkLine(line: string): BookmarkEntry | null {
  const split = line.indexOf('::')
  if (split === -1) return null
  const name = line.slice(0, split).trim()
  const url = line.slice(split + 2).trim()
  if (!name || !/^https?:\/\//i.test(url)) return null
  return { name, url }
}

export function chromeBookmarks(entries: BookmarkEntry[], existing?: string): string {
  const root = existing ? (JSON.parse(existing) as ChromeBookmarkFile) : emptyFile()
  root.roots.bookmark_bar.children = entries.map((entry, index) => ({
    type: 'url',
    id: String(index + 10),
    name: entry.name,
    url: entry.url
  }))
  root.roots.bookmark_bar.date_modified = String(Math.floor(Date.now() / 1000))
  return JSON.stringify(root, null, 2)
}

interface ChromeBookmarkNode {
  type: string
  id: string
  name: string
  url?: string
  children?: ChromeBookmarkNode[]
  date_modified?: string
}

interface ChromeBookmarkFile {
  checksum: string
  roots: {
    bookmark_bar: ChromeBookmarkNode & { children: ChromeBookmarkNode[] }
    other: ChromeBookmarkNode & { children: ChromeBookmarkNode[] }
    synced: ChromeBookmarkNode & { children: ChromeBookmarkNode[] }
  }
  version: number
}

function emptyFile(): ChromeBookmarkFile {
  const folder = (id: string, name: string): ChromeBookmarkNode & { children: ChromeBookmarkNode[] } => ({
    children: [],
    date_modified: '0',
    id,
    name,
    type: 'folder'
  })
  return {
    checksum: '',
    roots: {
      bookmark_bar: folder('1', 'Bookmarks bar'),
      other: folder('2', 'Other bookmarks'),
      synced: folder('3', 'Mobile bookmarks')
    },
    version: 1
  }
}
