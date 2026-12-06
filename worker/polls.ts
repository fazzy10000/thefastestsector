import { getSessionUser, requireUser } from './auth'
import type { Env } from './env'
import { id, json, parseJson, parseJsonValue } from './http'
import { purgePublicTags } from './publicCache'
import {
  OTHER_OPTION_ID,
  POLL_OTHER_MAX,
  SEEDED_POLL_TIMESTAMP,
  SEEDED_WHEEL_POLL,
  isPollOpen,
  percent,
  publicWriteIns,
  sanitizePoll,
  voteRemovalError,
  writeInKey,
  type PollQuestion,
  type SanitizedPoll,
} from '../src/lib/polls'

const VOTE_REQUESTS_PER_HOUR = 30

let pollTablesReady = false

export async function ensurePollTables(env: Env): Promise<void> {
  if (pollTablesReady) return
  const seed = SEEDED_WHEEL_POLL
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS polls (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'formula-1',
      kind TEXT NOT NULL DEFAULT 'poll',
      featured_image TEXT NOT NULL DEFAULT '',
      questions_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'draft',
      closes_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`),
    env.DB.prepare(
      `CREATE INDEX IF NOT EXISTS idx_polls_status_kind ON polls(status, kind, updated_at DESC)`,
    ),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS poll_votes (
      id TEXT PRIMARY KEY,
      poll_id TEXT NOT NULL,
      question_id TEXT NOT NULL,
      option_id TEXT NOT NULL,
      other_text TEXT NOT NULL DEFAULT '',
      other_key TEXT NOT NULL DEFAULT '',
      voter_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE(poll_id, question_id, voter_id)
    )`),
    env.DB.prepare(
      `CREATE INDEX IF NOT EXISTS idx_poll_votes_poll ON poll_votes(poll_id, question_id, option_id)`,
    ),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS poll_hidden_writeins (
      poll_id TEXT NOT NULL,
      question_id TEXT NOT NULL,
      other_key TEXT NOT NULL,
      PRIMARY KEY (poll_id, question_id, other_key)
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS poll_vote_requests (
      voter_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`),
    env.DB.prepare(
      `CREATE INDEX IF NOT EXISTS idx_poll_vote_requests_voter ON poll_vote_requests(voter_id, created_at)`,
    ),
    env.DB.prepare(
      `INSERT OR IGNORE INTO polls
       (id, title, slug, description, category, kind, featured_image, questions_json, status, closes_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'poll', '', ?, 'published', NULL, ?, ?)`,
    ).bind(
      seed.id,
      seed.title,
      seed.slug,
      seed.description,
      seed.category,
      JSON.stringify(seed.questions),
      SEEDED_POLL_TIMESTAMP,
      SEEDED_POLL_TIMESTAMP,
    ),
  ])
  pollTablesReady = true
}

interface PollRow {
  id: string
  title: string
  slug: string
  description: string
  category: string
  kind: string
  featured_image: string
  questions_json: string
  status: string
  closes_at: number | null
  created_at: number
  updated_at: number
}

interface VoteAnswer {
  questionId: string
  optionId: string
  otherText: string
}

interface QuestionResult {
  questionId: string
  total: number
  options: { optionId: string; count: number; percent: number }[]
  other: {
    count: number
    percent: number
    writeIns: { text: string; count: number; key?: string; hidden?: boolean }[]
  }
}

function readQuestions(raw: string): PollQuestion[] {
  const parsed = parseJsonValue<unknown>(raw, [])
  if (!Array.isArray(parsed)) return []
  const questions: PollQuestion[] = []
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue
    const question = item as PollQuestion
    if (!question.id || !Array.isArray(question.options)) continue
    questions.push({
      id: String(question.id),
      prompt: String(question.prompt || ''),
      options: question.options
        .filter((option) => option && option.id && option.label)
        .map((option) => ({ id: String(option.id), label: String(option.label) })),
    })
  }
  return questions
}

function summaryOf(row: PollRow, voterCount: number, questions: PollQuestion[]) {
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    description: row.description,
    category: row.category,
    kind: row.kind === 'prediction' ? 'prediction' : 'poll',
    featuredImage: row.featured_image || '',
    status: row.status === 'published' ? 'published' : 'draft',
    closesAt: row.closes_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    questionCount: questions.length,
    voterCount,
    isOpen: isPollOpen(row.status, row.closes_at ?? null),
  }
}

async function voterCounts(env: Env, pollIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>()
  if (pollIds.length === 0) return counts
  const placeholders = pollIds.map(() => '?').join(', ')
  const { results } = await env.DB.prepare(
    `SELECT poll_id, COUNT(DISTINCT voter_id) AS voters
     FROM poll_votes WHERE poll_id IN (${placeholders}) GROUP BY poll_id`,
  )
    .bind(...pollIds)
    .all<{ poll_id: string; voters: number }>()
  for (const row of results ?? []) counts.set(row.poll_id, Number(row.voters) || 0)
  return counts
}

async function loadResults(
  env: Env,
  pollId: string,
  questions: PollQuestion[],
  questionIds: string[] | null,
  includeHidden: boolean,
): Promise<QuestionResult[]> {
  const wanted = new Set(questionIds ?? questions.map((question) => question.id))
  const selected = questions.filter((question) => wanted.has(question.id))
  if (selected.length === 0) return []

  const { results: tallies } = await env.DB.prepare(
    `SELECT question_id, option_id, COUNT(*) AS count
     FROM poll_votes WHERE poll_id = ? GROUP BY question_id, option_id`,
  )
    .bind(pollId)
    .all<{ question_id: string; option_id: string; count: number }>()

  const { results: writeInRows } = await env.DB.prepare(
    `SELECT question_id, other_key, MIN(other_text) AS other_text, COUNT(*) AS count
     FROM poll_votes
     WHERE poll_id = ? AND option_id = ? AND other_key != ''
     GROUP BY question_id, other_key`,
  )
    .bind(pollId, OTHER_OPTION_ID)
    .all<{ question_id: string; other_key: string; other_text: string; count: number }>()

  const { results: hiddenRows } = await env.DB.prepare(
    `SELECT question_id, other_key FROM poll_hidden_writeins WHERE poll_id = ?`,
  )
    .bind(pollId)
    .all<{ question_id: string; other_key: string }>()

  const hidden = new Set((hiddenRows ?? []).map((row) => `${row.question_id}\0${row.other_key}`))
  const tallyByQuestion = new Map<string, Map<string, number>>()
  for (const row of tallies ?? []) {
    const bucket = tallyByQuestion.get(row.question_id) ?? new Map<string, number>()
    bucket.set(row.option_id, Number(row.count) || 0)
    tallyByQuestion.set(row.question_id, bucket)
  }

  return selected.map((question) => {
    const bucket = tallyByQuestion.get(question.id) ?? new Map<string, number>()
    const total = [...bucket.values()].reduce((sum, count) => sum + count, 0)
    const otherCount = bucket.get(OTHER_OPTION_ID) ?? 0
    const grouped = (writeInRows ?? [])
      .filter((row) => row.question_id === question.id)
      .map((row) => ({
        otherKey: row.other_key,
        otherText: row.other_text,
        count: Number(row.count) || 0,
        hidden: hidden.has(`${question.id}\0${row.other_key}`),
      }))
    const writeIns = includeHidden
      ? grouped
          .filter((row) => row.otherKey)
          .sort((a, b) => b.count - a.count || a.otherText.localeCompare(b.otherText))
          .map((row) => ({
            text: row.otherText,
            count: row.count,
            key: row.otherKey,
            hidden: row.hidden,
          }))
      : publicWriteIns(grouped).map((row) => ({ text: row.text, count: row.count }))
    return {
      questionId: question.id,
      total,
      options: question.options.map((option) => {
        const count = bucket.get(option.id) ?? 0
        return { optionId: option.id, count, percent: percent(count, total) }
      }),
      other: {
        count: otherCount,
        percent: percent(otherCount, total),
        writeIns,
      },
    }
  })
}

async function myAnswers(env: Env, pollId: string, voterId: string): Promise<VoteAnswer[]> {
  if (!voterId) return []
  const { results } = await env.DB.prepare(
    `SELECT question_id, option_id, other_text FROM poll_votes WHERE poll_id = ? AND voter_id = ?`,
  )
    .bind(pollId, voterId)
    .all<{ question_id: string; option_id: string; other_text: string }>()
  return (results ?? []).map((row) => ({
    questionId: row.question_id,
    optionId: row.option_id,
    otherText: row.other_text || '',
  }))
}

function detailPayload(
  row: PollRow,
  questions: PollQuestion[],
  voterCount: number,
  answers: VoteAnswer[],
  results: QuestionResult[],
) {
  return {
    poll: { ...summaryOf(row, voterCount, questions), questions },
    myAnswers: answers,
    results,
  }
}

async function slugTaken(env: Env, slug: string, exceptId = ''): Promise<boolean> {
  const row = await env.DB.prepare(`SELECT id FROM polls WHERE slug = ? AND id != ?`)
    .bind(slug, exceptId)
    .first<{ id: string }>()
  return Boolean(row)
}

function uniqueOrThrow(err: unknown): Response | null {
  const message = err instanceof Error ? err.message : String(err)
  if (/unique/i.test(message)) return json({ error: 'Slug is already in use' }, { status: 409 })
  return null
}

export async function handlePollApi(request: Request, env: Env, url: URL): Promise<Response | null> {
  const path = url.pathname
  if (!path.startsWith('/api/polls')) return null
  const method = request.method
  await ensurePollTables(env)

  if (path === '/api/polls' && method === 'GET') {
    const staff = await getSessionUser(request, env)
    const kindParam = url.searchParams.get('kind')
    const statusParam = url.searchParams.get('status')
    const clauses: string[] = []
    const binds: unknown[] = []
    if (!staff) {
      clauses.push(`status = 'published'`)
    } else if (statusParam === 'draft' || statusParam === 'published') {
      clauses.push('status = ?')
      binds.push(statusParam)
    }
    if (kindParam === 'poll' || kindParam === 'prediction') {
      clauses.push('kind = ?')
      binds.push(kindParam)
    }
    const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : ''
    const { results } = await env.DB.prepare(`SELECT * FROM polls${where} ORDER BY updated_at DESC`)
      .bind(...binds)
      .all<PollRow>()
    const rows = results ?? []
    const counts = await voterCounts(env, rows.map((row) => row.id))
    const polls = rows.map((row) => {
      const questions = readQuestions(row.questions_json)
      return summaryOf(row, counts.get(row.id) ?? 0, questions)
    })
    if (!staff) {
      polls.sort((a, b) => {
        if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1
        return b.updatedAt - a.updatedAt
      })
    }
    return json({ polls })
  }

  if (path === '/api/polls' && method === 'POST') {
    const auth = await requireUser(request, env, 'manage_quizzes')
    if ('error' in auth) return auth.error
    const body = await parseJson<unknown>(request)
    const sanitized = sanitizePoll(body)
    if (!sanitized.ok) return json({ error: sanitized.error }, { status: 400 })
    if (await slugTaken(env, sanitized.poll.slug)) {
      return json({ error: 'Slug is already in use' }, { status: 409 })
    }
    const pollId = id()
    const now = Date.now()
    try {
      await insertPoll(env, pollId, sanitized.poll, now)
    } catch (err) {
      const conflict = uniqueOrThrow(err)
      if (conflict) return conflict
      throw err
    }
    await purgePublicTags(env, ['sitemap'])
    return json({ id: pollId })
  }

  const bySlug = path.match(/^\/api\/polls\/by-slug\/([^/]+)$/)
  if (bySlug && method === 'GET') {
    const slug = decodeURIComponent(bySlug[1])
    const staff = await getSessionUser(request, env)
    const row = await env.DB.prepare('SELECT * FROM polls WHERE slug = ?').bind(slug).first<PollRow>()
    if (!row || (!staff && row.status !== 'published')) return json({ error: 'Not found' }, { status: 404 })
    return json(await buildDetail(env, row, (url.searchParams.get('visitorId') || '').slice(0, 64)))
  }

  const voteMatch = path.match(/^\/api\/polls\/([^/]+)\/vote$/)
  if (voteMatch && method === 'POST') {
    return castVote(request, env, voteMatch[1])
  }

  const resultsMatch = path.match(/^\/api\/polls\/([^/]+)\/results$/)
  if (resultsMatch && method === 'GET') {
    const auth = await requireUser(request, env, 'manage_quizzes')
    if ('error' in auth) return auth.error
    const row = await env.DB.prepare('SELECT * FROM polls WHERE id = ?').bind(resultsMatch[1]).first<PollRow>()
    if (!row) return json({ error: 'Not found' }, { status: 404 })
    const questions = readQuestions(row.questions_json)
    const questionsOut = await loadResults(env, row.id, questions, null, true)
    return json({ questions: questionsOut })
  }

  const writeInMatch = path.match(/^\/api\/polls\/([^/]+)\/writeins$/)
  if (writeInMatch && method === 'PUT') {
    const auth = await requireUser(request, env, 'manage_quizzes')
    if ('error' in auth) return auth.error
    const pollId = writeInMatch[1]
    const row = await env.DB.prepare('SELECT id, questions_json FROM polls WHERE id = ?')
      .bind(pollId)
      .first<{ id: string; questions_json: string }>()
    if (!row) return json({ error: 'Not found' }, { status: 404 })
    const body = await parseJson<{ questionId?: string; otherKey?: string; hidden?: boolean }>(request)
    const questionId = String(body?.questionId || '').slice(0, 40)
    const otherKey = writeInKey(String(body?.otherKey || ''))
    const questions = readQuestions(row.questions_json)
    if (!questions.some((question) => question.id === questionId) || !otherKey) {
      return json({ error: 'Question and write-in are required' }, { status: 400 })
    }
    if (body?.hidden) {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO poll_hidden_writeins (poll_id, question_id, other_key) VALUES (?, ?, ?)`,
      )
        .bind(pollId, questionId, otherKey)
        .run()
    } else {
      await env.DB.prepare(
        `DELETE FROM poll_hidden_writeins WHERE poll_id = ? AND question_id = ? AND other_key = ?`,
      )
        .bind(pollId, questionId, otherKey)
        .run()
    }
    return json({ ok: true })
  }

  const one = path.match(/^\/api\/polls\/([^/]+)$/)
  if (one) {
    const pollId = one[1]
    if (method === 'GET') {
      const staff = await getSessionUser(request, env)
      const row = await env.DB.prepare('SELECT * FROM polls WHERE id = ?').bind(pollId).first<PollRow>()
      if (!row || (!staff && row.status !== 'published')) return json({ error: 'Not found' }, { status: 404 })
      return json(await buildDetail(env, row, (url.searchParams.get('visitorId') || '').slice(0, 64)))
    }
    if (method === 'PATCH') return updatePoll(request, env, pollId)
    if (method === 'DELETE') return deletePoll(request, env, pollId)
  }

  return json({ error: 'Not found' }, { status: 404 })
}

