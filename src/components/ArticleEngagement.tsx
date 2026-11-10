import { useCallback, useEffect, useMemo, useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import { CornerDownRight, Heart, MessageSquare } from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { getVisitorId } from '../lib/visitorId'

type PublicComment = {
  id: string
  parentId: string | null
  authorName: string
  body: string
  createdAt: number
}

const AUTHOR_STORAGE_KEY = 'tfs_comment_author'

function loadSavedAuthor(): { name: string; email: string } {
  try {
    const saved = JSON.parse(localStorage.getItem(AUTHOR_STORAGE_KEY) || '{}')
    return { name: String(saved.name || ''), email: String(saved.email || '') }
  } catch {
    return { name: '', email: '' }
  }
}

function saveAuthor(name: string, email: string) {
  try {
    localStorage.setItem(AUTHOR_STORAGE_KEY, JSON.stringify({ name, email }))
  } catch {
    // storage unavailable
  }
}

const inputClass =
  'w-full rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 px-3 py-2 text-sm text-text-primary dark:text-white'

function CommentForm({
  articleId,
  parentId,
  initialBody = '',
  onPosted,
  onCancel,
}: {
  articleId: string
  parentId?: string
  initialBody?: string
  onPosted: (comment: PublicComment) => void
  onCancel?: () => void
}) {
  const [name, setName] = useState(() => loadSavedAuthor().name)
  const [email, setEmail] = useState(() => loadSavedAuthor().email)
  const [body, setBody] = useState(initialBody)
  const [submitting, setSubmitting] = useState(false)
  const [submitMsg, setSubmitMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const isReply = Boolean(parentId)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setSubmitMsg(null)
    try {
      const res = await api<{ comment: PublicComment }>(`/api/articles/${articleId}/comments`, {
        method: 'POST',
        body: JSON.stringify({ name, email, body, parentId, visitorId: getVisitorId() }),
      })
      saveAuthor(name, email)
      setBody('')
      onPosted({
        id: res.comment.id,
        parentId: res.comment.parentId ?? null,
        authorName: res.comment.authorName,
        body: res.comment.body,
        createdAt: res.comment.createdAt,
      })
      if (!isReply) setSubmitMsg({ type: 'ok', text: 'Thanks — your comment was posted.' })
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : 'Could not submit comment. Please try again.'
      setSubmitMsg({ type: 'err', text: message })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-3">
      <div className="grid sm:grid-cols-2 gap-3">
        <input
          type="text"
          required
          minLength={2}
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name"
          aria-label="Name"
          className={inputClass}
        />
        <input
          type="email"
          required
          maxLength={120}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email (not shown publicly)"
          aria-label="Email"
          className={inputClass}
        />
      </div>
      <textarea
        required
        minLength={3}
        maxLength={2000}
        rows={isReply ? 3 : 4}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={isReply ? 'Write a reply…' : 'Write a comment…'}
        aria-label={isReply ? 'Reply' : 'Comment'}
        autoFocus={isReply}
        className={`${inputClass} resize-y`}
      />
      {submitMsg && (
        <p className={`text-sm ${submitMsg.type === 'ok' ? 'text-emerald-600' : 'text-red-600'}`}>
          {submitMsg.text}
        </p>
      )}
      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={submitting}
          className="px-4 py-2 bg-primary text-white text-sm font-bold rounded-lg hover:opacity-90 disabled:opacity-50 transition-opacity"
        >
          {submitting ? 'Posting…' : isReply ? 'Post reply' : 'Post comment'}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-2 text-sm font-semibold text-text-secondary dark:text-white/60 hover:text-text-primary dark:hover:text-white"
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}

function CommentItem({ comment, onReply }: { comment: PublicComment; onReply: () => void }) {
  return (
    <div className="rounded-xl bg-gray-50 dark:bg-white/5 px-4 py-3">
      <div className="flex items-baseline justify-between gap-3 mb-1">
        <p className="text-sm font-bold text-text-primary dark:text-white">{comment.authorName}</p>
        <time className="text-[11px] text-text-secondary dark:text-white/40 shrink-0">
          {comment.createdAt
            ? formatDistanceToNow(new Date(comment.createdAt), { addSuffix: true })
            : ''}
        </time>
      </div>
      <p className="text-sm text-text-primary dark:text-white/80 whitespace-pre-wrap break-words">
        {comment.body}
      </p>
      <button
        type="button"
        onClick={onReply}
        className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-text-secondary dark:text-white/50 hover:text-primary transition-colors"
      >
        <CornerDownRight className="w-3.5 h-3.5" />
        Reply
      </button>
    </div>
  )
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
  // Reply box is shown under one thread at a time; replying to a reply @-mentions its author.
  const [replyTo, setReplyTo] = useState<{ threadId: string; mention: string } | null>(null)

  const threads = useMemo(() => {
    const topLevel = comments.filter((c) => !c.parentId)
    const topIds = new Set(topLevel.map((c) => c.id))
    const replies = new Map<string, PublicComment[]>()
    for (const c of comments) {
      if (!c.parentId || !topIds.has(c.parentId)) continue
      replies.set(c.parentId, [...(replies.get(c.parentId) ?? []), c])
    }
    return topLevel.map((c) => ({ comment: c, replies: replies.get(c.id) ?? [] }))
  }, [comments])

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
            {threads.map(({ comment, replies }) => (
              <li key={comment.id}>
                <CommentItem
                  comment={comment}
                  onReply={() => setReplyTo({ threadId: comment.id, mention: '' })}
                />
                {(replies.length > 0 || replyTo?.threadId === comment.id) && (
                  <div className="mt-2 ml-4 sm:ml-8 pl-3 sm:pl-4 border-l-2 border-gray-200 dark:border-white/10 space-y-2">
                    {replies.map((reply) => (
                      <CommentItem
                        key={reply.id}
                        comment={reply}
                        onReply={() =>
                          setReplyTo({ threadId: comment.id, mention: `@${reply.authorName} ` })
                        }
                      />
                    ))}
                    {replyTo?.threadId === comment.id && (
                      <div className="pt-1">
                        <CommentForm
                          key={replyTo.mention}
                          articleId={articleId}
                          parentId={comment.id}
                          initialBody={replyTo.mention}
                          onPosted={(posted) => {
                            addComment(posted)
                            setReplyTo(null)
                          }}
                          onCancel={() => setReplyTo(null)}
                        />
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        <CommentForm articleId={articleId} onPosted={addComment} />
      </section>
    </div>
  )
}
