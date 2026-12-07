import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useParams } from 'react-router-dom'
import SEO from '../components/SEO'
import RacingLoader from '../components/RacingLoader'
import PollQuestionCard, { type PollChoice } from '../components/PollQuestion'
import { ApiError, api } from '../lib/api'
import { OTHER_OPTION_ID, pollPublicPath } from '../lib/polls'
import { getVisitorId } from '../lib/visitorId'
import type { PollDetail } from '../lib/types'

export default function PollPage() {
  const { slug = '' } = useParams()
  const location = useLocation()
  const section = location.pathname.startsWith('/interactive/predictions') ? 'prediction' : 'poll'
  const [detail, setDetail] = useState<PollDetail | null>(null)
  const [missing, setMissing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [choices, setChoices] = useState<Record<string, PollChoice>>({})
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      setMissing(false)
      try {
        const visitorId = getVisitorId()
        const data = await api<PollDetail>(
          `/api/polls/by-slug/${encodeURIComponent(slug)}?visitorId=${encodeURIComponent(visitorId)}`,
        )
        if (!cancelled) setDetail(data)
      } catch {
        if (!cancelled) setMissing(true)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [slug])

  if (loading) return <RacingLoader message="Loading poll..." />
  if (missing || !detail) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <h1 className="text-2xl font-black text-text-primary dark:text-white mb-3">Poll not found</h1>
        <Link to="/interactive/polls" className="text-primary font-semibold hover:underline">
          Back to fan polls
        </Link>
      </div>
    )
  }

  if (detail.poll.kind !== section) {
    return <Navigate to={pollPublicPath(detail.poll.kind, detail.poll.slug)} replace />
  }

  const answered = new Set(detail.myAnswers.map((answer) => answer.questionId))
  const pending = detail.poll.questions.filter((question) => !answered.has(question.id) && detail.poll.isOpen)
  const ready = pending.filter((question) => {
    const choice = choices[question.id]
    if (!choice) return false
    if (choice.optionId === OTHER_OPTION_ID) return choice.otherText.trim().length > 0
    return true
  })

  const submit = async () => {
    if (ready.length === 0 || sending) return
    setSending(true)
    setError('')
    try {
      const next = await api<PollDetail>(`/api/polls/${detail.poll.id}/vote`, {
        method: 'POST',
        body: JSON.stringify({
          visitorId: getVisitorId(),
          answers: ready.map((question) => ({
            questionId: question.id,
            optionId: choices[question.id].optionId,
            otherText: choices[question.id].otherText,
          })),
        }),
      })
      setDetail(next)
      setChoices({})
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save your answer')
    } finally {
      setSending(false)
    }
  }

  const listHref = section === 'prediction' ? '/interactive/predictions' : '/interactive/polls'

  return (
    <div className="max-w-xl mx-auto px-4 py-12">
      <SEO title={detail.poll.title} description={detail.poll.description || detail.poll.title} />
      <p className="text-[11px] font-bold uppercase tracking-widest text-primary mb-3">
        {detail.poll.kind === 'prediction' ? 'Prediction' : 'Fan poll'}
      </p>
      <h1 className="text-3xl font-black text-text-primary dark:text-white mb-2">{detail.poll.title}</h1>
      {detail.poll.description && (
        <p className="text-text-secondary dark:text-white/60 mb-6">{detail.poll.description}</p>
      )}
      {!detail.poll.isOpen && (
        <p className="text-sm font-semibold text-primary mb-6">Voting closed</p>
      )}
      <div className="space-y-5">
        {detail.poll.questions.map((question, index) => (
          <PollQuestionCard
            key={question.id}
            question={question}
            index={index}
            total={detail.poll.questions.length}
            choice={choices[question.id] ?? null}
            onChange={(choice) => setChoices((prev) => ({ ...prev, [question.id]: choice }))}
            answer={detail.myAnswers.find((answer) => answer.questionId === question.id) ?? null}
            result={detail.results.find((result) => result.questionId === question.id) ?? null}
            locked={!detail.poll.isOpen || answered.has(question.id)}
          />
        ))}
      </div>
      {pending.length > 0 && (
        <button
          type="button"
          onClick={() => void submit()}
          disabled={ready.length === 0 || sending}
          className="mt-6 w-full rounded-xl bg-primary text-white font-bold py-3 hover:bg-primary-dark disabled:opacity-50"
        >
          {sending ? 'Saving…' : detail.poll.kind === 'prediction' ? 'Submit prediction' : 'Submit answers'}
        </button>
      )}
      {error && <p className="text-sm text-red-600 mt-3 text-center">{error}</p>}
      <p className="text-center text-sm text-text-secondary dark:text-white/50 mt-6">
        <Link to={listHref} className="text-primary font-semibold hover:underline">
          All {section === 'prediction' ? 'predictions' : 'fan polls'}
        </Link>
      </p>
    </div>
  )
}
