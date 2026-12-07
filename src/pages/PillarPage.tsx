import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { formatDistanceToNow } from 'date-fns'
import { ChevronRight } from 'lucide-react'
import ArticleCard from '../components/ArticleCard'
import SeriesCalendar, { type CalendarGroup } from '../components/SeriesCalendar'
import SEO from '../components/SEO'
import StoryImage from '../components/StoryImage'
import { useArticles } from '../hooks/useArticles'
import { articlePath } from '../lib/articlePath'
import { isPillarPath, seriesPillar, type PillarCalendarSeries, type PillarView } from '../lib/pillars'
import { CATEGORY_COLORS, CATEGORY_LABELS, type Article, type Category } from '../lib/types'
import NotFound from './NotFound'

const CALENDAR_GROUP_LABEL: Record<PillarCalendarSeries, string> = {
  f1: 'Formula 1',
  f2: 'Formula 2',
  f3: 'Formula 3',
  fe: 'Formula E',
  indycar: 'IndyCar',
  'f1-academy': 'F1 Academy',
}

function calendarGroups(schedule: readonly string[] | undefined): CalendarGroup[] | undefined {
  if (!schedule || schedule.length < 2) return undefined
  return schedule.map((id) => ({
    id: id as PillarCalendarSeries,
    label: CALENDAR_GROUP_LABEL[id as PillarCalendarSeries] ?? id,
  }))
}

function timeAgo(ts: number | null | undefined): string {
  if (!ts || Number.isNaN(ts)) return ''
  try {
    return formatDistanceToNow(new Date(ts), { addSuffix: true })
  } catch {
    return ''
  }
}

function SeriesNews({ articles, category }: { articles: Article[]; category: string }) {
  const featured = articles[0]
  const rows = articles.slice(1, 5)
  const grid = articles.slice(5)
  if (!featured) return null

  return (
    <section>
      <div className="flex items-center justify-between mb-4">
        <h2 className="flex items-center gap-3 text-xl font-black uppercase tracking-wide text-text-primary dark:text-white">
          <span className="w-1 h-6 bg-primary rounded-full inline-block" />
          Latest stories
        </h2>
        <Link
          to={`/category/${category}`}
          className="text-xs font-bold uppercase tracking-wider text-primary hover:underline flex items-center gap-1"
        >
          View all <ChevronRight className="w-3 h-3" />
        </Link>
      </div>

      <Link to={articlePath(featured)} className="group block relative rounded-2xl overflow-hidden mb-5">
        <div className="relative aspect-[16/10] sm:aspect-[21/9] bg-gray-100 dark:bg-white/5">
          {featured.featuredImage ? (
            <StoryImage
              src={featured.featuredImage}
              alt={featured.title}
              priority
              className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-[1.03]"
            />
          ) : null}
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/45 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6">
            <span className="bg-primary text-white text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded">
              Top story
            </span>
            <h3 className="text-white text-xl sm:text-3xl font-black leading-tight tracking-tight mt-3 max-w-3xl group-hover:text-primary transition-colors">
              {featured.title}
            </h3>
            {featured.excerpt ? (
              <p className="text-white/70 text-sm line-clamp-2 mt-2 max-w-2xl hidden sm:block">{featured.excerpt}</p>
            ) : null}
            <p className="text-white/55 text-xs mt-3">{timeAgo(featured.publishedAt ?? featured.createdAt)}</p>
          </div>
        </div>
      </Link>

      <div className="mb-6">
        {rows.map((article) => (
          <Link
            key={article.id}
            to={articlePath(article)}
            className="group flex gap-3.5 py-3 border-b border-gray-100 dark:border-white/8 last:border-0"
          >
            <div className="relative w-24 h-20 sm:w-32 sm:h-24 rounded-lg overflow-hidden flex-none bg-gray-100 dark:bg-white/5">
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
                className={`${CATEGORY_COLORS[article.category]} text-white text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded mb-1.5 inline-block w-fit`}
              >
                {CATEGORY_LABELS[article.category]}
              </span>
              <p className="text-sm sm:text-base font-bold text-text-primary dark:text-white line-clamp-2 group-hover:text-primary transition-colors leading-snug">
                {article.title}
              </p>
              <p className="text-[11px] text-text-secondary dark:text-white/45 mt-1">
                {timeAgo(article.publishedAt ?? article.createdAt)}
              </p>
            </div>
          </Link>
        ))}
      </div>

      {grid.length > 0 && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {grid.map((article) => (
            <ArticleCard key={article.id} article={article} variant="compact" />
          ))}
        </div>
      )}
    </section>
  )
}

