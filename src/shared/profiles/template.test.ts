import { describe, expect, it } from 'vitest'
import type { TemplateView } from '../bridge'
import { pickTemplateProxy, resolveTemplateDraft } from './template'

describe('templates and random proxy resolution', () => {
  const proxies = [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }]

  it('picks random, specific, or no proxy according to proxyMode', () => {
    expect(pickTemplateProxy({ proxyMode: 'none', tagIds: [], startPages: [], openCheck: true }, proxies)).toBeNull()
    expect(pickTemplateProxy({ proxyMode: 'specific', proxyId: 'p2', tagIds: [], startPages: [], openCheck: true }, proxies)).toBe('p2')
    expect(pickTemplateProxy({ proxyMode: 'random', tagIds: [], startPages: [], openCheck: true }, proxies, () => 0.99)).toBe('p3')
    expect(
      pickTemplateProxy({ proxyMode: 'random', proxyIds: ['p1', 'p2'], tagIds: [], startPages: [], openCheck: true }, proxies, () => 0.0)
    ).toBe('p1')
  })

  it('applies all template fields to a resolved profile draft', () => {
    const template: TemplateView = {
      id: 'tpl-1',
      name: 'Full',
      active: true,
      body: {
        os: 'windows',
        proxyMode: 'random',
        tagIds: ['t1'],
        extensionIds: ['e1'],
        startPages: ['https://example.com'],
        bookmarks: [{ name: 'Home', url: 'https://home.example' }],
        storage: { history: false, localStorage: false },
        notes: 'From template',
        openCheck: false,
        requireProxy: 'on',
        protectFromApi: true,
        launchSwitches: '--mute-audio'
      }
    }
    const draft = resolveTemplateDraft({ template, proxies, name: 'Profile 1', rng: () => 0.4 })
    expect(draft.proxyId).toBe('p2')
    expect(draft.templateId).toBe('tpl-1')
    expect(draft.tagIds).toEqual(['t1'])
    expect(draft.extensionIds).toEqual(['e1'])
    expect(draft.startPages).toEqual(['https://example.com'])
    expect(draft.bookmarks).toEqual([{ name: 'Home', url: 'https://home.example' }])
    expect(draft.storage.history).toBe(false)
    expect(draft.storage.localStorage).toBe(false)
    expect(draft.storage.cookies).toBe(true)
    expect(draft.notes).toBe('From template')
    expect(draft.openCheck).toBe(false)
    expect(draft.requireProxy).toBe('on')
    expect(draft.protectFromApi).toBe(true)
    expect(draft.launchSwitches).toBe('--mute-audio')
  })
})
