import { useState } from 'react'
import { CheckCircle2, RotateCcw, XCircle } from 'lucide-react'
import type { GameId } from '../../data/gameContent'
import { CHOICE_BANKS, QUALIFYING, type ChoiceQuestion } from '../../data/gameBanks'
import GameShell, { ScoreCard } from './GameShell'

const TITLES: Partial<Record<GameId, string>> = {
  'team-colours': 'Team Colours',
  'points-haul': 'Points Haul',
  'radio-check': 'Radio Check',
  'tyre-call': 'Tyre Call',
  'penalty-box': 'Penalty Box',
  'circuit-clues': 'Circuit Clues',
  'title-fight': 'Title Fight',
  qualifying: 'Qualifying',
}

function Round({
  questions,
  suddenDeath,
  gameId,
}: {
  questions: ChoiceQuestion[]
  suddenDeath?: boolean
  gameId: GameId
}) {
  const [idx, setIdx] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [score, setScore] = useState(0)
  const [done, setDone] = useState(false)
  const [busted, setBusted] = useState(false)

  const q = questions[idx]
  const total = questions.length

  const restart = () => {
    setIdx(0)
    setPicked(null)
    setScore(0)
    setDone(false)
    setBusted(false)
  }

  const pick = (optionIndex: number) => {
    if (picked !== null || !q) return
    setPicked(optionIndex)
    if (optionIndex === q.correctIndex) setScore((s) => s + 1)
    else if (suddenDeath) setBusted(true)
  }

  const next = () => {
    if (busted || idx >= total - 1) {
      setDone(true)
      return
    }
    setIdx((i) => i + 1)
    setPicked(null)
  }

  if (done) {
    return (
      <GameShell gameId={gameId} fallbackTitle={TITLES[gameId] ?? 'Game'}>
        <ScoreCard
          score={score}
          total={suddenDeath ? total : total}
          label={suddenDeath ? (busted ? 'Session over' : 'Through to the flag') : 'Final score'}
          onAgain={restart}
        />
        {suddenDeath && (
          <p className="text-center text-sm text-text-secondary dark:text-white/60 mt-4">
            {busted ? `You cleared ${score} ${score === 1 ? 'question' : 'questions'} before the lap was deleted.` : 'You went all the way through.'}
          </p>
        )}
      </GameShell>
    )
  }

  if (!q) return null

  return (
    <GameShell gameId={gameId} fallbackTitle={TITLES[gameId] ?? 'Game'}>
      <div className="rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 p-8">
        <p className="text-xs uppercase tracking-widest text-text-secondary dark:text-white/50 mb-4">
          {suddenDeath ? `Question ${idx + 1}` : `${idx + 1} of ${total}`}
        </p>
        <p className="text-lg font-bold text-text-primary dark:text-white mb-6">{q.prompt}</p>
        <div className="grid gap-2">
          {q.options.map((opt, i) => {
            let cls = 'border-gray-200 dark:border-white/15 hover:border-primary/40'
            if (picked !== null) {
              if (i === q.correctIndex) cls = 'border-emerald-500 bg-emerald-500/10'
              else if (i === picked) cls = 'border-red-500 bg-red-500/10'
              else cls = 'border-gray-200/40 opacity-50'
            }
            return (
              <button
                key={opt}
                type="button"
                disabled={picked !== null}
                onClick={() => pick(i)}
                className={`w-full text-left px-4 py-3 rounded-xl border-2 font-medium transition-colors ${cls}`}
              >
                {opt}
              </button>
            )
          })}
        </div>
        {picked !== null && (
          <div className="mt-6 flex items-start gap-2">
            {picked === q.correctIndex ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            ) : (
              <XCircle className="w-5 h-5 text-red-500 shrink-0" />
            )}
            <div>
              <p className="text-sm font-semibold">{picked === q.correctIndex ? 'Correct.' : q.note ?? 'Not that one.'}</p>
              <button type="button" onClick={next} className="mt-3 inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-primary text-white text-sm font-semibold">
                {busted || idx >= total - 1 ? 'See score' : 'Next'}
                {(busted || idx >= total - 1) && <RotateCcw className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        )}
      </div>
    </GameShell>
  )
}

export function ChoiceGame({ gameId }: { gameId: keyof typeof CHOICE_BANKS }) {
  return <Round gameId={gameId} questions={CHOICE_BANKS[gameId]} />
}

export function QualifyingGame() {
  return <Round gameId="qualifying" questions={QUALIFYING} suddenDeath />
}
