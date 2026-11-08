import { useCallback, useEffect, useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import { Heart, MessageSquare } from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { getVisitorId } from '../lib/visitorId'

type PublicComment = {
  id: string
  authorName: string
  body: string
  createdAt: number
}

type Engagement = {
  likes: number
  liked: boolean
  comments: PublicComment[]
}

function useArticleEngagement(articleId: string, enabled: boolean) {
  const [likes, setLikes] = useState(0)
  const [liked, setLiked] = useState(false)
  const [comments, setComments] = useState<PublicComment[]>([])
  const [loading, setLoading] = useState(true)
  const [liking, setLiking] = useState(false)

  useEffect(() => {
    if (!enabled || !articleId) {
      setLoading(false)
      return
    }
    let cancelled = false
    const visitorId = getVisitorId()
    void (async () => {
      try {
        const data = await api<Engagement>(
          `/api/articles/${articleId}/engagement?visitorId=${encodeURIComponent(visitorId)}`,
        )
        if (cancelled) return
        setLikes(data.likes)
        setLiked(data.liked)
        setComments(data.comments || [])
      } catch {
        if (!cancelled) {
          setLikes(0)
          setLiked(false)
          setComments([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [articleId, enabled])

  const toggleLike = useCallback(async () => {
    if (!enabled || liking) return
    const visitorId = getVisitorId()
    if (!visitorId) return
    setLiking(true)
    try {
      const data = await api<{ likes: number; liked: boolean }>(`/api/articles/${articleId}/like`, {
        method: 'POST',
        body: JSON.stringify({ visitorId }),
      })
      setLikes(data.likes)
      setLiked(data.liked)
    } catch {
      // ignore
    } finally {
      setLiking(false)
    }
  }, [articleId, enabled, liking])

  const addComment = useCallback((comment: PublicComment) => {
    setComments((prev) => [...prev, comment])
  }, [])

  return { likes, liked, comments, loading, liking, toggleLike, addComment }
}

/** Compact like control for the share row under the title. */
export function ArticleLikeButton({
  articleId,
  enabled,
}: {
  articleId: string
  enabled: boolean
}) {
  const { likes, liked, loading, liking, toggleLike } = useArticleEngagement(articleId, enabled)
  if (!enabled) return null

  return (
    <button
      type="button"
      onClick={() => void toggleLike()}
      disabled={liking || loading}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded transition-colors ${
        liked
          ? 'bg-primary text-white'
          : 'bg-gray-100 dark:bg-white/10 text-text-primary dark:text-white hover:bg-gray-200 dark:hover:bg-white/20'
      }`}
      aria-pressed={liked}
      aria-label={liked ? 'Unlike article' : 'Like article'}
    >
      <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-current' : ''}`} />
      {liked ? 'Liked' : 'Like'}
      <span className="tabular-nums opacity-80">{likes}</span>
    </button>
  )
}

/** Comments thread + form (under the article body). */
export default function ArticleEngagement({
  articleId,
  enabled,
}: {
  articleId: string
  enabled: boolean
}) {
  const { likes, liked, comments, loading, liking, toggleLike, addComment } = useArticleEngagement(
    articleId,
    enabled,
  )
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [body, setBody] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitMsg, setSubmitMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const submitComment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!enabled || submitting) return
    setSubmitting(true)
    setSubmitMsg(null)
    try {
      const res = await api<{
        comment: { id: string; authorName: string; body: string; createdAt: number }
      }>(`/api/articles/${articleId}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          body,
          visitorId: getVisitorId(),
        }),
      })
      setBody('')
      addComment({
        id: res.comment.id,
        authorName: res.comment.authorName,
        body: res.comment.body,
        createdAt: res.comment.createdAt,
      })
      setSubmitMsg({
        type: 'ok',
        text: 'Thanks — your comment was posted.',
      })
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : 'Could not submit comment. Please try again.'
      setSubmitMsg({ type: 'err', text: message })
    } finally {
      setSubmitting(false)
    }
  }

  if (!enabled) return null

  return (
    <div className="mt-10 pt-8 border-t border-gray-200 dark:border-white/10 space-y-8">
      <div className="flex items-center gap-3 sm:hidden">
        <button
          type="button"
          onClick={() => void toggleLike()}
          disabled={liking || loading}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition-colors ${
            liked
              ? 'bg-primary text-white'
              : 'bg-gray-100 dark:bg-white/10 text-text-primary dark:text-white hover:bg-gray-200 dark:hover:bg-white/20'
          }`}
          aria-pressed={liked}
        >
          <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
          {liked ? 'Liked' : 'Like'}
          <span className="tabular-nums opacity-80">{likes}</span>
        </button>
        <span className="inline-flex items-center gap-1.5 text-sm text-text-secondary dark:text-white/50">
          <MessageSquare className="w-4 h-4" />
          {comments.length} {comments.length === 1 ? 'comment' : 'comments'}
        </span>
      </div>

      <section>
        <h2 className="text-lg font-black text-text-primary dark:text-white mb-4 flex items-center gap-2">
          <MessageSquare className="w-5 h-5" />
          Comments
          {comments.length > 0 ? (
            <span className="text-sm font-bold text-text-secondary dark:text-white/50">
              ({comments.length})
            </span>
          ) : null}
        </h2>

        {comments.length === 0 && !loading ? (
          <p className="text-sm text-text-secondary dark:text-white/50 mb-6">
            Be the first to leave a comment.
          </p>
        ) : (
          <ul className="space-y-4 mb-8">
            {comments.map((c) => (
              <li key={c.id} className="rounded-xl bg-gray-50 dark:bg-white/5 px-4 py-3">
                <div className="flex items-baseline justify-between gap-3 mb-1">
                  <p className="text-sm font-bold text-text-primary dark:text-white">
                    {c.authorName}
                  </p>
                  <time className="text-[11px] text-text-secondary dark:text-white/40 shrink-0">
                    {c.createdAt
                      ? formatDistanceToNow(new Date(c.createdAt), { addSuffix: true })
                      : ''}
                  </time>
                </div>
                <p className="text-sm text-text-primary dark:text-white/80 whitespace-pre-wrap break-words">
                  {c.body}
                </p>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={(e) => void submitComment(e)} className="space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Name"
              className="w-full rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 px-3 py-2 text-sm text-text-primary dark:text-white"
            />
            <input
              type="email"
              required
              maxLength={120}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email (not shown publicly)"
              className="w-full rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 px-3 py-2 text-sm text-text-primary dark:text-white"
            />
          </div>
          <textarea
            required
            minLength={3}
            maxLength={2000}
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write a comment…"
            className="w-full rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 px-3 py-2 text-sm text-text-primary dark:text-white resize-y"
          />
          {submitMsg && (
            <p
              className={`text-sm ${
                submitMsg.type === 'ok' ? 'text-emerald-600' : 'text-red-600'
              }`}
            >
              {submitMsg.text}
            </p>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-2 bg-primary text-white text-sm font-bold rounded-lg hover:opacity-90 disabled:opacity-50 transition-opacity"
          >
            {submitting ? 'Submitting…' : 'Post comment'}
          </button>
        </form>
      </section>
    </div>
  )
}