export default function PillarPage() {
  const { pathname } = useLocation()
  const eligible = pathname.startsWith('/circuits/') || isPillarPath(pathname)
  const [view, setView] = useState<PillarView | null>(null)
  const [missing, setMissing] = useState(false)
  const [stories, setStories] = useState<Article[]>([])
  const [storiesReady, setStoriesReady] = useState(false)
  const { fetchArticles } = useArticles()
  const series = seriesPillar(pathname.split('/').filter(Boolean)[0] || '')

  useEffect(() => {
    if (!eligible) return
    let cancelled = false
    setView(null)
    setMissing(false)
    setStories([])
    setStoriesReady(false)
    fetch(`/api/pillar?path=${encodeURIComponent(pathname)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('missing')
        return (await res.json()) as PillarView
      })
      .then((data) => {
        if (!cancelled) setView(data)
      })
      .catch(() => {
        if (!cancelled) setMissing(true)
      })
    return () => {
      cancelled = true
    }
  }, [pathname, eligible])

  useEffect(() => {
    if (view?.kind !== 'series' || !series) return
    let cancelled = false
    void fetchArticles({
      status: 'published',
      category: series.category as Category,
      limit: 13,
    })
      .then((rows) => {
        if (!cancelled) setStories(rows)
      })
      .finally(() => {
        if (!cancelled) setStoriesReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [view?.kind, series, fetchArticles])

  if (!eligible || missing) return <NotFound />
  if (!view) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-16">
        <p className="text-text-secondary dark:text-white/60">Loading…</p>
      </div>
    )
  }

  return (
    <div className={`${view.kind === 'series' ? 'max-w-7xl' : 'max-w-5xl'} mx-auto px-4 py-8`}>
      <SEO title={view.title} description={view.description} breadcrumbs={view.crumbs} />
      <nav className="flex flex-wrap items-center gap-1 text-xs text-text-secondary dark:text-white/50 mb-6">
        {view.crumbs.map((crumb, index) => (
          <span key={`${crumb.href}-${index}`} className="inline-flex items-center gap-1">
            {index > 0 && <ChevronRight className="w-3 h-3" />}
            {index === view.crumbs.length - 1 ? (
              <span className="text-text-primary dark:text-white/70">{crumb.name}</span>
            ) : (
              <Link to={crumb.href} className="hover:text-primary transition-colors">
                {crumb.name}
              </Link>
            )}
          </span>
        ))}
      </nav>
      <h1 className="text-3xl font-black text-text-primary dark:text-white mb-3">{view.title}</h1>
      {view.intro && <p className="text-text-secondary dark:text-white/60 mb-6 max-w-3xl">{view.intro}</p>}
      {view.links && view.links.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-8">
          {view.links.map((link) => (
            <Link
              key={link.href + link.label}
              to={link.href}
              className="rounded-full border border-gray-200 dark:border-white/10 px-3 py-1 text-sm font-semibold text-text-primary dark:text-white hover:border-primary"
            >
              {link.label}
            </Link>
          ))}
        </div>
      )}
      {view.tables?.map((table) => (
        <section key={table.heading} className="mb-8">
          <h2 className="text-xl font-bold text-text-primary dark:text-white mb-3">{table.heading}</h2>
          <ol className="space-y-2">
            {table.rows.map((row) => (
              <li key={`${table.heading}-${row.position}-${row.name}`} className="flex gap-3 text-sm">
                <span className="w-6 text-text-secondary dark:text-white/50">{row.position}</span>
                {row.href ? (
                  <Link to={row.href} className="font-semibold text-text-primary dark:text-white hover:text-primary">
                    {row.name}
                  </Link>
                ) : (
                  <span className="font-semibold text-text-primary dark:text-white">{row.name}</span>
                )}
                <span className="text-text-secondary dark:text-white/55">{row.detail}</span>
                <span className="ml-auto text-text-primary dark:text-white">{row.points}</span>
              </li>
            ))}
          </ol>
        </section>
      ))}
      {view.items && view.items.length > 0 && (
        <ul className="space-y-2 mb-8">
          {view.items.map((item) => (
            <li key={item.href}>
              <Link to={item.href} className="font-semibold text-text-primary dark:text-white hover:text-primary">
                {item.label}
              </Link>
              {item.detail && <span className="text-sm text-text-secondary dark:text-white/55"> {item.detail}</span>}
            </li>
          ))}
        </ul>
      )}
      {view.kind === 'calendar' && (
        <SeriesCalendar
          events={view.events ?? []}
          seriesLabel={series?.label ?? view.title.replace(/ calendar$/i, '')}
          groups={calendarGroups(series?.schedule)}
        />
      )}
      {view.kind === 'series' && stories.length > 0 ? (
        <SeriesNews articles={stories} category={series?.category || 'news'} />
      ) : view.kind === 'series' && !storiesReady ? (
        <p className="text-text-secondary dark:text-white/50">Loading stories…</p>
      ) : view.stories && view.stories.length > 0 ? (
        <section>
          <h2 className="text-xl font-bold text-text-primary dark:text-white mb-3">Stories</h2>
          <ul className="space-y-2">
            {view.stories.map((story) => (
              <li key={story.href}>
                <Link to={story.href} className="text-text-primary dark:text-white hover:text-primary">
                  {story.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
