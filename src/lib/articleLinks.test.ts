import { describe, expect, it } from 'vitest'
import { absolutizeBareLinks, rewriteArticleLinks } from './articleLinks'
import { slugify } from './slug'

const cleanIndy = '/indycar/indycar-reveals-phase-one-of-2027-schedule-three-straight-weekends-to-start-the-season'
const live = (slug: string) =>
  slug === 'monaco-eprix' ? '/formula-e/monaco-eprix' : slug.includes('indycar-reveals-phase-one') ? cleanIndy : null

describe('slugify', () => {
  it('lowercases and strips punctuation', () => {
    expect(
      slugify('INDYCAR-Reveals-Phase-One-of-2027-Schedule:-Three-Straight-Weekends-to-Start-the-Season'),
    ).toBe('indycar-reveals-phase-one-of-2027-schedule-three-straight-weekends-to-start-the-season')
    expect(slugify("Why Colapinto's penalty stuck")).toBe('why-colapinto-s-penalty-stuck')
  })
})

describe('article links', () => {
  it('adds https to a bare domain and leaves real files alone', () => {
    expect(absolutizeBareLinks('<a href="twitter.com/tfs">x</a>')).toBe(
      '<a href="https://twitter.com/tfs">x</a>',
    )
    expect(absolutizeBareLinks('<img href="photo.jpg">')).toBe('<img href="photo.jpg">')
  })

  it('points dated, legacy, and messy links at the live path', () => {
    const html = [
      '<a href="https://thefastestsector.com/2026/05/19/monaco-eprix/">a</a>',
      '<a href="https://thefastestsectorcom.wpcomstaging.com/article/monaco-eprix">b</a>',
      '<a href="/indycar/INDYCAR-Reveals-Phase-One-of-2027-Schedule:-Three-Straight-Weekends-to-Start-the-Season">c</a>',
      '<a href="facebook.com">d</a>',
      '<a href="https://www.formula1.com/en">e</a>',
    ].join('')
    const next = rewriteArticleLinks(html, live)
    expect(next).toContain('href="/formula-e/monaco-eprix"')
    expect(next).toContain('href="/indycar/indycar-reveals-phase-one-of-2027-schedule-three-straight-weekends-to-start-the-season"')
    expect(next).toContain('href="https://facebook.com"')
    expect(next).toContain('href="https://www.formula1.com/en"')
    expect(next.match(/\/formula-e\/monaco-eprix/g)).toHaveLength(2)
  })
})
