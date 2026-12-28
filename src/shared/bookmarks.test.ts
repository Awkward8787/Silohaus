import { describe, expect, it } from 'vitest'
import { chromeBookmarks, parseBookmarkLine } from './bookmarks'

describe('bookmarks', () => {
  it('parses name::url and merges profile bookmarks without clobbering user-added browser bookmarks', () => {
    expect(parseBookmarkLine('News::https://example.com')).toEqual({ name: 'News', url: 'https://example.com' })
    expect(parseBookmarkLine('nope')).toBeNull()

    const initial = chromeBookmarks([{ name: 'InBrowser', url: 'https://inbrowser.example' }])
    const parsedInitial = JSON.parse(initial) as { roots: { other: { name: string } } }

    const merged = JSON.parse(
      chromeBookmarks(
        [
          { name: 'News', url: 'https://example.com' },
          { name: 'InBrowser Renamed', url: 'https://inbrowser.example' }
        ],
        initial
      )
    ) as {
      roots: { bookmark_bar: { children: Array<{ id: string; name: string; url: string }> }; other: { name: string } }
    }

    const urls = merged.roots.bookmark_bar.children.map((c) => c.url)
    expect(urls).toEqual(['https://inbrowser.example', 'https://example.com'])
    expect(merged.roots.bookmark_bar.children[0].name).toBe('InBrowser Renamed')
    expect(merged.roots.bookmark_bar.children[1].name).toBe('News')
    expect(merged.roots.other.name).toBe(parsedInitial.roots.other.name)
  })
})
