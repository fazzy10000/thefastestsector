import type { Category } from './types'

export const OTHER_OPTION_ID = '__other__'
export const POLL_OTHER_MAX = 80
export const SEEDED_POLL_TIMESTAMP = 1704067200000

export const CATEGORIES = [
  'formula-1',
  'feeder-series',
  'formula-e',
  'indycar',
  'exclusive',
  'f1-academy',
  'other',
] as const satisfies readonly Category[]

export type PollKind = 'poll' | 'prediction'
export type PollStatus = 'draft' | 'published'

export interface PollOption {
  id: string
  label: string
}

export interface PollQuestion {
  id: string
  prompt: string
  options: PollOption[]
}

/** The original on-device fan poll, published so the polls page is not empty. */
export const SEEDED_WHEEL_POLL = {
  id: 'seed-wheel-to-wheel',
  title: 'Which series delivers the best wheel-to-wheel racing right now?',
  slug: 'best-wheel-to-wheel',
  description: 'Cast your vote and see what other fans think.',
  category: 'other' as const,
  kind: 'poll' as const,
  questions: [
    {
      id: 'series',
      prompt: 'Which series delivers the best wheel-to-wheel racing right now?',
      options: [
        { id: 'f1', label: 'Formula 1' },
        { id: 'indycar', label: 'IndyCar' },
        { id: 'fe', label: 'Formula E' },
        { id: 'feeder', label: 'Feeder Series (F2/F3)' },
      ],
    },
  ],
}

const ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export interface SanitizedPoll {
  title: string
  slug: string
  description: string
  category: Category
  kind: PollKind
  featuredImage: string
  questions: PollQuestion[]
  status: PollStatus
  closesAt: number | null
}

export function writeInKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, POLL_OTHER_MAX)
}

export function isPollOpen(status: string, closesAt: number | null, now = Date.now()): boolean {
  if (status !== 'published') return false
  if (closesAt == null) return true
  return closesAt > now
}

export function percent(count: number, total: number): number {
  if (total <= 0) return 0
  return Math.round((count / total) * 100)
}

export function pollPublicPath(kind: PollKind, slug: string): string {
  const section = kind === 'prediction' ? 'predictions' : 'polls'
  return `/interactive/${section}/${slug}`
}

export interface WriteInGroup {
  otherKey: string
  otherText: string
  count: number
  hidden?: boolean
}

/** Write-ins shown on the public page: at least two fans, not hidden, five most common. */
export function publicWriteIns(rows: WriteInGroup[], limit = 5): { text: string; count: number }[] {
  return rows
    .filter((row) => !row.hidden && row.count >= 2 && row.otherKey && row.otherText)
    .sort((a, b) => b.count - a.count || a.otherText.localeCompare(b.otherText))
    .slice(0, limit)
    .map((row) => ({ text: row.otherText, count: row.count }))
}

export function voteRemovalError(
  next: { id: string; options: { id: string }[] }[],
  votes: { questionId: string; optionId: string }[],
): string | null {
  const nextQuestions = new Map(next.map((question) => [question.id, new Set(question.options.map((option) => option.id))]))
  for (const vote of votes) {
    const options = nextQuestions.get(vote.questionId)
    if (!options) return 'A question that already has votes cannot be removed'
    if (vote.optionId !== OTHER_OPTION_ID && !options.has(vote.optionId)) {
      return 'An option that already has votes cannot be removed'
    }
  }
  return null
}

function clip(value: unknown, max: number): string {
  return String(value ?? '').trim().slice(0, max)
}

export function sanitizePoll(input: unknown): { ok: true; poll: SanitizedPoll } | { ok: false; error: string } {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Poll details are required' }
  const raw = input as Record<string, unknown>

  const title = clip(raw.title, 120)
  if (!title) return { ok: false, error: 'Title is required' }

  const slug = clip(raw.slug, 80).toLowerCase()
  if (!slug || !SLUG_RE.test(slug)) {
    return { ok: false, error: 'Slug can use lowercase letters, numbers, and hyphens' }
  }

  const description = clip(raw.description, 400)
  const category = String(raw.category || 'formula-1')
  if (!CATEGORIES.includes(category as Category)) return { ok: false, error: 'Choose a series' }
  const kind = raw.kind === 'prediction' ? 'prediction' : raw.kind === 'poll' ? 'poll' : ''
  if (!kind) return { ok: false, error: 'Choose a poll or a prediction' }
  const status = raw.status === 'published' ? 'published' : raw.status === 'draft' ? 'draft' : ''
  if (!status) return { ok: false, error: 'Status must be draft or published' }

  let closesAt: number | null = null
  if (raw.closesAt != null && raw.closesAt !== '') {
    const ms = Number(raw.closesAt)
    if (!Number.isFinite(ms) || ms <= 0) return { ok: false, error: 'Close time is not a valid date' }
    closesAt = Math.trunc(ms)
  }

  const featuredImage = clip(raw.featuredImage, 500)
  if (!Array.isArray(raw.questions) || raw.questions.length < 1 || raw.questions.length > 10) {
    return { ok: false, error: 'Add between 1 and 10 questions' }
  }

  const questions: PollQuestion[] = []
  const questionIds = new Set<string>()
  for (const item of raw.questions) {
    if (!item || typeof item !== 'object') return { ok: false, error: 'Each question needs a prompt and options' }
    const question = item as Record<string, unknown>
    const id = clip(question.id, 40)
    const prompt = clip(question.prompt, 200)
    if (!ID_RE.test(id) || id === OTHER_OPTION_ID) return { ok: false, error: 'Each question needs a stable id' }
    if (questionIds.has(id)) return { ok: false, error: 'Question ids must be unique' }
    questionIds.add(id)
    if (!prompt) return { ok: false, error: 'Each question needs a prompt' }
    if (!Array.isArray(question.options) || question.options.length < 2 || question.options.length > 6) {
      return { ok: false, error: 'Each question needs 2 to 6 options' }
    }
    const options: PollOption[] = []
    const optionIds = new Set<string>()
    for (const optionRaw of question.options) {
      if (!optionRaw || typeof optionRaw !== 'object') return { ok: false, error: 'Each option needs a label' }
      const option = optionRaw as Record<string, unknown>
      const optionId = clip(option.id, 40)
      const label = clip(option.label, 80)
      if (!ID_RE.test(optionId) || optionId === OTHER_OPTION_ID) {
        return { ok: false, error: 'Each option needs a stable id' }
      }
      if (optionIds.has(optionId)) return { ok: false, error: 'Option ids must be unique within a question' }
      optionIds.add(optionId)
      if (!label) return { ok: false, error: 'Each option needs a label' }
      options.push({ id: optionId, label })
    }
    questions.push({ id, prompt, options })
  }

  return {
    ok: true,
    poll: {
      title,
      slug,
      description,
      category: category as Category,
      kind,
      featuredImage,
      questions,
      status,
      closesAt,
    },
  }
}
