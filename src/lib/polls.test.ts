import { describe, expect, it } from 'vitest'
import {
  SEEDED_WHEEL_POLL,
  isPollOpen,
  publicWriteIns,
  sanitizePoll,
  voteRemovalError,
  writeInKey,
} from './polls'

const base = {
  title: 'Who wins Monaco?',
  slug: 'Who-Wins-Monaco',
  description: 'Before lights out',
  category: 'formula-1',
  kind: 'prediction',
  status: 'published',
  closesAt: null,
  questions: [
    {
      id: 'winner',
      prompt: 'Who wins?',
      options: [
        { id: 'verstappen', label: 'Max Verstappen' },
        { id: 'leclerc', label: 'Charles Leclerc' },
      ],
    },
  ],
}

describe('sanitizePoll', () => {
  it('normalises a valid poll and lowercases the slug', () => {
    const result = sanitizePoll(base)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.poll.slug).toBe('who-wins-monaco')
    expect(result.poll.kind).toBe('prediction')
    expect(result.poll.questions).toHaveLength(1)
  })

  it('rejects a missing title, a short option list, and an Other option id', () => {
    expect(sanitizePoll({ ...base, title: '  ' }).ok).toBe(false)
    expect(sanitizePoll({ ...base, questions: [{ id: 'q', prompt: 'Q', options: [{ id: 'a', label: 'A' }] }] }).ok).toBe(false)
    const withOther = sanitizePoll({
      ...base,
      questions: [
        {
          id: 'winner',
          prompt: 'Who wins?',
          options: [
            { id: 'verstappen', label: 'Max' },
            { id: '__other__', label: 'Other' },
          ],
        },
      ],
    })
    expect(withOther.ok).toBe(false)
  })
})

describe('write-ins and vote locks', () => {
  it('groups write-ins by trimmed lowercase text', () => {
    expect(writeInKey('  Max   Verstappen ')).toBe('max verstappen')
  })

  it('shows only write-ins from two or more fans, up to five, skipping hidden ones', () => {
    const rows = [
      { otherKey: 'max verstappen', otherText: 'Max Verstappen', count: 3, hidden: false },
      { otherKey: 'hamilton', otherText: 'Hamilton', count: 1, hidden: false },
      { otherKey: 'norris', otherText: 'Norris', count: 2, hidden: true },
      { otherKey: 'leclerc', otherText: 'Leclerc', count: 2, hidden: false },
    ]
    expect(publicWriteIns(rows)).toEqual([
      { text: 'Max Verstappen', count: 3 },
      { text: 'Leclerc', count: 2 },
    ])
  })

  it('blocks removal of a question or option that already has votes', () => {
    const next = SEEDED_WHEEL_POLL.questions
    expect(voteRemovalError(next, [])).toBeNull()
    expect(voteRemovalError(next, [{ questionId: 'missing', optionId: 'f1' }])).toMatch(/cannot be removed/)
    expect(voteRemovalError(next, [{ questionId: 'series', optionId: 'gone' }])).toMatch(/cannot be removed/)
    expect(voteRemovalError(next, [{ questionId: 'series', optionId: '__other__' }])).toBeNull()
  })

  it('treats a past close time as closed', () => {
    expect(isPollOpen('published', null, 10)).toBe(true)
    expect(isPollOpen('published', 5, 10)).toBe(false)
    expect(isPollOpen('draft', null, 10)).toBe(false)
  })
})
