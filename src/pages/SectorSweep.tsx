import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { format } from 'date-fns'
import { CheckCircle, ChevronRight, Loader2 } from 'lucide-react'
import SEO from '../components/SEO'
import { api } from '../lib/api'
import { submitNewsletter } from '../lib/submissions'

interface SectorSweepIssue {
  id: string
  subject: string
  previewText: string
  sentAt: number
  url: string
}

const BENEFITS = [
  'Top stories and flashbacks',
  'A language corner',
  'Highlighting women in motorsport',
  'Delivered straight to your inbox every month',
]

export default function SectorSweep() {
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [subscribed, setSubscribed] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [issues, setIssues] = useState<SectorSweepIssue[]>([])
  const [loadingIssues, setLoadingIssues] = useState(true)

  useEffect(() => {
    let active = true
    api<{ issues: SectorSweepIssue[] }>('/api/sector-sweep/issues')
      .then((data) => {
        if (active) setIssues(data.issues || [])
      })
      .catch(() => {
        if (active) setIssues([])
      })
      .finally(() => {
        if (active) setLoadingIssues(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!location.hash) return
    const id = location.hash.replace('#', '')
    const el = document.getElementById(id)
    if (el) {
      window.setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
    }
  }, [location.hash])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email.trim()) return
    setError('')
    setSending(true)
    try {
      await submitNewsletter({
        email,
        source: 'sector-sweep',
      })
      setSubscribed(true)
    } catch {
      setError('Could not subscribe. Please try again.')
    } finally {
      setSending(false)
    }
  }

  const latestIssue = issues[0] ?? null
  const pastIssues = issues.slice(1)

  return (
    <div className="min-h-screen bg-surface-light dark:bg-surface-dark">
      <SEO
        title="Sector Sweep Newsletter | The Fastest Sector"
        description="Get the latest motorsport news, results and analysis delivered straight to your inbox every month."
      />

      <section id="subscribe" className="bg-surface-dark text-white py-16 px-4 scroll-mt-28">
        <div className="max-w-3xl mx-auto text-center">
          <p className="text-[11px] font-bold uppercase tracking-widest text-primary mb-3">Newsletter</p>
          <h1 className="text-5xl font-black mb-3">
            SECTOR <span className="text-primary">SWEEP</span>
          </h1>
          <p className="text-white/60 text-lg mb-8">
            All the latest motorsport news straight to your inbox. Monthly.
          </p>

          {subscribed ? (
            <div className="flex items-center justify-center gap-2 text-green-400 text-lg font-bold">
              <CheckCircle className="w-6 h-6" />
              You're subscribed! Welcome to the grid.
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3 max-w-md mx-auto">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email address"
                required
                className="flex-1 px-4 py-3 bg-white/10 border border-white/20 rounded text-white placeholder:text-white/40 focus:outline-none focus:border-primary text-sm"
              />
              <button
                type="submit"
                disabled={sending}
                className="px-6 py-3 bg-primary text-white text-sm font-bold uppercase tracking-wider rounded hover:bg-primary-dark transition-colors whitespace-nowrap disabled:opacity-60 inline-flex items-center justify-center gap-2"
              >
                {sending && <Loader2 className="w-4 h-4 animate-spin" />}
                Subscribe Now
              </button>
            </form>
          )}
          {error && <p className="text-red-400 text-sm mt-3">{error}</p>}
        </div>
      </section>

      <section className="max-w-3xl mx-auto px-4 py-12">
        <h2 className="text-xl font-black text-center text-text-primary dark:text-white mb-6">
          What you'll get
        </h2>
        <div className="grid sm:grid-cols-2 gap-3">
          {BENEFITS.map((b) => (
            <div key={b} className="flex items-start gap-3 p-3 bg-white dark:bg-white/5 rounded-lg">
              <CheckCircle className="w-4 h-4 text-primary flex-none mt-0.5" />
              <p className="text-sm text-text-primary dark:text-white">{b}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="latest" className="max-w-3xl mx-auto px-4 pb-12 scroll-mt-28">
        <h2 className="text-xl font-black text-center text-text-primary dark:text-white mb-2">
          Latest Edition
        </h2>
        <p className="text-sm text-center text-text-secondary dark:text-white/60 mb-6">
          Read the latest issue of Sector Sweep right in your browser.
        </p>
        <div className="bg-white dark:bg-white/5 rounded-xl border border-gray-200 dark:border-white/10 p-6 text-center">
          {loadingIssues ? (
            <p className="text-sm text-text-secondary dark:text-white/60">Loading latest edition…</p>
          ) : latestIssue ? (
            <>
              <p className="text-[11px] font-bold uppercase tracking-widest text-primary mb-2">
                {format(new Date(latestIssue.sentAt), 'MMMM d, yyyy')}
              </p>
              <h3 className="text-lg font-black text-text-primary dark:text-white mb-2">
                {latestIssue.subject}
              </h3>
              <p className="text-sm text-text-secondary dark:text-white/60 mb-4 max-w-xl mx-auto">
                {latestIssue.previewText ||
                  'Catch the headline stories, race weekends and standings from across F1, Formula E, IndyCar, F1 Academy and the feeder ladder.'}
              </p>
              <a
                href={`${latestIssue.url}?from=sector-sweep`}
                className="inline-flex items-center gap-1 text-sm font-bold text-primary hover:underline"
              >
                Read latest edition <ChevronRight className="w-4 h-4" />
              </a>
            </>
          ) : (
            <>
              <p className="text-[11px] font-bold uppercase tracking-widest text-primary mb-2">Coming soon</p>
              <h3 className="text-lg font-black text-text-primary dark:text-white mb-2">
                First Edition On The Way
              </h3>
              <p className="text-sm text-text-secondary dark:text-white/60 max-w-xl mx-auto">
                Subscribe above to get the next Sector Sweep delivered straight to your inbox.
              </p>
            </>
          )}
        </div>
      </section>

      <section id="archive" className="bg-gray-50 dark:bg-surface-darker py-10 px-4 scroll-mt-28">
        <div className="max-w-3xl mx-auto text-center">
          <p className="text-[11px] font-bold uppercase tracking-widest text-primary mb-2">Archive</p>
          <h2 className="text-xl font-black text-text-primary dark:text-white mb-3">Browse past editions</h2>
          {pastIssues.length > 0 ? (
            <ul className="mt-5 space-y-3 text-left">
              {pastIssues.map((issue) => (
                <li
                  key={issue.id}
                  className="bg-white dark:bg-white/5 rounded-xl border border-gray-200 dark:border-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-widest text-primary mb-1">
                      {format(new Date(issue.sentAt), 'MMMM d, yyyy')}
                    </p>
                    <h3 className="text-sm font-bold text-text-primary dark:text-white truncate">
                      {issue.subject}
                    </h3>
                    {issue.previewText && (
                      <p className="text-xs text-text-secondary dark:text-white/60 mt-1 line-clamp-2">
                        {issue.previewText}
                      </p>
                    )}
                  </div>
                  <a
                    href={`${issue.url}?from=sector-sweep`}
                    className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline shrink-0"
                  >
                    Read edition <ChevronRight className="w-4 h-4" />
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-text-secondary dark:text-white/60">
              More past editions will appear here as new issues of Sector Sweep are published.
            </p>
          )}
        </div>
      </section>
    </div>
  )
}
