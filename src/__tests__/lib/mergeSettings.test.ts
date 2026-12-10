import { describe, expect, it } from 'vitest'
import { mergeSettings } from '../../lib/mergeSettings'
import { DEFAULT_SETTINGS } from '../../lib/types'

describe('mergeSettings', () => {
  it('fills missing brand descriptor and mission with empty strings', () => {
    const merged = mergeSettings({})
    expect(merged.brandDescriptor).toBe('')
    expect(merged.ourMission).toBe('')
    expect(merged.contactIntro).toBe('')
    expect(merged.siteTagline).toBe(DEFAULT_SETTINGS.siteTagline)
    expect(merged.ourStory).toBe(DEFAULT_SETTINGS.ourStory)
  })

  it('keeps trimmed brand descriptor and mission values', () => {
    const merged = mergeSettings({
      brandDescriptor: '  Quick reads.  ',
      ourMission: '  Cover every sector.  ',
      contactIntro: '  Say hello below.  ',
    })
    expect(merged.brandDescriptor).toBe('Quick reads.')
    expect(merged.ourMission).toBe('Cover every sector.')
    expect(merged.contactIntro).toBe('Say hello below.')
  })

  it('falls back when tagline and story are blank', () => {
    const merged = mergeSettings({ siteTagline: '   ', ourStory: '' })
    expect(merged.siteTagline).toBe(DEFAULT_SETTINGS.siteTagline)
    expect(merged.ourStory).toBe(DEFAULT_SETTINGS.ourStory)
    expect(merged.brandDescriptor).toBe('')
    expect(merged.ourMission).toBe('')
    expect(merged.contactIntro).toBe('')
  })
})
