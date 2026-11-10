import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import SEO from '../components/SEO'
import { isPillarPath, type PillarView } from '../lib/pillars'
import NotFound from './NotFound'

export default function PillarPage() {
  const { pathname } = useLocation()
  const eligible = pathname.startsWith('/circuits/') || isPillarPath(pathname)
  const [view, setView] = useState<PillarView | null>(null)
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    if (!eligible) return
    let cancelled = false
    setView(null)
    setMissing(false)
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

  if (!eligible || missing) return <NotFound />
  if (!view) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-16">
        <p className="text-text-secondary dark:text-white/60">Loading…</p>
      </div>
    )
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-8">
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
      {view.events && view.events.length > 0 && (
        <ul className="space-y-2 mb-8">
          {view.events.map((event) => (
            <li key={`${event.name}-${event.detail}`}>
              {event.href ? (
                <Link to={event.href} className="font-semibold text-text-primary dark:text-white hover:text-primary">
                  {event.name}
                </Link>
              ) : (
                <span className="font-semibold text-text-primary dark:text-white">{event.name}</span>
              )}
              <span className="text-sm text-text-secondary dark:text-white/55"> {event.detail}</span>
            </li>
          ))}
        </ul>
      )}
      {view.stories && view.stories.length > 0 && (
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
      )}
    </div>
  )
}
