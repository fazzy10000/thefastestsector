import { describe, expect, it } from 'vitest'
import type { Env } from './env'
import { claimSlug, SlugRejected } from './articleStore'

describe('claimSlug', () => {
  it('rejects slugs reserved for series pages before touching the database', async () => {
    const env = {
      DB: {
        prepare() {
          throw new Error('reserved slugs must not query D1')
        },
      },
    } as unknown as Env
    await expect(claimSlug(env, 'article-1', 'drivers', null)).rejects.toBeInstanceOf(SlugRejected)
    await expect(claimSlug(env, 'article-1', 'Opinion', null)).rejects.toThrow(/reserved/)
  })
})
