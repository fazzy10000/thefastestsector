import { describe, expect, it } from 'vitest'
import {
  ARTICLE_BY_SLUG,
  ARTICLE_PRERENDER_BY_SLUG,
  ARTICLE_REDIRECT_BY_SLUG,
  ARTICLE_ROW_BY_SLUG,
  ARTICLE_SLUG_CLASH,
  ARTICLE_SLUG_REDIRECT_DELETE,
} from './articleSql'
import { listPillarPaths, STORY_CANDIDATE_SQL, STORY_RECENT_SQL } from './pillarPages'

describe('D1 read bounds', () => {
  it('loads story candidates with a bounded category read', () => {
    expect(STORY_CANDIDATE_SQL).toContain('category = ?')
    expect(STORY_CANDIDATE_SQL).toContain('LIMIT 40')
    expect(STORY_CANDIDATE_SQL.toLowerCase()).not.toContain('like')
    expect(STORY_RECENT_SQL).toContain('LIMIT 40')
    expect(STORY_RECENT_SQL.toLowerCase()).not.toContain('like')
  })

  it('looks up article slugs without COLLATE NOCASE', () => {
    for (const sql of [
      ARTICLE_BY_SLUG,
      ARTICLE_REDIRECT_BY_SLUG,
      ARTICLE_PRERENDER_BY_SLUG,
      ARTICLE_ROW_BY_SLUG,
      ARTICLE_SLUG_CLASH,
      ARTICLE_SLUG_REDIRECT_DELETE,
    ]) {
      expect(sql).not.toContain('COLLATE NOCASE')
      expect(sql).toContain('slug = ?')
    }
  })

  it('builds sitemap pillar paths from snapshots, not resolvePillar', () => {
    const body = listPillarPaths.toString()
    expect(body).not.toContain('resolvePillar')
    expect(body).not.toContain('getF1Standings')
    expect(body).toContain('readStoredStandings')
    expect(body).toContain('readScheduleSnapshot')
  })
})
