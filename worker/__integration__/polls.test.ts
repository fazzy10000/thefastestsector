import { SELF, env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import {
  PollDetailResponseSchema,
  PollsResponseSchema,
  parseContract,
} from '../../src/lib/contracts'
import { SEEDED_WHEEL_POLL } from '../../src/lib/polls'
import { extractSessionCookie, seedAdminUser } from './setup'

async function adminCookie(): Promise<string> {
  const admin = await seedAdminUser()
  const login = await SELF.fetch('https://thefastestsector.com/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: admin.email, password: admin.password }),
  })
  return extractSessionCookie(login.headers.get('Set-Cookie'))
}

function samplePoll(slug: string, extra: Record<string, unknown> = {}) {
  return {
    title: 'Race week poll',
    slug,
    description: 'A question for this weekend',
    category: 'formula-1',
    kind: 'poll',
    status: 'published',
    closesAt: null,
    questions: [
      {
        id: 'q1',
        prompt: 'Who takes pole?',
        options: [
          { id: 'verstappen', label: 'Max Verstappen' },
          { id: 'norris', label: 'Lando Norris' },
        ],
      },
    ],
    ...extra,
  }
}

async function createPoll(cookie: string, body: Record<string, unknown>): Promise<string> {
  const res = await SELF.fetch('https://thefastestsector.com/api/polls', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify(body),
  })
  expect(res.status).toBe(200)
  const data = (await res.json()) as { id: string }
  return data.id
}

