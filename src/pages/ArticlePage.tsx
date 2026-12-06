import { useState, useEffect, useMemo, type ReactNode } from 'react'
import { useParams, Link, useSearchParams, Navigate, useLocation } from 'react-router-dom'
import { formatDistanceToNow } from 'date-fns'
import { AlertTriangle, Clock, Share2, Copy, ChevronRight } from 'lucide-react'
import { useArticles } from '../hooks/useArticles'
import { useAuth } from '../hooks/useAuth'
import { fetchSeriesStandings } from '../lib/standingsApi'
import { standingsPath } from '../lib/standingsLinks'
import { useRaceSchedule } from '../hooks/useRaceSchedule'
import { sortEventsChronologically } from '../data/raceSchedule2026'
import { flagEmojiFromCountryCode } from '../lib/countryFlags'
import { schedulePath } from '../lib/scheduleLinks'
import { articleSeriesContext } from '../lib/articleSeries'
import { isSeriesPillar } from '../lib/pillars'
import { articlePath, isArticleCategory } from '../lib/articlePath'
import RacingLoader from '../components/RacingLoader'
import SEO from '../components/SEO'
import AuthorBlock from '../components/AuthorBlock'
import ReadNext from '../components/ReadNext'
import AdSlot from '../components/AdSlot'
import LatestResults from '../components/LatestResults'
import RaceCountdown from '../components/RaceCountdown'
import ArticleEngagement, { ArticleLikeButton } from '../components/ArticleEngagement'
import { getVisitorId } from '../lib/visitorId'
import { usePageviewGate } from '../lib/track'
import { CATEGORY_LABELS, CATEGORY_COLORS } from '../lib/types'
import type { Article } from '../lib/types'
import { displayAuthorName } from '../lib/formatAuthor'
import { absolutizeBareLinks } from '../lib/articleLinks'
import { prepareContentHtml } from '../lib/contentHtml'
import StoryImage from '../components/StoryImage'

interface StandingsRow {
  position: number
  name: string
  code: string
  team: string
  points: number
}

function safeTimeAgo(ts: number | null | undefined): string {
  if (!ts || isNaN(ts)) return ''
  try { return formatDistanceToNow(new Date(ts), { addSuffix: true }) } catch { return '' }
}

function shareUrl(): string {
  return typeof window !== 'undefined' ? window.location.href : ''
}

function ShareButtons({
  title,
  articleId,
  likeSlot,
}: {
  title: string
  articleId?: string
  likeSlot?: ReactNode
}) {
  const [copied, setCopied] = useState(false)
  const url = shareUrl()
  const encodedUrl = encodeURIComponent(url)
  const encodedTitle = encodeURIComponent(title)

  const trackShare = (channel: 'x' | 'facebook' | 'whatsapp' | 'copy') => {
    if (!articleId) return
    const payload = JSON.stringify({
      channel,
      visitorId: getVisitorId(),
    })
    try {
      fetch(`/api/articles/${articleId}/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {})
    } catch {
      // share tracking must never break the page
    }
  }

  const copyLink = async () => {
    await navigator.clipboard.writeText(url)
    trackShare('copy')
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="flex flex-wrap items-center gap-2 py-3 border-y border-gray-100 dark:border-white/10">
      {likeSlot}
      <span className="text-xs font-bold uppercase tracking-wider text-text-secondary dark:text-white/50 flex items-center gap-1.5">
        <Share2 className="w-3.5 h-3.5" />
        Share
      </span>
      <a
        href={`https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodedTitle}`}
        target="_blank"
        rel="noreferrer"
        onClick={() => trackShare('x')}
        className="flex items-center gap-1.5 px-3 py-1.5 bg-black text-white text-xs font-bold rounded hover:bg-gray-800 transition-colors"
      >
        <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
        X
      </a>
      <a
        href={`https://facebook.com/sharer/sharer.php?u=${encodedUrl}`}
        target="_blank"
        rel="noreferrer"
        onClick={() => trackShare('facebook')}
        className="px-3 py-1.5 bg-[#1877F2] text-white text-xs font-bold rounded hover:bg-[#166FE5] transition-colors"
      >
        Facebook
      </a>
      <a
        href={`https://wa.me/?text=${encodedTitle}%20${encodedUrl}`}
        target="_blank"
        rel="noreferrer"
        onClick={() => trackShare('whatsapp')}
        className="px-3 py-1.5 bg-[#25D366] text-white text-xs font-bold rounded hover:bg-[#1EBD59] transition-colors"
      >
        WhatsApp
      </a>
      <button
        onClick={() => void copyLink()}
        className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 dark:bg-white/10 text-text-primary dark:text-white text-xs font-bold rounded hover:bg-gray-200 dark:hover:bg-white/20 transition-colors"
      >
        <Copy className="w-3 h-3" />
        {copied ? 'Copied!' : 'Copy'}
      </button>
    </div>
  )
}

function SidebarSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-gray-50 dark:bg-white/5 rounded-xl p-4">
      <h4 className="text-xs font-black uppercase tracking-wider text-text-secondary dark:text-white/50 mb-3 pb-2 border-b border-gray-200 dark:border-white/10">
        {title}
      </h4>
      {children}
    </div>
  )
}

