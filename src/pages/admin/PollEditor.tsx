import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Plus, Trash2 } from 'lucide-react'
import { ApiError, api } from '../../lib/api'
import { sanitizePoll } from '../../lib/polls'
import { CATEGORY_LABELS, type Category, type PollDetail, type PollQuestionResult } from '../../lib/types'

const fieldClass = 'w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-primary'

function rid(prefix: string) {
  return `${prefix}${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`
}

function slugify(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)
}

function blankQuestion() {
  return {
    id: rid('q'),
    prompt: '',
    options: [
      { id: rid('o'), label: '' },
      { id: rid('o'), label: '' },
    ],
  }
}

function toLocalInput(ms: number | null): string {
  if (!ms) return ''
  const date = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function fromLocalInput(value: string): number | null {
  if (!value) return null
  const ms = new Date(value).getTime()
  return Number.isFinite(ms) ? ms : null
}

export default function PollEditor() {
  const { id } = useParams()
  const isNew = !id
  const navigate = useNavigate()
  const [loading, setLoading] = useState(!isNew)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [voterCount, setVoterCount] = useState(0)
  const [originalLabels, setOriginalLabels] = useState('')
  const [results, setResults] = useState<PollQuestionResult[]>([])
  const [form, setForm] = useState({
    title: '',
    slug: '',
    description: '',
    category: 'formula-1' as Category,
    kind: 'poll' as 'poll' | 'prediction',
    status: 'draft' as 'draft' | 'published',
    featuredImage: '',
    closesAt: '',
    questions: [blankQuestion()],
  })

  useEffect(() => {
    if (!id) return
    let cancelled = false
    ;(async () => {
      try {
        const data = await api<PollDetail>(`/api/polls/${id}`)
        const admin = await api<{ questions: PollQuestionResult[] }>(`/api/polls/${id}/results`)
        if (cancelled) return
        const poll = data.poll
        setForm({
          title: poll.title,
          slug: poll.slug,
          description: poll.description,
          category: poll.category,
          kind: poll.kind,
          status: poll.status,
          featuredImage: poll.featuredImage,
          closesAt: toLocalInput(poll.closesAt),
          questions: poll.questions,
        })
        setVoterCount(poll.voterCount)
        setOriginalLabels(labelSnapshot(poll))
        setResults(admin.questions)
        setSlugTouched(true)
      } catch {
        if (!cancelled) setError('This poll could not be loaded')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [id])

  const votesFor = useMemo(() => {
    const map = new Map<string, number>()
    for (const question of results) {
      for (const option of question.options) map.set(`${question.questionId}:${option.optionId}`, option.count)
      map.set(`${question.questionId}:any`, question.total)
    }
    return map
  }, [results])

  const updateQuestion = (questionId: string, patch: Partial<(typeof form.questions)[number]>) => {
    setForm((prev) => ({
      ...prev,
      questions: prev.questions.map((question) => (question.id === questionId ? { ...question, ...patch } : question)),
    }))
  }

  const renamed = voterCount > 0 && originalLabels && labelSnapshot(form) !== originalLabels

  const save = async () => {
    setSaving(true)
    setError('')
    const payload = {
      title: form.title,
      slug: form.slug || slugify(form.title),
      description: form.description,
      category: form.category,
      kind: form.kind,
      status: form.status,
      featuredImage: form.featuredImage,
      closesAt: fromLocalInput(form.closesAt),
      questions: form.questions,
    }
    const sanitized = sanitizePoll(payload)
    if (!sanitized.ok) {
      setError(sanitized.error)
      setSaving(false)
      return
    }
    try {
      if (isNew) {
        const created = await api<{ id: string }>('/api/polls', { method: 'POST', body: JSON.stringify(payload) })
        navigate(`/admin/poll/edit/${created.id}`, { replace: true })
      } else {
        await api(`/api/polls/${id}`, { method: 'PATCH', body: JSON.stringify(payload) })
        setOriginalLabels(labelSnapshot(form))
        setError('')
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  const hideWriteIn = async (questionId: string, key: string, hidden: boolean) => {
    if (!id || !key) return
    await api(`/api/polls/${id}/writeins`, {
      method: 'PUT',
      body: JSON.stringify({ questionId, otherKey: key, hidden }),
    })
    const admin = await api<{ questions: PollQuestionResult[] }>(`/api/polls/${id}/results`)
    setResults(admin.questions)
  }

  return (
    <div className="max-w-3xl">
      <Link to="/admin/polls" className="text-sm text-gray-500 hover:text-gray-800">
        Back to polls
      </Link>
      <h1 className="text-2xl font-bold text-gray-900 mt-2 mb-6">{isNew ? 'New poll' : 'Edit poll'}</h1>
      {loading ? (
        <p className="text-gray-500 text-sm">Loading poll…</p>
      ) : (
        <div className="space-y-6">
          <section className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
            <label className="block">
              <span className="text-xs font-medium text-gray-500">Title</span>
              <input
                value={form.title}
                onChange={(event) => {
                  const title = event.target.value
                  setForm((prev) => ({ ...prev, title, slug: slugTouched ? prev.slug : slugify(title) }))
                }}
                className={`${fieldClass} mt-1`}
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-gray-500">Slug</span>
              <input
                value={form.slug}
                onChange={(event) => {
                  setSlugTouched(true)
                  setForm((prev) => ({ ...prev, slug: event.target.value }))
                }}
                className={`${fieldClass} mt-1`}
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-gray-500">Description</span>
              <textarea
                value={form.description}
                onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))}
                rows={3}
                className={`${fieldClass} mt-1`}
              />
            </label>
            <div className="grid sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="text-xs font-medium text-gray-500">Kind</span>
                <select
                  value={form.kind}
                  onChange={(event) => setForm((prev) => ({ ...prev, kind: event.target.value as 'poll' | 'prediction' }))}
                  className={`${fieldClass} mt-1`}
                >
                  <option value="poll">Poll</option>
                  <option value="prediction">Prediction</option>
                </select>
              </label>
              <label className="block">
                <span className="text-xs font-medium text-gray-500">Series</span>
                <select
                  value={form.category}
                  onChange={(event) => setForm((prev) => ({ ...prev, category: event.target.value as Category }))}
                  className={`${fieldClass} mt-1`}
                >
                  {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-xs font-medium text-gray-500">Status</span>
                <select
                  value={form.status}
                  onChange={(event) => setForm((prev) => ({ ...prev, status: event.target.value as 'draft' | 'published' }))}
                  className={`${fieldClass} mt-1`}
                >
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                </select>
              </label>
              <label className="block">
                <span className="text-xs font-medium text-gray-500">Closes (optional)</span>
                <input
                  type="datetime-local"
                  value={form.closesAt}
                  onChange={(event) => setForm((prev) => ({ ...prev, closesAt: event.target.value }))}
                  className={`${fieldClass} mt-1`}
                />
              </label>
            </div>
            <p className="text-xs text-gray-400">
              Fans pick one option, or Other and type their own answer. You do not add an Other option yourself.
            </p>
            {renamed && (
              <p className="text-sm text-amber-700">
                Renaming a question or option keeps the votes already cast on it.
              </p>
            )}
          </section>

          {form.questions.map((question, questionIndex) => {
            const questionVotes = votesFor.get(`${question.id}:any`) ?? 0
            return (
              <section key={question.id} className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-semibold text-gray-900">Question {questionIndex + 1}</h2>
                  {form.questions.length > 1 && questionVotes === 0 && (
                    <button
                      type="button"
                      className="text-sm text-gray-400 hover:text-red-600"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          questions: prev.questions.filter((item) => item.id !== question.id),
                        }))
                      }
                    >
                      Remove question
                    </button>
                  )}
                </div>
                <input
                  value={question.prompt}
                  onChange={(event) => updateQuestion(question.id, { prompt: event.target.value })}
                  placeholder="Ask the fans"
                  className={fieldClass}
                />
                {question.options.map((option) => {
                  const optionVotes = votesFor.get(`${question.id}:${option.id}`) ?? 0
                  return (
                    <div key={option.id} className="flex gap-2">
                      <input
                        value={option.label}
                        onChange={(event) =>
                          updateQuestion(question.id, {
                            options: question.options.map((item) =>
                              item.id === option.id ? { ...item, label: event.target.value } : item,
                            ),
                          })
                        }
                        placeholder="Option"
                        className={fieldClass}
                      />
                      {question.options.length > 2 && optionVotes === 0 && (
                        <button
                          type="button"
                          aria-label="Remove option"
                          className="p-2 text-gray-400 hover:text-red-600"
                          onClick={() =>
                            updateQuestion(question.id, {
                              options: question.options.filter((item) => item.id !== option.id),
                            })
                          }
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )
                })}
                {question.options.length < 6 && (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-600"
                    onClick={() =>
                      updateQuestion(question.id, {
                        options: [...question.options, { id: rid('o'), label: '' }],
                      })
                    }
                  >
                    <Plus className="w-4 h-4" /> Add option
                  </button>
                )}
                <p className="text-xs text-gray-400">Other is added automatically when fans vote.</p>
              </section>
            )
          })}

          {form.questions.length < 10 && (
            <button
              type="button"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-700"
              onClick={() => setForm((prev) => ({ ...prev, questions: [...prev.questions, blankQuestion()] }))}
            >
              <Plus className="w-4 h-4" /> Add question
            </button>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="px-4 py-2.5 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary-dark disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save poll'}
          </button>

          {!isNew && results.some((question) => question.other.writeIns.length > 0) && (
            <section className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
              <h2 className="font-semibold text-gray-900">Other answers</h2>
              {results.map((question) =>
                question.other.writeIns.length === 0 ? null : (
                  <div key={question.questionId}>
                    <p className="text-sm font-medium text-gray-700 mb-2">
                      {form.questions.find((item) => item.id === question.questionId)?.prompt || 'Question'}
                    </p>
                    <ul className="space-y-2">
                      {question.other.writeIns.map((writeIn) => (
                        <li key={writeIn.key || writeIn.text} className="flex items-center justify-between gap-3 text-sm">
                          <span className={writeIn.hidden ? 'text-gray-400 line-through' : 'text-gray-800'}>
                            {writeIn.text} · {writeIn.count}
                          </span>
                          <button
                            type="button"
                            className="text-xs font-semibold text-primary"
                            onClick={() => void hideWriteIn(question.questionId, writeIn.key || '', !writeIn.hidden)}
                          >
                            {writeIn.hidden ? 'Unhide' : 'Hide'}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ),
              )}
            </section>
          )}
        </div>
      )}
    </div>
  )
}

function labelSnapshot(form: { questions: { prompt: string; options: { label: string }[] }[] }) {
  return JSON.stringify(form.questions.map((question) => [question.prompt, question.options.map((option) => option.label)]))
}