describe('Worker + D1 integration: fan polls and predictions', () => {
  it('lists the seeded poll for the public and hides drafts', async () => {
    const cookie = await adminCookie()
    const draftSlug = `draft-${crypto.randomUUID().slice(0, 8)}`
    await createPoll(cookie, samplePoll(draftSlug, { status: 'draft', title: 'Secret draft' }))

    const publicRes = await SELF.fetch('https://thefastestsector.com/api/polls?kind=poll')
    expect(publicRes.status).toBe(200)
    const publicList = parseContract(PollsResponseSchema, await publicRes.json(), 'GET /api/polls')
    expect(publicList.polls.some((poll) => poll.slug === SEEDED_WHEEL_POLL.slug && poll.isOpen)).toBe(true)
    expect(publicList.polls.some((poll) => poll.slug === draftSlug)).toBe(false)

    const predictions = await SELF.fetch('https://thefastestsector.com/api/polls?kind=prediction')
    const predictionList = parseContract(PollsResponseSchema, await predictions.json(), 'GET predictions')
    expect(predictionList.polls.every((poll) => poll.kind === 'prediction')).toBe(true)

    const staffRes = await SELF.fetch('https://thefastestsector.com/api/polls?status=draft', {
      headers: { Cookie: cookie },
    })
    const staffList = parseContract(PollsResponseSchema, await staffRes.json(), 'GET drafts')
    expect(staffList.polls.some((poll) => poll.slug === draftSlug)).toBe(true)
  })

  it('counts one vote per browser, groups Other write-ins, and lets editors hide them', async () => {
    const cookie = await adminCookie()
    const slug = `other-${crypto.randomUUID().slice(0, 8)}`
    const id = await createPoll(cookie, samplePoll(slug))

    const vote = (visitorId: string, optionId: string, otherText?: string) =>
      SELF.fetch(`https://thefastestsector.com/api/polls/${id}/vote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitorId,
          answers: [{ questionId: 'q1', optionId, otherText }],
        }),
      })

    const first = await vote('visitor-one-1', '__other__', 'Max Verstappen')
    expect(first.status).toBe(200)
    const firstBody = parseContract(PollDetailResponseSchema, await first.json(), 'vote')
    expect(firstBody.myAnswers).toEqual([
      { questionId: 'q1', optionId: '__other__', otherText: 'Max Verstappen' },
    ])
    expect(firstBody.results[0]?.other.writeIns).toEqual([])

    const changed = await vote('visitor-one-1', 'norris')
    expect(changed.status).toBe(200)
    const changedBody = parseContract(PollDetailResponseSchema, await changed.json(), 'second vote')
    expect(changedBody.myAnswers[0]?.optionId).toBe('__other__')

    expect((await vote('visitor-two-2', '__other__', 'max   verstappen')).status).toBe(200)
    expect((await vote('visitor-three', '__other__', 'Hamilton')).status).toBe(200)

    const detail = await SELF.fetch(
      `https://thefastestsector.com/api/polls/by-slug/${slug}?visitorId=visitor-one-1`,
    )
    const detailBody = parseContract(PollDetailResponseSchema, await detail.json(), 'detail')
    expect(detailBody.results[0]?.other.count).toBe(3)
    expect(detailBody.results[0]?.other.writeIns).toEqual([{ text: 'Max Verstappen', count: 2 }])

    const hide = await SELF.fetch(`https://thefastestsector.com/api/polls/${id}/writeins`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ questionId: 'q1', otherKey: 'max verstappen', hidden: true }),
    })
    expect(hide.status).toBe(200)

    const afterHide = await SELF.fetch(`https://thefastestsector.com/api/polls/by-slug/${slug}?visitorId=visitor-one-1`)
    const hiddenBody = parseContract(PollDetailResponseSchema, await afterHide.json(), 'hidden')
    expect(hiddenBody.results[0]?.other.writeIns).toEqual([])

    const admin = await SELF.fetch(`https://thefastestsector.com/api/polls/${id}/results`, {
      headers: { Cookie: cookie },
    })
    expect(admin.status).toBe(200)
    const adminBody = (await admin.json()) as {
      questions: { other: { writeIns: { text: string; count: number; hidden?: boolean }[] } }[]
    }
    expect(adminBody.questions[0]?.other.writeIns.map((row) => row.text).sort()).toEqual([
      'Hamilton',
      'Max Verstappen',
    ])
    expect(adminBody.questions[0]?.other.writeIns.find((row) => row.text === 'Max Verstappen')?.hidden).toBe(true)
  })

  it('rejects bad votes, closed polls, duplicate slugs, and option removal after a vote', async () => {
    const cookie = await adminCookie()
    const slug = `rules-${crypto.randomUUID().slice(0, 8)}`
    const id = await createPoll(cookie, samplePoll(slug))

    const missing = await SELF.fetch(`https://thefastestsector.com/api/polls/${id}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorId: 'visitor-rules', answers: [{ questionId: 'q1', optionId: 'nope' }] }),
    })
    expect(missing.status).toBe(400)

    const emptyOther = await SELF.fetch(`https://thefastestsector.com/api/polls/${id}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorId: 'visitor-rules',
        answers: [{ questionId: 'q1', optionId: '__other__', otherText: '   ' }],
      }),
    })
    expect(emptyOther.status).toBe(400)

    const voted = await SELF.fetch(`https://thefastestsector.com/api/polls/${id}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorId: 'visitor-rules',
        answers: [{ questionId: 'q1', optionId: 'verstappen' }],
      }),
    })
    expect(voted.status).toBe(200)

    const stripped = await SELF.fetch(`https://thefastestsector.com/api/polls/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        questions: [
          {
            id: 'q1',
            prompt: 'Who takes pole?',
            options: [
              { id: 'norris', label: 'Lando Norris' },
              { id: 'leclerc', label: 'Charles Leclerc' },
            ],
          },
        ],
      }),
    })
    expect(stripped.status).toBe(400)

    const renamed = await SELF.fetch(`https://thefastestsector.com/api/polls/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        questions: [
          {
            id: 'q1',
            prompt: 'Who takes pole position?',
            options: [
              { id: 'verstappen', label: 'Verstappen' },
              { id: 'norris', label: 'Norris' },
            ],
          },
        ],
      }),
    })
    expect(renamed.status).toBe(200)

    const duplicate = await SELF.fetch('https://thefastestsector.com/api/polls', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(samplePoll(slug)),
    })
    expect(duplicate.status).toBe(409)

    const unauth = await SELF.fetch('https://thefastestsector.com/api/polls', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(samplePoll(`open-${crypto.randomUUID().slice(0, 8)}`)),
    })
    expect(unauth.status).toBe(401)

    const closedSlug = `closed-${crypto.randomUUID().slice(0, 8)}`
    const closedId = await createPoll(cookie, samplePoll(closedSlug, { closesAt: Date.now() - 60_000 }))
    const closedVote = await SELF.fetch(`https://thefastestsector.com/api/polls/${closedId}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorId: 'visitor-closed',
        answers: [{ questionId: 'q1', optionId: 'norris' }],
      }),
    })
    expect(closedVote.status).toBe(409)
    const closedGet = await SELF.fetch(`https://thefastestsector.com/api/polls/by-slug/${closedSlug}`)
    const closedBody = parseContract(PollDetailResponseSchema, await closedGet.json(), 'closed')
    expect(closedBody.poll.isOpen).toBe(false)
    expect(closedBody.results[0]?.total).toBe(0)

    const draft = await createPoll(cookie, samplePoll(`hidden-${crypto.randomUUID().slice(0, 8)}`, { status: 'draft' }))
    const publicDraft = await SELF.fetch(`https://thefastestsector.com/api/polls/${draft}`)
    expect(publicDraft.status).toBe(404)
    const staffDraft = await SELF.fetch(`https://thefastestsector.com/api/polls/${draft}`, { headers: { Cookie: cookie } })
    expect(staffDraft.status).toBe(200)

    const deleted = await SELF.fetch(`https://thefastestsector.com/api/polls/${id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    })
    expect(deleted.status).toBe(200)
    const gone = await SELF.fetch(`https://thefastestsector.com/api/polls/${id}`)
    expect(gone.status).toBe(404)
    const remaining = await env.DB.prepare('SELECT COUNT(*) AS count FROM poll_votes WHERE poll_id = ?')
      .bind(id)
      .first<{ count: number }>()
    expect(remaining?.count).toBe(0)
  })

  it('rate limits vote requests from one browser', async () => {
    const cookie = await adminCookie()
    const id = await createPoll(cookie, samplePoll(`rate-${crypto.randomUUID().slice(0, 8)}`))
    const visitorId = 'rate-limit-browser'
    for (let n = 0; n < 30; n += 1) {
      const res = await SELF.fetch(`https://thefastestsector.com/api/polls/${id}/vote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitorId,
          answers: [{ questionId: 'q1', optionId: 'norris' }],
        }),
      })
      expect(res.status).toBe(200)
    }
    const blocked = await SELF.fetch(`https://thefastestsector.com/api/polls/${id}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorId,
        answers: [{ questionId: 'q1', optionId: 'norris' }],
      }),
    })
    expect(blocked.status).toBe(429)
  }, 30_000)
})
