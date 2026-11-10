import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BarChart2, CheckCircle2 } from 'lucide-react'
import { pollStorageKey } from '../data/gameContent'
import { useGamesContent } from '../hooks/useGamesContent'

type VoteCounts = Record<string, number>

function loadCounts(key: string): VoteCounts {
  try {
    const raw = localStorage.getItem(`${key}-counts`)
    return raw ? (JSON.parse(raw) as VoteCounts) : {}
  } catch {
    return {}
  }
}

function saveCounts(key: string, counts: VoteCounts) {
  localStorage.setItem(`${key}-counts`, JSON.stringify(counts))
}

function loadVote(key: string): string | null {
  return localStorage.getItem(`${key}-vote`)
}

function saveVote(key: string, optionId: string) {
  localStorage.setItem(`${key}-vote`, optionId)
}

export default function FanPoll() {
  const { content } = useGamesContent()
  const poll = content.poll
  const storageKey = pollStorageKey(poll.question)
  const [counts, setCounts] = useState<VoteCounts>(() => loadCounts(storageKey))
  const [myVote, setMyVote] = useState<string | null>(() => loadVote(storageKey))

  useEffect(() => {
    setCounts(loadCounts(storageKey))
    setMyVote(loadVote(storageKey))
  }, [storageKey])

  useEffect(() => {
    saveCounts(storageKey, counts)
  }, [counts, storageKey])

  const total = useMemo(
    () => poll.options.reduce((sum, o) => sum + (counts[o.id] ?? 0), 0),
    [counts, poll.options],
  )

  const vote = (optionId: string) => {
    if (myVote) return
    setMyVote(optionId)
    saveVote(storageKey, optionId)
    setCounts((prev) => ({ ...prev, [optionId]: (prev[optionId] ?? 0) + 1 }))
  }

  return (
    <div className="max-w-xl mx-auto">
      <div className="rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 p-6 md:p-8">
        <div className="flex items-center gap-2 mb-4">
          <BarChart2 className="w-5 h-5 text-primary" />
          <p className="text-xs font-bold uppercase tracking-widest text-primary">Fan poll</p>
        </div>
        <h2 className="text-xl font-black text-text-primary dark:text-white mb-6">{poll.question}</h2>

        <div className="space-y-3">
          {poll.options.map((opt) => {
            const count = counts[opt.id] ?? 0
            const pct = total > 0 ? Math.round((count / total) * 100) : 0
            const selected = myVote === opt.id

            return (
              <button
                key={opt.id}
                type="button"
                disabled={!!myVote}
                onClick={() => vote(opt.id)}
                className={`relative w-full text-left rounded-xl border-2 overflow-hidden transition-colors ${
                  selected
                    ? 'border-primary bg-primary/5'
                    : 'border-gray-200 dark:border-white/15 hover:border-primary/40'
                } ${myVote && !selected ? 'opacity-80' : ''}`}
              >
                {myVote && (
                  <div
                    className="absolute inset-y-0 left-0 bg-primary/15 transition-all duration-500"
                    style={{ width: `${pct}%` }}
                  />
                )}
                <div className="relative flex items-center justify-between gap-3 px-4 py-3">
                  <span className="font-semibold text-text-primary dark:text-white flex items-center gap-2">
                    {selected && <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />}
                    {opt.label}
                  </span>
                  {myVote && (
                    <span className="text-sm font-bold text-text-secondary dark:text-white/60 tabular-nums">
                      {pct}%
                    </span>
                  )}
                </div>
              </button>
            )
          })}
        </div>

        {myVote ? (
          <p className="text-xs text-text-secondary dark:text-white/50 mt-5 text-center">
            Thanks for voting — {total.toLocaleString()} fan{total === 1 ? '' : 's'} so far on this device.
          </p>
        ) : (
          <p className="text-xs text-text-secondary dark:text-white/50 mt-5 text-center">
            Pick one option to see live results.
          </p>
        )}
      </div>

      <p className="text-center text-sm text-text-secondary dark:text-white/50 mt-6">
        More to play?{' '}
        <Link to="/games" className="text-primary font-semibold hover:underline">
          Try our mini-games
        </Link>
      </p>
    </div>
  )
}
