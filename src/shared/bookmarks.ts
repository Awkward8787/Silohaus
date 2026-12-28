import type { BookmarkEntry } from './types'

export function parseBookmarkLine(line: string): BookmarkEntry | null {
  const split = line.indexOf('::')
  if (split === -1) return null
  const name = line.slice(0, split).trim()
  const url = line.slice(split + 2).trim()
  if (!name || !/^https?:\/\//i.test(url)) return null
  return { name, url }
}

function maxBookmarkId(node: ChromeBookmarkNode): number {
  let max = Number(node.id) || 0
  for (const child of node.children ?? []) {
    max = Math.max(max, maxBookmarkId(child))
  }
  return max
}

/**
 * Merges profile bookmarks into Chromium's Bookmarks bar without clobbering
 * bookmarks or folders the user added inside the browser.
 */
export function chromeBookmarks(entries: BookmarkEntry[], existing?: string): string {
  let root: ChromeBookmarkFile
  try {
    root = existing ? (JSON.parse(existing) as ChromeBookmarkFile) : emptyFile()
    if (!root?.roots?.bookmark_bar || !Array.isArray(root.roots.bookmark_bar.children)) {
      root = emptyFile()
    }
  } catch {
    root = emptyFile()
  }
  const existingChildren = [...root.roots.bookmark_bar.children]
  const indexByUrl = new Map<string, number>()
  existingChildren.forEach((child, idx) => {
    if (child.type === 'url' && typeof child.url === 'string') {
      indexByUrl.set(child.url, idx)
    }
  })
  let nextId = Math.max(
    10,
    maxBookmarkId(root.roots.bookmark_bar),
    maxBookmarkId(root.roots.other),
    maxBookmarkId(root.roots.synced)
  ) + 1

  for (const entry of entries) {
    const existingIdx = indexByUrl.get(entry.url)
    if (existingIdx !== undefined) {
      existingChildren[existingIdx] = {
        ...existingChildren[existingIdx],
        name: entry.name,
        url: entry.url
      }
    } else {
      indexByUrl.set(entry.url, existingChildren.length)
      existingChildren.push({
        type: 'url',
        id: String(nextId++),
        name: entry.name,
        url: entry.url
      })
    }
  }
  root.roots.bookmark_bar.children = existingChildren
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