function RelatedArticleCard({ article }: { article: Article }) {
  const timeAgo = safeTimeAgo(article.publishedAt ?? article.createdAt)
  return (
    <Link
      to={articlePath(article)}
      className="group flex gap-3 py-3 border-b border-gray-100 dark:border-white/8 last:border-0"
    >
      <div className="relative w-16 h-16 rounded-lg overflow-hidden flex-none bg-gray-100 dark:bg-white/5">
        {article.featuredImage ? (
          <StoryImage
            src={article.featuredImage}
            alt={article.title}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : null}
      </div>
      <div className="min-w-0 flex flex-col justify-center">
        <span
          className={`${CATEGORY_COLORS[article.category]} text-white text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded mb-1 inline-block w-fit`}
        >
          {CATEGORY_LABELS[article.category]}
        </span>
        <p className="text-xs font-bold text-text-primary dark:text-white line-clamp-2 group-hover:text-primary transition-colors leading-snug tracking-tight">
          {article.title}
        </p>
        {timeAgo ? (
          <p className="text-[10px] text-text-secondary dark:text-white/45 mt-0.5">{timeAgo}</p>
        ) : null}
      </div>
    </Link>
  )
}

export default function ArticlePage() {
  const { slug, category: categoryParam } = useParams<{ slug: string; category?: string }>()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const isPreview = searchParams.get('preview') === 'true'
  const { getArticleBySlug, articles, fetchArticles } = useArticles()
  const { isAuthenticated } = useAuth()
  const [article, setArticle] = useState<Article | null>(null)
  const [loading, setLoading] = useState(true)
  const [standingsDrivers, setStandingsDrivers] = useState<StandingsRow[]>([])
  const [standingsTab, setStandingsTab] = useState<'drivers' | 'constructors'>('drivers')
  const [standingsConstructors, setStandingsConstructors] = useState<{ position: number; name: string; points: number }[]>([])

  useEffect(() => {
    if (!article) return
    void fetchArticles({ status: 'published', category: article.category, limit: 24 })
  }, [fetchArticles, article?.category, article?.id])

  useEffect(() => {
    async function load() {
      if (!slug) return
      // Reject non-category paths that still match /:category/:slug (e.g. unknown)
      if (categoryParam && !isArticleCategory(categoryParam) && !location.pathname.startsWith('/article/')) {
        setArticle(null)
        setLoading(false)
        return
      }
      const found = await getArticleBySlug(slug, isPreview && isAuthenticated)
      if (found && found.status !== 'published' && !(isPreview && isAuthenticated)) {
        setArticle(null)
      } else {
        setArticle(found)
      }
      setLoading(false)
    }
    load()
  }, [slug, categoryParam, getArticleBySlug, isPreview, isAuthenticated, location.pathname])

  useEffect(() => {
    if (!article) return
    const ctx = articleSeriesContext(article.category)

    async function loadStandings() {
      try {
        const data = await fetchSeriesStandings(ctx.standingsId)
        setStandingsDrivers(
          data.drivers.slice(0, 5).map((d) => ({
            position: d.position,
            name: d.name,
            code: d.code,
            team: d.team,
            points: d.points,
          })),
        )
        setStandingsConstructors(
          data.constructors.slice(0, 5).map((c) => ({
            position: c.position,
            name: c.name,
            points: c.points,
          })),
        )
      } catch {
        setStandingsDrivers([])
        setStandingsConstructors([])
      }
    }
    loadStandings()
  }, [article])

  const seriesCtx = useMemo(
    () => (article ? articleSeriesContext(article.category) : null),
    [article],
  )

  const { events: schedule } = useRaceSchedule()
  const nextSeriesEvent = useMemo(() => {
    if (!seriesCtx?.scheduleSeries) return null
    return (
      sortEventsChronologically(
        schedule.filter((e) => e.series === seriesCtx.scheduleSeries && e.status === 'upcoming'),
      )[0] ?? null
    )
  }, [schedule, seriesCtx])
  const nextSeriesDate = useMemo(
    () => (nextSeriesEvent ? new Date(nextSeriesEvent.date + 'T00:00:00') : null),
    [nextSeriesEvent],
  )

  const relatedArticles = useMemo(
    () =>
      article
        ? articles
            .filter((a) => a.id !== article.id && a.status === 'published' && a.category === article.category)
            .slice(0, 3)
        : [],
    [article, articles],
  )

  const contentHtml = useMemo(
    () => (article ? prepareContentHtml(absolutizeBareLinks(article.content), article.title) : ''),
    [article],
  )

  usePageviewGate(
    loading
      ? 'loading'
      : !article || isPreview
        ? 'missing'
        : location.pathname === articlePath(article)
          ? 'found'
          : 'loading',
  )

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16">
        <h1 className="text-xl font-bold text-text-primary dark:text-white mb-4">Fetching article...</h1>
        <RacingLoader message="Fetching article..." />
      </div>
    )
  }

  if (!article) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 text-center">
        <h1 className="text-2xl font-bold text-text-primary dark:text-white mb-4">Article Not Found</h1>
        <Link to="/" className="text-primary hover:underline">Back to Home</Link>
      </div>
    )
  }

  const timeAgo = safeTimeAgo(article.publishedAt ?? article.createdAt)
  const wordCount = article.content.replace(/<[^>]*>/g, '').split(/\s+/).filter(Boolean).length
  const readTime = Math.max(1, Math.ceil(wordCount / 200))
  const canonicalPath = articlePath(article)
  const sectionHref = isSeriesPillar(article.category) ? `/${article.category}` : `/category/${article.category}`
  const authorHref = article.authorId ? `/author/${article.authorId}` : null

  if (location.pathname !== canonicalPath) {
    return <Navigate to={`${canonicalPath}${location.search}`} replace />
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <SEO
        title={article.title}
        description={article.excerpt}
        image={article.featuredImage}
        type="article"
        breadcrumbs={[
          { name: 'Home', href: '/' },
          { name: CATEGORY_LABELS[article.category], href: sectionHref },
          { name: article.title, href: canonicalPath },
        ]}
        article={{
          author: displayAuthorName(article.author),
          publishedTime: article.publishedAt ? new Date(article.publishedAt).toISOString() : undefined,
          tags: article.tags,
        }}
      />

      {isPreview && article.status !== 'published' && (
        <div className="mb-6 flex items-center gap-2 bg-amber-50 border border-amber-200 text-amber-800 px-4 py-3 rounded-lg text-sm">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          <span>You are viewing a <strong>{article.status}</strong> preview. This article is not publicly visible.</span>
        </div>
      )}

      {/* Breadcrumb */}
      <nav className="flex items-center gap-1 text-xs text-text-secondary dark:text-white/50 mb-6">
        <Link to="/" className="hover:text-primary transition-colors">Home</Link>
        <ChevronRight className="w-3 h-3" />
        <Link to={sectionHref} className="hover:text-primary transition-colors capitalize">
          {CATEGORY_LABELS[article.category]}
        </Link>
        <ChevronRight className="w-3 h-3" />
        <span className="truncate max-w-[200px] text-text-primary dark:text-white/70">{article.title}</span>
      </nav>

      <div className="grid lg:grid-cols-[1fr_320px] gap-10">
        {/* Article content */}
        <article>
          {/* Category badge */}
          <div className="mb-3">
            <span className={`${CATEGORY_COLORS[article.category]} text-white text-xs font-bold px-2.5 py-1 rounded`}>
              {CATEGORY_LABELS[article.category]}
            </span>
          </div>

          {/* Title */}
          <h1 className="text-3xl md:text-4xl font-black text-text-primary dark:text-white leading-tight mb-4">
            {article.title}
          </h1>

          {/* Author + meta row */}
          <div className="flex items-center gap-3 mb-4">
            <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-white text-sm font-black flex-none">
              {displayAuthorName(article.author).charAt(0).toUpperCase()}
            </div>
            <div>
              <p className="text-sm font-bold text-text-primary dark:text-white">
                {authorHref ? (
                  <Link to={authorHref} className="hover:text-primary transition-colors">
                    by {displayAuthorName(article.author)}
                  </Link>
                ) : (
                  <>by {displayAuthorName(article.author)}</>
                )}
              </p>
              <div className="flex items-center gap-2 text-xs text-text-secondary dark:text-white/50">
                {timeAgo && <span>{timeAgo}</span>}
                <span>·</span>
                <span className="flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {readTime} min read
                </span>
              </div>
            </div>
          </div>

          {/* Share + like */}
          <ShareButtons
            title={article.title}
            articleId={article.status === 'published' && !isPreview ? article.id : undefined}
            likeSlot={
              <ArticleLikeButton
                articleId={article.id}
                enabled={article.status === 'published' && !isPreview}
              />
            }
          />

          {/* Featured image */}
          {article.featuredImage && (
            <div className="relative aspect-[16/9] rounded-xl overflow-hidden my-6 bg-gray-100 dark:bg-white/5">
              <StoryImage
                src={article.featuredImage}
                alt={article.title}
                priority
                className="absolute inset-0 w-full h-full object-cover"
              />
            </div>
          )}

          {/* Article body */}
          <div
            className="article-content text-text-primary dark:text-white/90 text-lg leading-relaxed"
            dangerouslySetInnerHTML={{ __html: contentHtml }}
          />

          {/* Tags */}
          {article.tags.length > 0 && (
            <div className="mt-10 pt-6 border-t border-gray-200 dark:border-white/10">
              <div className="flex flex-wrap gap-2">
                {article.tags.map((tag) => (
                  <span key={tag} className="px-3 py-1 bg-gray-100 dark:bg-white/10 text-text-secondary dark:text-white/60 text-xs rounded-full">
                    #{tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          <AuthorBlock
            authorId={article.authorId}
            authorName={article.author}
            editorId={article.editorId}
            editorName={article.editor}
          />

          <ArticleEngagement
            articleId={article.id}
            enabled={article.status === 'published' && !isPreview}
          />

          <ReadNext current={article} pool={articles} />
        </article>

        {/* Sidebar */}
        <aside className="space-y-5 lg:sticky lg:top-28 lg:self-start">
          <AdSlot placement="article-sidebar" />
          {seriesCtx?.resultsSeries === 'f1' && (
            <SidebarSection title="Latest Results">
              <LatestResults series="f1" standingsHref="/standings" />
            </SidebarSection>
          )}

          {seriesCtx && nextSeriesEvent && nextSeriesDate && (
            <SidebarSection title={`Next ${seriesCtx.label} Event`}>
              <div className="flex items-center gap-2 mb-3">
                <span className="text-xl">{flagEmojiFromCountryCode(nextSeriesEvent.countryCode)}</span>
                <div>
                  <p className="text-sm font-black text-text-primary dark:text-white leading-tight">{nextSeriesEvent.name}</p>
                  <p className="text-[11px] text-text-secondary dark:text-white/50">{nextSeriesEvent.circuit}</p>
                </div>
              </div>
              <div className="bg-surface-dark rounded-lg p-3 text-white">
                <RaceCountdown targetDate={nextSeriesDate} />
              </div>
              <Link
                to={schedulePath(seriesCtx.scheduleSeries)}
                className="block text-center text-[11px] font-bold uppercase tracking-wider text-primary hover:underline mt-3"
              >
                View Full Schedule
              </Link>
            </SidebarSection>
          )}

          {relatedArticles.length > 0 && (
            <SidebarSection title="Related Articles">
              {relatedArticles.map((a) => (
                <RelatedArticleCard key={a.id} article={a} />
              ))}
              <Link
                to={`/category/${article.category}`}
                className="block text-center text-[11px] font-bold uppercase tracking-wider text-primary hover:underline mt-3"
              >
                More {CATEGORY_LABELS[article.category]} <ChevronRight className="inline w-3 h-3" />
              </Link>
            </SidebarSection>
          )}

          {seriesCtx && standingsDrivers.length > 0 && (
            <SidebarSection title={`${seriesCtx.label} Standings`}>
              <div className="flex gap-1 mb-3 bg-gray-100 dark:bg-white/10 p-0.5 rounded-lg">
                {(['drivers', 'constructors'] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setStandingsTab(tab)}
                    className={`flex-1 py-1 text-[10px] font-bold uppercase tracking-wider rounded-md transition-colors ${
                      standingsTab === tab
                        ? 'bg-white dark:bg-white/20 text-text-primary dark:text-white shadow-sm'
                        : 'text-text-secondary dark:text-white/50 hover:text-text-primary dark:hover:text-white'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>

              {standingsTab === 'drivers' && standingsDrivers.map((row) => (
                <div key={row.position} className="flex items-center gap-2 py-1.5 border-b border-gray-200 dark:border-white/5 last:border-0">
                  <span className="text-[11px] font-bold text-text-secondary dark:text-white/50 w-4">{row.position}</span>
                  <span className="text-[11px] font-black text-text-primary dark:text-white flex-1 truncate">{row.name}</span>
                  <span className="text-[11px] font-bold text-text-primary dark:text-white">{row.points}</span>
                </div>
              ))}

              {standingsTab === 'constructors' && (
                standingsConstructors.length > 0 ? (
                  standingsConstructors.map((row) => (
                    <div key={row.position} className="flex items-center gap-2 py-1.5 border-b border-gray-200 dark:border-white/5 last:border-0">
                      <span className="text-[11px] font-bold text-text-secondary dark:text-white/50 w-4">{row.position}</span>
                      <span className="text-[11px] font-black text-text-primary dark:text-white flex-1 truncate">{row.name}</span>
                      <span className="text-[11px] font-bold text-text-primary dark:text-white">{row.points}</span>
                    </div>
                  ))
                ) : (
                  <p className="text-[11px] text-text-secondary dark:text-white/50 py-2">
                    No team standings for this series.
                  </p>
                )
              )}

              <Link to={standingsPath(seriesCtx.standingsId)} className="block text-center text-[11px] font-bold uppercase tracking-wider text-primary hover:underline mt-3">
                Full Standings
              </Link>
            </SidebarSection>
          )}
        </aside>
      </div>
    </div>
  )
}
