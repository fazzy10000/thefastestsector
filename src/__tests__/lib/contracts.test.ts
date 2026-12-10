import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../lib/types'
import {
  ArticleDetailResponseSchema,
  ArticleSchema,
  ArticlesListResponseSchema,
  AuthMeResponseSchema,
  QuizSchema,
  QuizzesResponseSchema,
  ScheduleResponseSchema,
  SiteSettingsResponseSchema,
  StandingsResponseSchema,
  parseContract,
} from '../../lib/contracts'

describe('shared API Zod contracts', () => {
  const sampleArticle = {
    id: 'e2e-article-f1',
    title: 'Monaco Strategy Breakdown',
    slug: 'e2e-seeded-f1-story',
    excerpt: 'How track position shaped Sunday in Monte Carlo.',
    content: '<p>Full race analysis.</p>',
    featuredImage: '/media/images/monaco.jpg',
    category: 'formula-1',
    contentType: 'news',
    tags: ['monaco', 'f1'],
    author: 'TFS Desk',
    authorId: 'e2e-author-1',
    editor: '',
    editorId: '',
    reviewedBy: '',
    reviewedById: '',
    reviewedAt: null,
    status: 'published',
    featured: true,
    scheduledAt: null,
    createdAt: 1_760_000_000_000,
    updatedAt: 1_760_000_000_000,
    publishedAt: 1_760_000_000_000,
  }

  it('validates article list and detail responses (public + staff counts + legacy blank contentType)', () => {
    expect(parseContract(ArticleSchema, { ...sampleArticle, contentType: '' })).toMatchObject({
      slug: 'e2e-seeded-f1-story',
    })

    const listPayload = parseContract(ArticlesListResponseSchema, {
      articles: [sampleArticle],
      total: 1,
      page: 1,
      limit: 24,
      counts: {
        all: 2,
        published: 1,
        draft: 1,
        ready_for_review: 0,
        scheduled: 0,
      },
    })
    expect(listPayload.articles).toHaveLength(1)

    const detailPayload = parseContract(ArticleDetailResponseSchema, { article: sampleArticle })
    expect(detailPayload.article.id).toBe('e2e-article-f1')
  })

  it('validates standings and schedule responses', () => {
    const standings = parseContract(StandingsResponseSchema, {
      season: '2026',
      round: '7',
      drivers: [
        {
          position: 1,
          name: 'Max Verstappen',
          team: 'Red Bull',
          nationality: 'Dutch',
          points: 136.5,
          wins: 4,
          code: 'VER',
        },
      ],
      constructors: [
        {
          position: 1,
          name: 'McLaren',
          nationality: 'British',
          points: 210,
          wins: null,
        },
      ],
      fetchedAt: 1_760_000_000_000,
      source: 'https://www.fiaformula2.com/en/standings/2026',
      stale: false,
    })
    expect(standings.drivers[0].points).toBe(136.5)

    const schedule = parseContract(ScheduleResponseSchema, {
      events: [
        {
          id: 'f1-2026-monaco',
          name: 'Monaco Grand Prix',
          circuit: 'Monaco',
          location: 'Monte Carlo',
          country: 'Monaco',
          countryCode: 'MC',
          date: '2026-05-22',
          endDate: '2026-05-24',
          series: 'f1',
          round: 8,
          status: 'upcoming',
        },
      ],
      syncedAt: 1_760_000_000_000,
      sources: {
        f1: {
          ok: true,
          source: 'https://api.jolpi.ca/ergast/f1/2026',
          count: 1,
          syncedAt: 1_760_000_000_000,
        },
      },
    })
    expect(schedule.events[0].series).toBe('f1')
  })

  it('validates quiz, site settings, and auth/me responses', () => {
    const quiz = parseContract(QuizSchema, {
      id: 'e2e-quiz-f1',
      title: 'Monaco Trivia',
      slug: 'e2e-seeded-f1-quiz',
      description: 'Ten quick questions on Monte Carlo.',
      category: 'formula-1',
      featuredImage: '',
      questions: [
        {
          id: 'q1',
          question: 'Which corner is the slowest hairpin in F1?',
          options: ['Fairmont Hairpin', 'Rascasse', 'Sainte Devote', 'Mirabeau'],
          correctIndex: 0,
          explanation: 'Fairmont (formerly Loews) Hairpin is taken at roughly 48 km/h.',
        },
      ],
      status: 'published',
      createdAt: 1_760_000_000_000,
      updatedAt: 1_760_000_000_000,
    })
    expect(parseContract(QuizzesResponseSchema, { quizzes: [quiz] }).quizzes).toHaveLength(1)

    const settings = parseContract(SiteSettingsResponseSchema, { settings: DEFAULT_SETTINGS })
    expect(settings.settings.siteName).toBe('The Fastest Sector')
    expect(settings.settings.brandDescriptor).toBe('')
    expect(settings.settings.ourMission).toBe('')
    expect(settings.settings.contactIntro).toBe('')

    const {
      brandDescriptor: _brandDescriptor,
      ourMission: _ourMission,
      contactIntro: _contactIntro,
      ...legacySettings
    } = DEFAULT_SETTINGS
    const legacy = parseContract(SiteSettingsResponseSchema, { settings: legacySettings })
    expect(legacy.settings.brandDescriptor).toBe('')
    expect(legacy.settings.ourMission).toBe('')
    expect(legacy.settings.contactIntro).toBe('')

    expect(parseContract(AuthMeResponseSchema, { user: null }).user).toBeNull()
    expect(
      parseContract(AuthMeResponseSchema, {
        user: {
          uid: 'admin-1',
          email: 'e2e-admin@tfs.local',
          displayName: 'E2E Admin',
          role: 'admin',
        },
      }).user?.role,
    ).toBe('admin')
  })

  it('throws descriptive errors when payloads violate a schema', () => {
    expect(() =>
      parseContract(AuthMeResponseSchema, { user: { uid: '' } }, 'GET /api/auth/me'),
    ).toThrow(/GET \/api\/auth\/me failed contract validation/)
  })
})
