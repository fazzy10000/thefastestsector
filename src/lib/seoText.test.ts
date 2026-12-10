import { describe, expect, it } from 'vitest'
import { documentTitle, metaDescription } from './seoText'

describe('documentTitle', () => {
  it('keeps a short title with the site name and trims a long one to 60 characters', () => {
    expect(documentTitle('Monaco ePrix')).toBe('Monaco ePrix — The Fastest Sector')
    const long = documentTitle(
      'INDYCAR Reveals Phase One of the 2027 Schedule With Three Straight Weekends',
    )
    expect(long.length).toBeLessThanOrEqual(60)
    expect(long.endsWith('…')).toBe(true)
  })

  it('uses the site name alone for the homepage', () => {
    expect(documentTitle()).toBe('The Fastest Sector')
    expect(documentTitle('The Fastest Sector')).toBe('The Fastest Sector')
  })
})

describe('metaDescription', () => {
  it('decodes WordPress entities before measuring the description', () => {
    const raw = 'Singapore 2022 was a race of strategy and safety cars&#8230; &amp; a late call that changed the result for the leaders on track.'
    const description = metaDescription(raw)
    expect(description).not.toContain('&#')
    expect(description).not.toContain('&amp;')
    expect(description).toContain('…')
    expect(description).toContain('&')
    expect(description.length).toBeGreaterThanOrEqual(120)
    expect(description.length).toBeLessThanOrEqual(160)
  })

  it('puts the brand line after the tagline on the homepage description', () => {
    const description = metaDescription(
      'Home of quick, quirky and reliable motorsport content. Created by women, for everyone.',
    )
    expect(description).toBe(
      'Home of quick, quirky and reliable motorsport content. Created by women, for everyone. Motorsport news from The Fastest Sector.',
    )
    expect(metaDescription()).toBe(description)
    expect(description.length).toBeGreaterThanOrEqual(120)
    expect(description.length).toBeLessThanOrEqual(160)
  })

  it('shortens a long excerpt and lengthens a short one into the 120 to 160 range', () => {
    const long = metaDescription('word '.repeat(80))
    expect(long.length).toBeLessThanOrEqual(160)
    expect(long.endsWith('…')).toBe(true)
    const short = metaDescription('A short race report from Monaco.')
    expect(short.length).toBeGreaterThanOrEqual(120)
    expect(short.length).toBeLessThanOrEqual(160)
  })
})
