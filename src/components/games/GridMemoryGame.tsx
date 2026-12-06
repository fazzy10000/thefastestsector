import { useEffect, useState } from 'react'
import { GRID_MEMORY } from '../../data/gameBanks'
import GameShell, { ScoreCard } from './GameShell'

const FLASH_MS = 2200

export default function GridMemoryGame() {
  const [idx, setIdx] = useState(0)
  const [phase, setPhase] = useState<'flash' | 'ask' | 'done'>('flash')
  const [score, setScore] = useState(0)
  const round = GRID_MEMORY[idx]

  useEffect(() => {
    if (phase !== 'flash') return
    const t = window.setTimeout(() => setPhase('ask'), FLASH_MS)
    return () => window.clearTimeout(t)
  }, [phase, idx])

  const pick = (optionIndex: number) => {
    if (phase !== 'ask' || !round) return
    const next = score + (optionIndex === round.correctIndex ? 1 : 0)
    setScore(next)
    if (idx >= GRID_MEMORY.length - 1) setPhase('done')
    else {
      setIdx((i) => i + 1)
      setPhase('flash')
    }
  }

  const restart = () => {
    setIdx(0)
    setScore(0)
    setPhase('flash')
  }

  return (
    <GameShell gameId="grid-memory" fallbackTitle="Grid Memory">
      {phase === 'done' ? (
        <ScoreCard score={score} total={GRID_MEMORY.length} onAgain={restart} />
      ) : (
        <div className="rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 p-8">
          <p className="text-xs uppercase tracking-widest text-text-secondary dark:text-white/50 mb-4">
            Sheet {idx + 1} of {GRID_MEMORY.length}
          </p>
          {phase === 'flash' ? (
            <div>
              <p className="text-sm text-text-secondary dark:text-white/60 mb-4">Memorise this.</p>
              <div className="flex flex-wrap gap-2">
                {round.shown.map((name) => (
                  <span key={name} className="px-3 py-2 rounded-lg bg-gray-100 dark:bg-white/10 font-bold">
                    {name}
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <div>
              <p className="font-bold mb-4">{round.prompt}</p>
              <div className="grid gap-2">
                {round.options.map((opt, i) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => pick(i)}
                    className="w-full text-left px-4 py-3 rounded-xl border-2 border-gray-200 dark:border-white/15 font-medium hover:border-primary/40"
                  >
                    {opt}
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
