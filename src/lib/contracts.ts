import { z } from 'zod'

/**
 * Shared runtime API contracts matching `worker/api.ts` JSON responses and `src/lib/types.ts`.
 * Used across Worker D1 integration tests and Playwright local/live verification suites.
 */

export const CategorySchema = z.enum([
  'formula-1',
  'feeder-series',
  'formula-e',
  'indycar',
  'exclusive',
  'f1-academy',
  'other',
])

export const ContentTypeSchema = z.enum(['news', 'results', 'opinion'])

/** Legacy imported rows in D1 may store an empty string for `content_type` (treated as `news`). */
export const StoredContentTypeSchema = z.union([ContentTypeSchema, z.literal('')])

export const ArticleStatusSchema = z.enum([
  'draft',
  'ready_for_review',
  'published',
  'scheduled',
])

export const UserRoleSchema = z.enum(['admin', 'editor', 'author', 'seo'])

export const ArticleSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  slug: z.string().min(1),
  excerpt: z.string(),
  content: z.string(),
  featuredImage: z.string(),
  category: CategorySchema,
  contentType: StoredContentTypeSchema,
  tags: z.array(z.string()),
  author: z.string(),
  authorId: z.string(),
  editor: z.string().optional(),
  editorId: z.string().optional(),
  reviewedBy: z.string().optional(),
  reviewedById: z.string().optional(),
  reviewedAt: z.number().nullable().optional(),
  status: ArticleStatusSchema,
  featured: z.boolean(),
  scheduledAt: z.number().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
  publishedAt: z.number().nullable(),
})

export const ArticleCountsSchema = z.object({
  all: z.number().int().nonnegative(),
  published: z.number().int().nonnegative(),
  draft: z.number().int().nonnegative(),
  ready_for_review: z.number().int().nonnegative(),
  scheduled: z.number().int().nonnegative(),
})

export const ArticlesListResponseSchema = z.object({
  articles: z.array(ArticleSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  limit: z.number().int().nonnegative(),
  counts: ArticleCountsSchema.optional(),
})

export const ArticleDetailResponseSchema = z.object({
  article: ArticleSchema,
})

export const DriverStandingSchema = z.object({
  position: z.number().int(),
  name: z.string().min(1),
  team: z.string(),
  nationality: z.string(),
  points: z.number(),
  wins: z.number().int().nullable(),
  code: z.string(),
})

export const ConstructorStandingSchema = z.object({
  position: z.number().int(),
  name: z.string().min(1),
  nationality: z.string(),
  points: z.number(),
  wins: z.number().int().nullable(),
})

export const StandingsResponseSchema = z.object({
  season: z.string(),
  round: z.string(),
  drivers: z.array(DriverStandingSchema),
  constructors: z.array(ConstructorStandingSchema),
  fetchedAt: z.number(),
  source: z.string().optional(),
  stale: z.boolean().optional(),
})

export const ScheduleSeriesSchema = z.enum([
  'f1',
  'f2',
  'f3',
  'fe',
  'indycar',
  'f1-academy',
])

export const RaceStatusSchema = z.enum(['upcoming', 'completed', 'live'])

export const RaceEventSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  circuit: z.string(),
  location: z.string(),
  country: z.string(),
  countryCode: z.string(),
  date: z.string().min(1),
  endDate: z.string().min(1),
  series: ScheduleSeriesSchema,
  round: z.number().int(),
  status: RaceStatusSchema,
})

export const ScheduleSourceMetaSchema = z.object({
  ok: z.boolean(),
  source: z.string(),
  count: z.number().int().nonnegative(),
  error: z.string().optional(),
  syncedAt: z.number(),
})

export const ScheduleSourcesSchema = z.object({
  f1: ScheduleSourceMetaSchema.optional(),
  f2: ScheduleSourceMetaSchema.optional(),
  f3: ScheduleSourceMetaSchema.optional(),
  fe: ScheduleSourceMetaSchema.optional(),
  indycar: ScheduleSourceMetaSchema.optional(),
  'f1-academy': ScheduleSourceMetaSchema.optional(),
})

export const ScheduleResponseSchema = z.object({
  events: z.array(RaceEventSchema),
  syncedAt: z.number().nullable(),
  sources: ScheduleSourcesSchema,
})

/** Series calendar payload. Extra fields are optional so a cached list of name/detail/href still parses. */
export const PillarCalendarEventSchema = z.object({
  name: z.string().min(1),
  detail: z.string(),
  href: z.string().optional(),
  id: z.string().optional(),
  circuit: z.string().optional(),
  location: z.string().optional(),
  countryCode: z.string().optional(),
  date: z.string().optional(),
  endDate: z.string().optional(),
  round: z.number().int().optional(),
  series: ScheduleSeriesSchema.optional(),
})

export const QuizQuestionSchema = z.object({
  id: z.string().min(1),
  question: z.string(),
  options: z.array(z.string()),
  correctIndex: z.number().int().nonnegative(),
  explanation: z.string(),
})

