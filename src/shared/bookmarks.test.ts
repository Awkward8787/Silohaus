import { describe, expect, it } from 'vitest'
import { chromeBookmarks, parseBookmarkLine } from './bookmarks'

describe('bookmarks', () => {
  it('parses name::url and writes the bookmark bar without dropping other roots', () => {
    expect(parseBookmarkLine('News::https://example.com')).toEqual({ name: 'News', url: 'https://example.com' })
    expect(parseBookmarkLine('nope')).toBeNull()
    const existing = chromeBookmarks([])
    const parsed = JSON.parse(existing) as { roots: { other: { name: string } } }
    const next = JSON.parse(chromeBookmarks([{ name: 'News', url: 'https://example.com' }], existing)) as {
      roots: { bookmark_bar: { children: Array<{ url: string }> }; other: { name: string } }
    }
    expect(next.roots.bookmark_bar.children[0].url).toBe('https://example.com')
    expect(next.roots.other.name).toBe(parsed.roots.other.name)
  })
})
