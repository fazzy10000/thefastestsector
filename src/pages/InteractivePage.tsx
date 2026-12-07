import { Link, useParams } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { Trophy, Target, BarChart2, Award, HelpCircle, Gamepad2, ChevronRight } from 'lucide-react'
import SEO from '../components/SEO'
import PollList from '../components/PollList'
import RacingLoader from '../components/RacingLoader'
import { api } from '../lib/api'
import { interactiveSection } from '../lib/interactiveSections'
import type { PollSummary } from '../lib/types'
import NotFound from './NotFound'

const FEATURES = [
  { key: 'quizzes', icon: HelpCircle, title: 'Quizzes', desc: 'Test your motorsport knowledge across all series.', href: '/quizzes', available: true },
  { key: 'games', icon: Gamepad2, title: 'Games', desc: 'Fifteen mini-games: reactions, pit stops, flags, strategy and memory.', href: '/games', available: true },
  { key: 'polls', icon: BarChart2, title: 'Fan Polls', desc: 'Cast your vote and see what other fans think.', href: '/interactive/polls', available: true },
  { key: 'predictions', icon: Target, title: 'Predictions', desc: 'Make your predictions before each race weekend.', href: '/interactive/predictions', available: true },
  { key: 'rankings', icon: Award, title: 'Championship Standings', desc: 'Live championship tables across the series we cover.', href: '/standings', available: true },
  { key: 'challenges', icon: Trophy, title: 'Challenges', desc: 'Compete in seasonal challenges and win prizes.', href: '/interactive/challenges', available: false },
]

export default function InteractivePage() {
  const { section } = useParams<{ section?: string }>()
  const known = !section || Boolean(interactiveSection(section))
  const current = FEATURES.find((f) => f.key === section) ?? null
  const showList = section === 'polls' || section === 'predictions'
  const [polls, setPolls] = useState<PollSummary[] | null>(null)

  useEffect(() => {
    if (!showList) return
    let cancelled = false
    setPolls(null)
    const kind = section === 'predictions' ? 'prediction' : 'poll'
    ;(async () => {
      try {
        const data = await api<{ polls: PollSummary[] }>(`/api/polls?kind=${kind}`)
        if (!cancelled) setPolls(data.polls)
      } catch {
        if (!cancelled) setPolls([])
      }
    })()
    return () => {
      cancelled = true
    }
  }, [section, showList])

  if (!known) return <NotFound />

  return (
    <div className="min-h-screen bg-surface-light dark:bg-surface-dark">
      <SEO
        title={current?.title ?? 'Interactive'}
        description="Quizzes, games, polls and more — be part of the action."
      />

      <section className="bg-surface-dark text-white py-12 px-4">
        <div className="max-w-3xl mx-auto text-center">
          <p className="text-[11px] font-bold uppercase tracking-widest text-primary mb-3">Interactive</p>
          <h1 className="text-4xl font-black mb-3">
            {current ? current.title : 'Interactive'}
          </h1>
          <p className="text-white/60">
            {current?.desc ?? 'Quizzes, games, polls and challenges — put yourself at the heart of the action.'}
          </p>
          {current && !current.available && (
            <p className="mt-4 text-sm text-yellow-400 font-medium">Coming soon — stay tuned!</p>
          )}
        </div>
      </section>

      {showList && (
        <section className="max-w-4xl mx-auto px-4 py-12">
          {polls ? <PollList polls={polls} kind={section === 'predictions' ? 'prediction' : 'poll'} /> : <RacingLoader message="Loading..." />}
        </section>
      )}

      {!showList && (
        <section className="max-w-4xl mx-auto px-4 py-12">
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {FEATURES.map(({ icon: Icon, key, title, desc, href, available }) => (
              <div
                key={key}
                className={`rounded-xl p-5 bg-white dark:bg-white/5 border ${
                  section === key ? 'border-primary' : 'border-transparent'
                } hover:shadow-md transition-all`}
              >
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center">
                    <Icon className="w-5 h-5 text-primary" />
                  </div>
                  <h3 className="font-black text-text-primary dark:text-white">{title}</h3>
                  {!available && (
                    <span className="ml-auto text-[10px] font-bold uppercase tracking-wider text-yellow-500 bg-yellow-500/10 px-1.5 py-0.5 rounded">
                      Soon
                    </span>
                  )}
                </div>
                <p className="text-sm text-text-secondary dark:text-white/60 mb-4">{desc}</p>
                {available ? (
                  <Link
                    to={href}
                    className="flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-primary hover:underline"
                  >
                    Go <ChevronRight className="w-3 h-3" />
                  </Link>
                ) : (
                  <span className="text-xs text-text-secondary dark:text-white/30 font-medium">Coming soon</span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