export const QuizStatusSchema = z.enum(['draft', 'published'])

export const QuizSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  slug: z.string().min(1),
  description: z.string(),
  category: CategorySchema,
  featuredImage: z.string(),
  questions: z.array(QuizQuestionSchema),
  status: QuizStatusSchema,
  createdAt: z.number(),
  updatedAt: z.number(),
})

export const QuizzesResponseSchema = z.object({
  quizzes: z.array(QuizSchema),
})

export const QuizDetailResponseSchema = z.object({
  quiz: QuizSchema,
})

export const PollKindSchema = z.enum(['poll', 'prediction'])

export const PollOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string(),
})

export const PollQuestionSchema = z.object({
  id: z.string().min(1),
  prompt: z.string(),
  options: z.array(PollOptionSchema),
})

export const PollSummarySchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  slug: z.string().min(1),
  description: z.string(),
  category: CategorySchema,
  kind: PollKindSchema,
  featuredImage: z.string(),
  status: QuizStatusSchema,
  closesAt: z.number().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
  questionCount: z.number().int().nonnegative(),
  voterCount: z.number().int().nonnegative(),
  isOpen: z.boolean(),
})

export const PollSchema = PollSummarySchema.extend({
  questions: z.array(PollQuestionSchema),
})

export const PollAnswerSchema = z.object({
  questionId: z.string(),
  optionId: z.string(),
  otherText: z.string(),
})

export const PollWriteInSchema = z.object({
  text: z.string(),
  count: z.number().int().nonnegative(),
  key: z.string().optional(),
  hidden: z.boolean().optional(),
})

export const PollQuestionResultSchema = z.object({
  questionId: z.string(),
  total: z.number().int().nonnegative(),
  options: z.array(
    z.object({
      optionId: z.string(),
      count: z.number().int().nonnegative(),
      percent: z.number(),
    }),
  ),
  other: z.object({
    count: z.number().int().nonnegative(),
    percent: z.number(),
    writeIns: z.array(PollWriteInSchema),
  }),
})

export const PollsResponseSchema = z.object({
  polls: z.array(PollSummarySchema),
})

export const PollDetailResponseSchema = z.object({
  poll: PollSchema,
  myAnswers: z.array(PollAnswerSchema),
  results: z.array(PollQuestionResultSchema),
})

export const PollAdminResultsSchema = z.object({
  questions: z.array(PollQuestionResultSchema),
})

export const PolicySectionSchema = z.object({
  heading: z.string(),
  paragraphs: z.array(z.string()),
  bullets: z.array(z.string()),
  afterBullets: z.array(z.string()).optional(),
})

export const SitePageContentSchema = z.object({
  title: z.string(),
  seoDescription: z.string(),
  lastUpdated: z.string(),
  sections: z.array(PolicySectionSchema),
  content: z.string().optional(),
})

export const JoinPageSettingsSchema = z.object({
  title: z.string(),
  seoDescription: z.string(),
  intro: z.string(),
  benefitsHeading: z.string(),
  benefits: z.array(z.string()),
})

export const FooterValuePropSchema = z.object({
  title: z.string(),
  desc: z.string(),
})

export const FooterSettingsSchema = z.object({
  newsletterLabel: z.string(),
  newsletterHeadline: z.string(),
  newsletterBody: z.string(),
  valueProps: z.array(FooterValuePropSchema),
  legalDisclaimer: z.string(),
})

export const SocialLinksSchema = z.object({
  twitter: z.string(),
  instagram: z.string(),
  linkedin: z.string(),
  tiktok: z.string(),
  discord: z.string(),
  email: z.string(),
})

export const SiteSettingsSchema = z.object({
  ourStory: z.string(),
  ourMission: z.string().default(''),
  socialLinks: SocialLinksSchema,
  siteName: z.string(),
  siteTagline: z.string(),
  brandDescriptor: z.string().default(''),
  contactEmail: z.string(),
  contactIntro: z.string().default(''),
  legalLocation: z.string(),
  privacyPolicy: SitePageContentSchema,
  editorialPolicy: SitePageContentSchema,
  correctionsPolicy: SitePageContentSchema,
  terms: SitePageContentSchema,
  joinPage: JoinPageSettingsSchema,
  footer: FooterSettingsSchema,
})

export const SiteSettingsResponseSchema = z.object({
  settings: SiteSettingsSchema,
})

export const AuthUserSchema = z.object({
  uid: z.string().min(1),
  email: z.string().min(1),
  displayName: z.string(),
  role: UserRoleSchema,
  createdAt: z.number().optional(),
})

export const AuthMeResponseSchema = z.object({
  user: AuthUserSchema.nullable(),
})

export const SectorSweepIssueSchema = z.object({
  id: z.string().min(1),
  subject: z.string(),
  previewText: z.string(),
  sentAt: z.number(),
  url: z.string().min(1),
})

export const SectorSweepIssuesResponseSchema = z.object({
  issues: z.array(SectorSweepIssueSchema),
})

