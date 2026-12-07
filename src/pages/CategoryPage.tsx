import { useState, useEffect, useMemo } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { format } from 'date-fns'
import { ChevronRight } from 'lucide-react'
import ArticleCard from '../components/ArticleCard'
import Pagination from '../components/Pagination'
import RacingLoader from '../components/RacingLoader'
import RaceCountdown from '../components/RaceCountdown'
import LatestResults from '../components/LatestResults'
import SEO from '../components/SEO'
import { useArticles } from '../hooks/useArticles'
import { fetchSeriesStandings } from '../lib/standingsApi'
import { standingsPath, type StandingsSeriesId } from '../lib/standingsLinks'
import { CATEGORY_LABELS, CATEGORY_COLORS } from '../lib/types'
import type { Article, Category, RaceEvent } from '../lib/types'
import { useRaceSchedule } from '../hooks/useRaceSchedule'
import { sortEventsChronologically } from '../data/raceSchedule2026'
import { flagEmojiFromCountryCode } from '../lib/countryFlags'
import { schedulePath } from '../lib/scheduleLinks'
import { formatDistanceToNow } from 'date-fns'
import StoryImage from '../components/StoryImage'
import { articlePath, isArticleCategory } from '../lib/articlePath'
import { usePageviewGate } from '../lib/track'

const PAGE_SIZE = 12

function safeTimeAgo(ts: number | null | undefined): string {
  if (!ts || isNaN(ts)) return ''
  try { return formatDistanceToNow(new Date(ts), { addSuffix: true }) } catch { return '' }
}

function formatDateRange(start: string, end: string): string {
  const s = new Date(start + 'T12:00:00')
  const e = new Date(end + 'T12:00:00')
  if (start === end) return format(s, 'd MMM yyyy')
  if (s.getMonth() === e.getMonth()) return `${format(s, 'd')}–${format(e, 'd MMM yyyy')}`
  return `${format(s, 'd MMM')} – ${format(e, 'd MMM yyyy')}`
}

// First entry is the series the "Full Calendar" link and countdown are anchored to.
const CATEGORY_SERIES: Record<string, RaceEvent['series'][]> = {
  'formula-1': ['f1'],
  'formula-e': ['fe'],
  'indycar': ['indycar'],
  'feeder-series': ['f2', 'f3'],
  'f1-academy': ['f1-academy'],
}

const CATEGORY_STANDINGS: Record<string, StandingsSeriesId> = {
  'formula-1': 'formula-1',
  'formula-e': 'formula-e',
  'indycar': 'indycar',
  'feeder-series': 'f2',
  'f1-academy': 'f1-academy',
}

const FEATURES_HUB_TAGLINE =
  'Features, interviews and longer reads from Formula 1, IndyCar, Formula E, feeder series and more.'

const CATEGORY_TAGLINES: Record<string, string> = {
  news: 'The latest motorsport news from Formula 1, IndyCar, Formula E, feeder series and more.',
  'formula-1': 'The latest news, results, features in the world of Formula 1.',
  'formula-e': 'Your one-stop shop for the latest Formula E news, results and features.',
  'indycar': 'The latest IndyCar news, results, features and exclusive interviews.',
  'feeder-series': 'Keep up to date with everything happening in F2 and F3.',
  'exclusive': 'Exclusive interviews, behind-the-scenes access and premium content.',
  'f1-academy': 'Empowering the next generation of female racing drivers.',
  'other': 'More motorsport content from The Fastest Sector.',
}

const TABS = ['news', 'results', 'features'] as const
type Tab = typeof TABS[number]

const TAB_LABELS: Record<Tab, string> = {
  news: 'News',
  results: 'Results',
  features: 'Features',
}

function isTab(value: string | null): value is Tab {
  return TABS.includes(value as Tab)
}

interface StandingsDriver {
  position: number
  name: string
  team: string
  points: number
}

