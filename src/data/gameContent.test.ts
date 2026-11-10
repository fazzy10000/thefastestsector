import { describe, expect, it } from 'vitest'
import { defaultGamesContent, sanitizeGamesContent } from './gameContent'

describe('sanitizeGamesContent', () => {
  it('keeps the full catalog and fills gaps from the originals', () => {
    const content = sanitizeGamesContent({
      games: [{ id: 'lights-out', title: '  Reaction test  ', enabled: false }],
      flagQuestions: [{ code: 'mco', country: 'Monaco', options: ['Monaco', 'Italy'], correctIndex: 0 }],
      poll: { question: 'Best race?', options: [{ id: 'f1', label: 'Formula 1' }, { label: 'IndyCar' }] },
    })
    expect(content.games).toHaveLength(15)
    expect(content.games.map((g) => g.id)).toContain('formation-lap')
    expect(content.games[0]).toMatchObject({ title: 'Reaction test', enabled: false })
    expect(content.games[1].title).toBe(defaultGamesContent().games[1].title)
    expect(content.flagQuestions).toEqual([
      { code: 'MCO', country: 'Monaco', options: ['Monaco', 'Italy'], correctIndex: 0 },
    ])
    expect(content.poll.options.map((o) => o.label)).toEqual(['Formula 1', 'IndyCar'])
  })

  it('falls back when the saved copy is unusable', () => {
    const content = sanitizeGamesContent({ flagQuestions: [], poll: { question: '', options: [] } })
    expect(content.flagQuestions.length).toBeGreaterThan(0)
    expect(content.poll.question).toBe(defaultGamesContent().poll.question)
  })
})