export const AD_PLACEMENTS = ['article-sidebar', 'home', 'in-article'] as const
export const AdPlacementSchema = z.enum(AD_PLACEMENTS)
export const AdSlotModeSchema = z.enum(['custom', 'adsense'])

export const ADSENSE_PUBLISHER_ID_RE = /^ca-pub-\d{10,20}$/
export const ADSENSE_UNIT_ID_RE = /^\d{6,20}$/

export const AdSlotConfigSchema = z.object({
  mode: AdSlotModeSchema,
  adUnitId: z
    .string()
    .trim()
    .refine((v) => v === '' || ADSENSE_UNIT_ID_RE.test(v), {
      message: 'Ad unit ID must be 6–20 digits',
    }),
})

export const AdsConfigSchema = z.object({
  publisherId: z
    .string()
    .trim()
    .refine((v) => v === '' || ADSENSE_PUBLISHER_ID_RE.test(v), {
      message: 'Publisher ID must look like ca-pub-1234567890123456',
    }),
  slots: z.object({
    'article-sidebar': AdSlotConfigSchema,
    home: AdSlotConfigSchema,
    'in-article': AdSlotConfigSchema,
  }),
})

export const AdsConfigResponseSchema = z.object({
  config: AdsConfigSchema,
})

export const ActiveCustomAdSchema = z.object({
  id: z.string().min(1),
  placement: z.string().min(1),
  imageUrl: z.string(),
  targetUrl: z.string(),
  html: z.string(),
})

export const ActiveAdResponseSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('custom'),
    ad: ActiveCustomAdSchema.nullable(),
  }),
  z.object({
    mode: z.literal('adsense'),
    publisherId: z.string().regex(ADSENSE_PUBLISHER_ID_RE),
    adUnitId: z.string().regex(ADSENSE_UNIT_ID_RE),
    ad: z.null(),
  }),
])

export const DEFAULT_ADS_CONFIG: z.infer<typeof AdsConfigSchema> = {
  publisherId: '',
  slots: {
    'article-sidebar': { mode: 'custom', adUnitId: '' },
    home: { mode: 'custom', adUnitId: '' },
    'in-article': { mode: 'custom', adUnitId: '' },
  },
}

export type CategoryContract = z.infer<typeof CategorySchema>
export type ContentTypeContract = z.infer<typeof ContentTypeSchema>
export type ArticleStatusContract = z.infer<typeof ArticleStatusSchema>
export type UserRoleContract = z.infer<typeof UserRoleSchema>
export type ArticleContract = z.infer<typeof ArticleSchema>
export type ArticleCountsContract = z.infer<typeof ArticleCountsSchema>
export type ArticlesListResponse = z.infer<typeof ArticlesListResponseSchema>
export type ArticleDetailResponse = z.infer<typeof ArticleDetailResponseSchema>
export type DriverStandingContract = z.infer<typeof DriverStandingSchema>
export type ConstructorStandingContract = z.infer<typeof ConstructorStandingSchema>
export type StandingsResponse = z.infer<typeof StandingsResponseSchema>
export type RaceEventContract = z.infer<typeof RaceEventSchema>
export type ScheduleSourceMetaContract = z.infer<typeof ScheduleSourceMetaSchema>
export type ScheduleResponse = z.infer<typeof ScheduleResponseSchema>
export type PillarCalendarEventContract = z.infer<typeof PillarCalendarEventSchema>
export type QuizQuestionContract = z.infer<typeof QuizQuestionSchema>
export type QuizContract = z.infer<typeof QuizSchema>
export type QuizzesResponse = z.infer<typeof QuizzesResponseSchema>
export type QuizDetailResponse = z.infer<typeof QuizDetailResponseSchema>
export type PollSummaryContract = z.infer<typeof PollSummarySchema>
export type PollContract = z.infer<typeof PollSchema>
export type PollsResponse = z.infer<typeof PollsResponseSchema>
export type PollDetailResponse = z.infer<typeof PollDetailResponseSchema>
export type PollQuestionResultContract = z.infer<typeof PollQuestionResultSchema>
export type SiteSettingsContract = z.infer<typeof SiteSettingsSchema>
export type SiteSettingsResponse = z.infer<typeof SiteSettingsResponseSchema>
export type AuthUserContract = z.infer<typeof AuthUserSchema>
export type AuthMeResponse = z.infer<typeof AuthMeResponseSchema>
export type AdsConfigContract = z.infer<typeof AdsConfigSchema>
export type AdsConfigResponse = z.infer<typeof AdsConfigResponseSchema>
export type ActiveAdResponseContract = z.infer<typeof ActiveAdResponseSchema>

/**
 * Parse an API payload against a Zod contract schema, surfacing a labeled error message on mismatch.
 */
export function parseContract<S extends z.ZodType>(
  schema: S,
  payload: unknown,
  label = 'API response',
): z.output<S> {
  const result = schema.safeParse(payload)
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ')
    throw new Error(`${label} failed contract validation: ${details}`)
  }
  return result.data
}