function CompactArticleRow({ article }: { article: Article }) {
  const timeAgo = safeTimeAgo(article.publishedAt ?? article.createdAt)
  return (
    <Link
      to={articlePath(article)}
      className="group flex gap-3.5 py-3 border-b border-gray-100 dark:border-white/8 last:border-0"
    >
      <div className="relative w-20 h-20 sm:w-24 sm:h-[4.5rem] rounded-lg overflow-hidden flex-none bg-gray-100 dark:bg-white/5">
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
        <p className="text-sm font-bold text-text-primary dark:text-white line-clamp-2 group-hover:text-primary transition-colors leading-snug tracking-tight">
          {article.title}
        </p>
        {timeAgo ? (
          <p className="text-[11px] text-text-secondary dark:text-white/45 mt-1">{timeAgo}</p>
        ) : null}
      </div>
    </Link>
  )
}

export default function CategoryPage() {
  const { category } = useParams<{ category: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const isNewsHub = category === 'news'
  const cat = (category ?? 'other') as Category
  const { articles, loading, fetchArticles } = useArticles()
  const tabParam = searchParams.get('tab')
  const page = Math.max(1, Number(searchParams.get('page') || '1') || 1)
  const [activeTab, setActiveTab] = useState<Tab>(() => (isTab(tabParam) ? tabParam : 'news'))
  const [standingsDrivers, setStandingsDrivers] = useState<StandingsDriver[]>([])

  usePageviewGate(isNewsHub || isArticleCategory(category) ? 'found' : 'missing')

  useEffect(() => {
    setActiveTab(isTab(tabParam) ? tabParam : 'news')
  }, [tabParam, category])

  const contentTypeForTab =
    activeTab === 'results' ? 'results' : activeTab === 'features' ? 'opinion' : 'news'

  useEffect(() => {
    const opts: Parameters<typeof fetchArticles>[0] = {
      status: 'published',
      contentType: contentTypeForTab,
      page,
      limit: PAGE_SIZE + 1,
    }
    if (!isNewsHub) opts.category = cat
    void fetchArticles(opts)
  }, [fetchArticles, cat, isNewsHub, contentTypeForTab, page])

  const isFeaturesHub = isNewsHub && activeTab === 'features'
  const label = isFeaturesHub ? 'Features' : isNewsHub ? 'News' : (CATEGORY_LABELS[cat] ?? 'Other')
  const tagline = isFeaturesHub
    ? FEATURES_HUB_TAGLINE
    : (CATEGORY_TAGLINES[isNewsHub ? 'news' : cat] ?? '')
  const categorySeries = useMemo(
    () => (isNewsHub ? [] : (CATEGORY_SERIES[cat] ?? [])),
    [isNewsHub, cat],
  )
  const seriesKey = categorySeries[0] ?? null

  const { events: schedule } = useRaceSchedule()

  const seriesCalendar = useMemo(
    () =>
      sortEventsChronologically(
        schedule.filter((e) => categorySeries.includes(e.series) && e.status === 'upcoming'),
      ).slice(0, 8),
    [schedule, categorySeries],
  )

  const nextEvent = seriesCalendar[0] ?? null

  const nextEventDate = useMemo(
    () => (nextEvent ? new Date(nextEvent.date + 'T00:00:00') : null),
    [nextEvent],
  )

  const standingsSeries = isNewsHub ? null : (CATEGORY_STANDINGS[cat] ?? null)

  useEffect(() => {
    let cancelled = false
    setStandingsDrivers([])
    if (!standingsSeries) return
    fetchSeriesStandings(standingsSeries)
      .then((data) => {
        if (cancelled) return
        setStandingsDrivers(
          data.drivers.slice(0, 10).map((d) => ({
            position: d.position,
            name: d.name,
            team: d.team,
            points: d.points,
          })),
        )
      })
      .catch(() => {
        // standings unavailable
      })
    return () => {
      cancelled = true
    }
  }, [standingsSeries])

  const selectTab = (tab: Tab) => {
    setActiveTab(tab)
    const next = new URLSearchParams(searchParams)
    next.delete('page')
    if (tab === 'news') next.delete('tab')
    else next.set('tab', tab)
    setSearchParams(next, { replace: true })
  }

  const setPage = (p: number) => {
    const next = new URLSearchParams(searchParams)
    if (p <= 1) next.delete('page')
    else next.set('page', String(p))
    setSearchParams(next)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Page 1 news tab: featured + 3 compact + rest as cards. Later pages: all cards.
  const visibleArticles = articles.slice(0, PAGE_SIZE)
  const hasMore = articles.length > PAGE_SIZE
  const featuredArticle = activeTab === 'news' && page === 1 ? visibleArticles[0] ?? null : null
  const moreNews = activeTab === 'news' && page === 1 ? visibleArticles.slice(1, 4) : []
  const latestNewsGrid =
    activeTab === 'news' ? (page === 1 ? visibleArticles.slice(4) : visibleArticles) : []
  const tabArticles = activeTab === 'news' ? [] : visibleArticles

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-16">
        <RacingLoader message={`Loading ${label} articles...`} />
      </div>
    )
  }

  return (
    <div>
      <SEO title={label} description={tagline} />

      <section className="bg-surface-dark text-white py-8 px-4">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <h1 className="text-5xl font-black text-primary mb-1">{label.toUpperCase()}</h1>
            <p className="text-sm text-white/60 max-w-xl">{tagline}</p>
          </div>

          {nextEvent && nextEventDate && (
            <div className="bg-white/5 border border-white/10 rounded-xl p-4 flex-none min-w-[220px]">
              <p className="text-[10px] font-bold uppercase tracking-widest text-primary mb-2">Next Race</p>
              <div className="flex items-center gap-2 mb-3">
                <span className="text-xl">{flagEmojiFromCountryCode(nextEvent.countryCode)}</span>
                <div>
                  <p className="text-sm font-black leading-tight">{nextEvent.name}</p>
                  <p className="text-[11px] text-white/50">{formatDateRange(nextEvent.date, nextEvent.endDate)}</p>
                </div>
              </div>
              <RaceCountdown targetDate={nextEventDate} />
              <Link
                to={schedulePath(seriesKey)}
                className="block text-center mt-3 text-[10px] font-bold uppercase tracking-wider text-primary hover:underline"
              >
                View Full Schedule
              </Link>
            </div>
          )}
        </div>
      </section>

      <div className="bg-white dark:bg-surface-dark border-b border-gray-200 dark:border-white/10 sticky top-14 md:top-[88px] z-30">
        <div className="max-w-7xl mx-auto px-4">
          <div className="flex overflow-x-auto scrollbar-hide">
            {TABS.map((tab) => (
              <button
                key={tab}
                onClick={() => selectTab(tab)}
                className={`px-5 py-3 text-xs font-bold uppercase tracking-wider whitespace-nowrap border-b-2 transition-colors ${
                  activeTab === tab
                    ? 'border-primary text-primary'
                    : 'border-transparent text-text-secondary dark:text-white/50 hover:text-text-primary dark:hover:text-white'
                }`}
              >
                {TAB_LABELS[tab]}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-8">
        {activeTab === 'news' && (
          <div className="grid lg:grid-cols-[1fr_300px] gap-8">
            <div>
              {visibleArticles.length === 0 ? (
                <p className="text-text-secondary dark:text-white/50">No {label.toLowerCase()} articles yet.</p>
              ) : (
                <>
                  <h2 className="text-xs font-black uppercase tracking-wider text-text-secondary dark:text-white/50 mb-4 flex items-center gap-2">
                    <span className="w-1 h-4 bg-primary rounded-full inline-block" />
                    Top Stories
                  </h2>

                  {featuredArticle && (
                    <Link
                      to={articlePath(featuredArticle)}
                      className="group block relative rounded-2xl overflow-hidden mb-5"
                    >
                      {featuredArticle.featuredImage ? (
                        <div className="relative aspect-[16/10] sm:aspect-[21/9]">
                          <StoryImage
                            src={featuredArticle.featuredImage}
                            alt={featuredArticle.title}
                            priority
                            className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-[1.03]"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/45 to-transparent" />
                          <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6">
                            <span
                              className={`${CATEGORY_COLORS[featuredArticle.category]} text-white text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded mb-2.5 inline-block`}
                            >
                              {isNewsHub ? CATEGORY_LABELS[featuredArticle.category] : 'Top Story'}
                            </span>
                            <h3 className="text-white text-xl sm:text-2xl font-black leading-tight tracking-tight line-clamp-2 group-hover:text-primary transition-colors">
                              {featuredArticle.title}
                            </h3>
                            <p className="text-white/60 text-xs mt-2">
                              {safeTimeAgo(featuredArticle.publishedAt ?? featuredArticle.createdAt)}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="p-5 rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/[0.03]">
                          <span
                            className={`${CATEGORY_COLORS[featuredArticle.category]} text-white text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded mb-2 inline-block`}
                          >
                            {isNewsHub ? CATEGORY_LABELS[featuredArticle.category] : 'Top Story'}
                          </span>
                          <h3 className="text-lg font-black text-text-primary dark:text-white group-hover:text-primary transition-colors tracking-tight">
                            {featuredArticle.title}
                          </h3>
                        </div>
                      )}
                    </Link>
                  )}

                  <div className="mb-6">
                    {moreNews.map((a) => (
                      <CompactArticleRow key={a.id} article={a} />
                    ))}
                  </div>

                  {latestNewsGrid.length > 0 && (
                    <div>
                      <h3 className="text-xs font-black uppercase tracking-wider text-text-secondary dark:text-white/50 mb-4 flex items-center gap-2">
                        <span className="w-1 h-4 bg-primary rounded-full inline-block" />
                        {page === 1 ? 'Latest News' : `Page ${page}`}
                      </h3>
                      <div className="grid sm:grid-cols-2 gap-4">
                        {latestNewsGrid.map((a) => (
                          <ArticleCard key={a.id} article={a} variant="compact" />
                        ))}
                      </div>
                    </div>
                  )}

                  <Pagination
                    className="mt-8"
                    page={page}
                    hasMore={hasMore}
                    total={0}
                    pageSize={PAGE_SIZE}
                    onChange={setPage}
                  />
                </>
              )}
            </div>

            <aside className="space-y-5">
              {seriesKey === 'f1' && (
                <div className="bg-gray-50 dark:bg-white/5 rounded-xl p-4">
                  <h4 className="text-xs font-black uppercase tracking-wider text-text-secondary dark:text-white/50 mb-3 pb-2 border-b border-gray-200 dark:border-white/10">
                    Latest Results
                  </h4>
                  <LatestResults series="f1" compact standingsHref="/standings" />
                </div>
              )}

              {standingsDrivers.length > 0 && (
                <div className="bg-gray-50 dark:bg-white/5 rounded-xl p-4">
                  <h4 className="text-xs font-black uppercase tracking-wider text-text-secondary dark:text-white/50 mb-3 pb-2 border-b border-gray-200 dark:border-white/10">
                    {standingsSeries === 'f2' ? 'F2 Driver Standings' : 'Driver Standings'}
                  </h4>
                  {standingsDrivers.slice(0, 5).map((row) => (
                    <div key={row.position} className="flex items-center gap-2 py-1.5 border-b border-gray-200 dark:border-white/5 last:border-0">
                      <span className="text-xs font-bold text-text-secondary dark:text-white/50 w-4">{row.position}</span>
                      <span className="text-xs font-black text-text-primary dark:text-white flex-1 truncate">{row.name}</span>
                      <span className="text-xs font-bold text-text-primary dark:text-white">{row.points}</span>
                    </div>
                  ))}
                  <Link to={standingsPath(standingsSeries)} className="block text-center text-[11px] font-bold uppercase tracking-wider text-primary hover:underline mt-3">
                    Full Standings
                  </Link>
                </div>
              )}

              {seriesCalendar.length > 0 && (
                <div className="bg-gray-50 dark:bg-white/5 rounded-xl p-4">
                  <h4 className="text-xs font-black uppercase tracking-wider text-text-secondary dark:text-white/50 mb-3 pb-2 border-b border-gray-200 dark:border-white/10">
                    {label} Calendar
                  </h4>
                  {seriesCalendar.map((event) => (
                    <div key={event.id} className="flex items-center gap-2 py-1.5 border-b border-gray-200 dark:border-white/5 last:border-0">
                      <span className="text-base">{flagEmojiFromCountryCode(event.countryCode)}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-text-primary dark:text-white truncate">{event.name}</p>
                        <p className="text-[10px] text-text-secondary dark:text-white/50">{formatDateRange(event.date, event.endDate)}</p>
                      </div>
                    </div>
                  ))}
                  <Link to={schedulePath(seriesKey)} className="block text-center text-[11px] font-bold uppercase tracking-wider text-primary hover:underline mt-3">
                    Full Calendar <ChevronRight className="inline w-3 h-3" />
                  </Link>
                </div>
              )}

              {isNewsHub && (
                <div className="bg-gray-50 dark:bg-white/5 rounded-xl p-4">
                  <h4 className="text-xs font-black uppercase tracking-wider text-text-secondary dark:text-white/50 mb-3 pb-2 border-b border-gray-200 dark:border-white/10">
                    Browse by Series
                  </h4>
                  {[
                    { label: 'Formula 1', to: '/category/formula-1' },
                    { label: 'Feeder Series', to: '/category/feeder-series' },
                    { label: 'F1 Academy', to: '/category/f1-academy' },
                    { label: 'IndyCar', to: '/category/indycar' },
                    { label: 'Formula E', to: '/category/formula-e' },
                  ].map((item) => (
                    <Link
                      key={item.to}
                      to={item.to}
                      className="flex items-center justify-between py-2 text-sm font-semibold text-text-primary dark:text-white hover:text-primary border-b border-gray-200 dark:border-white/5 last:border-0"
                    >
                      {item.label}
                      <ChevronRight className="w-4 h-4" />
                    </Link>
                  ))}
                </div>
              )}
            </aside>
          </div>
        )}

        {activeTab === 'results' && (
          <div>
            <h2 className="text-xs font-black uppercase tracking-wider text-text-secondary dark:text-white/50 mb-4 flex items-center gap-2">
              <span className="w-1 h-4 bg-primary rounded-full inline-block" />
              Results
            </h2>
            {tabArticles.length === 0 ? (
              <p className="text-text-secondary dark:text-white/50">No results articles yet.</p>
            ) : (
              <>
                <div className="grid md:grid-cols-2 gap-6">
                  {tabArticles.map((a) => <ArticleCard key={a.id} article={a} />)}
                </div>
                <Pagination
                  className="mt-8"
                  page={page}
                  hasMore={hasMore}
                  total={0}
                  pageSize={PAGE_SIZE}
                  onChange={setPage}
                />
              </>
            )}
          </div>
        )}

        {activeTab === 'features' && (
          <div>
            <h2 className="text-xs font-black uppercase tracking-wider text-text-secondary dark:text-white/50 mb-4 flex items-center gap-2">
              <span className="w-1 h-4 bg-primary rounded-full inline-block" />
              Features &amp; Analysis
            </h2>
            {tabArticles.length === 0 ? (
              <p className="text-text-secondary dark:text-white/50">No feature articles yet.</p>
            ) : (
              <>
                <div className="grid md:grid-cols-2 gap-6">
                  {tabArticles.map((a) => <ArticleCard key={a.id} article={a} />)}
                </div>
                <Pagination
                  className="mt-8"
                  page={page}
                  hasMore={hasMore}
                  total={0}
                  pageSize={PAGE_SIZE}
                  onChange={setPage}
                />
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
