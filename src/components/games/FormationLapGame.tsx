import { useEffect, useState } from 'react'
import { FORMATION } from '../../data/gameBanks'
import GameShell, { ScoreCard } from './GameShell'

function shuffle<T>(items: T[]): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

export default function FormationLapGame() {
  const [idx, setIdx] = useState(0)
  const [phase, setPhase] = useState<'study' | 'rebuild' | 'done'>('study')
  const [picked, setPicked] = useState<string[]>([])
  const [pool, setPool] = useState<string[]>([])
  const [score, setScore] = useState(0)
  const round = FORMATION[idx]

  useEffect(() => {
    if (phase !== 'study') return
    const t = window.setTimeout(() => {
      setPool(shuffle(round.order))
      setPicked([])
      setPhase('rebuild')
    }, 2500)
    return () => window.clearTimeout(t)
  }, [phase, idx, round])

  const tap = (name: string) => {
    const next = [...picked, name]
    const expected = round.order[next.length - 1]
    if (name !== expected) {
      const nextIdx = idx + 1
      if (nextIdx >= FORMATION.length) setPhase('done')
      else {
        setIdx(nextIdx)
        setPhase('study')
      }
      return
    }
    setPicked(next)
    if (next.length === round.order.length) {
      const nextScore = score + 1
      setScore(nextScore)
      if (idx >= FORMATION.length - 1) setPhase('done')
      else {
        setIdx((i) => i + 1)
        setPhase('study')
      }
    }
  }

  const restart = () => {
    setIdx(0)
    setScore(0)
    setPicked([])
    setPhase('study')
  }

  return (
    <GameShell gameId="formation-lap" fallbackTitle="Formation Lap">
      {phase === 'done' ? (
        <ScoreCard score={score} total={FORMATION.length} label="Orders rebuilt" onAgain={restart} />
      ) : (
        <div className="rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 p-8">
          <p className="text-xs uppercase tracking-widest text-text-secondary dark:text-white/50 mb-1">
            {round.label} · {idx + 1} of {FORMATION.length}
          </p>
          {phase === 'study' ? (
            <ol className="mt-4 space-y-2">
              {round.order.map((name, i) => (
                <li key={name} className="font-bold">
                  {i + 1}. {name}
                </li>
              ))}
            </ol>
          ) : (
            <div className="mt-4">
              <p className="text-sm text-text-secondary dark:text-white/60 mb-3">
                Tap from the winner down. One miss and this classification is gone.
              </p>
              <div className="grid gap-2">
                {pool.filter((name) => !picked.includes(name)).map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => tap(name)}
                    className="w-full text-left px-4 py-3 rounded-xl border-2 border-gray-200 dark:border-white/15 font-medium hover:border-primary/40"
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </GameShell>
  )
}