async function insertPoll(env: Env, pollId: string, poll: SanitizedPoll, now: number) {
  await env.DB.prepare(
    `INSERT INTO polls
     (id, title, slug, description, category, kind, featured_image, questions_json, status, closes_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      pollId,
      poll.title,
      poll.slug,
      poll.description,
      poll.category,
      poll.kind,
      poll.featuredImage,
      JSON.stringify(poll.questions),
      poll.status,
      poll.closesAt,
      now,
      now,
    )
    .run()
}

async function buildDetail(env: Env, row: PollRow, visitorId: string) {
  const questions = readQuestions(row.questions_json)
  const counts = await voterCounts(env, [row.id])
  const answers = await myAnswers(env, row.id, visitorId)
  const open = isPollOpen(row.status, row.closes_at ?? null)
  const revealed = open ? answers.map((answer) => answer.questionId) : null
  const results = await loadResults(env, row.id, questions, revealed, false)
  return detailPayload(row, questions, counts.get(row.id) ?? 0, answers, results)
}

async function castVote(request: Request, env: Env, pollId: string): Promise<Response> {
  const body = await parseJson<{
    visitorId?: string
    answers?: { questionId?: string; optionId?: string; otherText?: string }[]
  }>(request)
  const voterId = String(body?.visitorId || '').trim().slice(0, 64)
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(voterId)) {
    return json({ error: 'A browser id is required' }, { status: 400 })
  }

  const hourAgo = Date.now() - 3_600_000
  const recent = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM poll_vote_requests WHERE voter_id = ? AND created_at >= ?`,
  )
    .bind(voterId, hourAgo)
    .first<{ count: number }>()
  if ((recent?.count || 0) >= VOTE_REQUESTS_PER_HOUR) {
    return json({ error: 'Too many votes. Please try again later.' }, { status: 429 })
  }
  await env.DB.prepare(`INSERT INTO poll_vote_requests (voter_id, created_at) VALUES (?, ?)`)
    .bind(voterId, Date.now())
    .run()

  const row = await env.DB.prepare('SELECT * FROM polls WHERE id = ?').bind(pollId).first<PollRow>()
  if (!row || row.status !== 'published') return json({ error: 'Not found' }, { status: 404 })
  if (!isPollOpen(row.status, row.closes_at ?? null)) {
    return json({ error: 'Voting is closed' }, { status: 409 })
  }

  const questions = readQuestions(row.questions_json)
  const byId = new Map(questions.map((question) => [question.id, question]))
  const incoming = Array.isArray(body?.answers) ? body.answers : []
  if (incoming.length < 1 || incoming.length > 10) {
    return json({ error: 'Submit at least one answer' }, { status: 400 })
  }
  const prepared: { questionId: string; optionId: string; otherText: string; otherKey: string }[] = []
  const seen = new Set<string>()
  for (const answer of incoming) {
    const questionId = String(answer?.questionId || '')
    const optionId = String(answer?.optionId || '')
    const question = byId.get(questionId)
    if (!question) return json({ error: 'That question is not on this poll' }, { status: 400 })
    if (seen.has(questionId)) return json({ error: 'Answer each question once' }, { status: 400 })
    seen.add(questionId)
    if (optionId === OTHER_OPTION_ID) {
      const otherText = String(answer?.otherText || '').trim().slice(0, POLL_OTHER_MAX)
      if (!otherText) return json({ error: 'Write an answer for Other' }, { status: 400 })
      if (String(answer?.otherText || '').trim().length > POLL_OTHER_MAX) {
        return json({ error: 'Other answers can be up to 80 characters' }, { status: 400 })
      }
      prepared.push({ questionId, optionId, otherText, otherKey: writeInKey(otherText) })
    } else if (question.options.some((option) => option.id === optionId)) {
      prepared.push({ questionId, optionId, otherText: '', otherKey: '' })
    } else {
      return json({ error: 'That option is not on this question' }, { status: 400 })
    }
  }

  const now = Date.now()
  await env.DB.batch(
    prepared.map((answer) =>
      env.DB.prepare(
        `INSERT OR IGNORE INTO poll_votes
         (id, poll_id, question_id, option_id, other_text, other_key, voter_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        id(),
        pollId,
        answer.questionId,
        answer.optionId,
        answer.otherText,
        answer.otherKey,
        voterId,
        now,
      ),
    ),
  )

  const answers = await myAnswers(env, pollId, voterId)
  const results = await loadResults(
    env,
    pollId,
    questions,
    answers.map((answer) => answer.questionId),
    false,
  )
  const counts = await voterCounts(env, [pollId])
  return json({
    poll: { ...summaryOf(row, counts.get(pollId) ?? 0, questions), questions },
    myAnswers: answers,
    results,
  })
}

async function updatePoll(request: Request, env: Env, pollId: string): Promise<Response> {
  const auth = await requireUser(request, env, 'manage_quizzes')
  if ('error' in auth) return auth.error
  const existing = await env.DB.prepare('SELECT * FROM polls WHERE id = ?').bind(pollId).first<PollRow>()
  if (!existing) return json({ error: 'Not found' }, { status: 404 })
  const body = await parseJson<Record<string, unknown>>(request)
  const currentQuestions = readQuestions(existing.questions_json)
  const merged = {
    title: body?.title !== undefined ? body.title : existing.title,
    slug: body?.slug !== undefined ? body.slug : existing.slug,
    description: body?.description !== undefined ? body.description : existing.description,
    category: body?.category !== undefined ? body.category : existing.category,
    kind: body?.kind !== undefined ? body.kind : existing.kind,
    featuredImage: body?.featuredImage !== undefined ? body.featuredImage : existing.featured_image,
    questions: body?.questions !== undefined ? body.questions : currentQuestions,
    status: body?.status !== undefined ? body.status : existing.status,
    closesAt: body?.closesAt !== undefined ? body.closesAt : existing.closes_at,
  }
  const sanitized = sanitizePoll(merged)
  if (!sanitized.ok) return json({ error: sanitized.error }, { status: 400 })
  if (await slugTaken(env, sanitized.poll.slug, pollId)) {
    return json({ error: 'Slug is already in use' }, { status: 409 })
  }
  if (body?.questions !== undefined) {
    const { results } = await env.DB.prepare(
      `SELECT DISTINCT question_id, option_id FROM poll_votes WHERE poll_id = ?`,
    )
      .bind(pollId)
      .all<{ question_id: string; option_id: string }>()
    const blocked = voteRemovalError(
      sanitized.poll.questions,
      (results ?? []).map((row) => ({ questionId: row.question_id, optionId: row.option_id })),
    )
    if (blocked) return json({ error: blocked }, { status: 400 })
  }
  try {
    await env.DB.prepare(
      `UPDATE polls SET title=?, slug=?, description=?, category=?, kind=?, featured_image=?,
       questions_json=?, status=?, closes_at=?, updated_at=? WHERE id=?`,
    )
      .bind(
        sanitized.poll.title,
        sanitized.poll.slug,
        sanitized.poll.description,
        sanitized.poll.category,
        sanitized.poll.kind,
        sanitized.poll.featuredImage,
        JSON.stringify(sanitized.poll.questions),
        sanitized.poll.status,
        sanitized.poll.closesAt,
        Date.now(),
        pollId,
      )
      .run()
  } catch (err) {
    const conflict = uniqueOrThrow(err)
    if (conflict) return conflict
    throw err
  }
  await purgePublicTags(env, ['sitemap'])
  return json({ ok: true })
}

async function deletePoll(request: Request, env: Env, pollId: string): Promise<Response> {
  const auth = await requireUser(request, env, 'manage_quizzes')
  if ('error' in auth) return auth.error
  await env.DB.batch([
    env.DB.prepare('DELETE FROM poll_votes WHERE poll_id = ?').bind(pollId),
    env.DB.prepare('DELETE FROM poll_hidden_writeins WHERE poll_id = ?').bind(pollId),
    env.DB.prepare('DELETE FROM polls WHERE id = ?').bind(pollId),
  ])
  await purgePublicTags(env, ['sitemap'])
  return json({ ok: true })
}
