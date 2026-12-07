import { SELF, env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { QuizDetailResponseSchema, parseContract } from '../../src/lib/contracts'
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

const mixedQuestions = [
  {
    id: 'mc',
    question: 'Pick one',
    options: ['A', 'B', 'C', 'D'],
    correctIndex: 0,
    explanation: 'A',
  },
  {
    id: 'tf',
    question: 'True or false?',
    options: ['True', 'False'],
    correctIndex: 1,
    explanation: 'False',
  },
]

describe('Worker + D1 integration: quiz questions', () => {
  it('saves a mix of multiple choice and true or false, and rejects a bad question', async () => {
    const cookie = await adminCookie()
    const created = await SELF.fetch('https://thefastestsector.com/api/quizzes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        title: 'Mixed',
        slug: 'mixed-quiz',
        description: 'Both',
        category: 'formula-1',
        questions: mixedQuestions,
        status: 'draft',
      }),
    })
    expect(created.status).toBe(200)
    const { id } = (await created.json()) as { id: string }

    const detail = await SELF.fetch('https://thefastestsector.com/api/quizzes/by-slug/mixed-quiz', {
      headers: { Cookie: cookie },
    })
    expect(detail.status).toBe(200)
    const payload = parseContract(QuizDetailResponseSchema, await detail.json(), 'GET quiz by slug')
    expect(payload.quiz.questions[1]).toMatchObject({ options: ['True', 'False'], correctIndex: 1 })

    const bad = await SELF.fetch('https://thefastestsector.com/api/quizzes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        title: 'Bad',
        slug: 'bad-quiz',
        questions: [{ options: ['Only one'], correctIndex: 0 }],
        status: 'draft',
      }),
    })
    expect(bad.status).toBe(400)

    const blank = await SELF.fetch('https://thefastestsector.com/api/quizzes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        title: 'Blank',
        slug: 'blank-quiz',
        questions: [{ options: ['True', ' '], correctIndex: 0 }],
        status: 'draft',
      }),
    })
    expect(blank.status).toBe(400)

    const outOfRange = await SELF.fetch('https://thefastestsector.com/api/quizzes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        title: 'Range',
        slug: 'range-quiz',
        questions: [{ options: ['True', 'False'], correctIndex: 4 }],
        status: 'draft',
      }),
    })
    expect(outOfRange.status).toBe(400)

    const brokenPatch = await SELF.fetch(`https://thefastestsector.com/api/quizzes/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ questions: [{ options: ['Nope'], correctIndex: 0 }] }),
    })
    expect(brokenPatch.status).toBe(400)

    const still = await SELF.fetch(`https://thefastestsector.com/api/quizzes/${id}`, {
      headers: { Cookie: cookie },
    })
    const stored = parseContract(QuizDetailResponseSchema, await still.json(), 'GET quiz after bad patch')
    expect(stored.quiz.questions).toHaveLength(2)

    const publish = await SELF.fetch(`https://thefastestsector.com/api/quizzes/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ status: 'published' }),
    })
    expect(publish.status).toBe(200)
    const row = await env.DB.prepare('SELECT status FROM quizzes WHERE id = ?').bind(id).first<{ status: string }>()
    expect(row?.status).toBe('published')
  })
})
