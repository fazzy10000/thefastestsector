import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import type { GameId } from '../../data/gameContent'
import { useGamesContent } from '../../hooks/useGamesContent'

export default function GameShell({
  gameId,
  fallbackTitle,
  children,
}: {
  gameId: GameId
  fallbackTitle: string
  children: ReactNode
}) {
  const { content } = useGamesContent()
  const game = content.games.find((g) => g.id === gameId)

  return (
    <div className="max-w-lg mx-auto">
      <Link
        to="/games"
        className="inline-flex items-center gap-1.5 text-sm text-text-secondary dark:text-white/60 hover:text-primary mb-6"
      >
        <ArrowLeft className="w-4 h-4" />
        All games
      </Link>
      <h1 className="text-2xl font-black text-text-primary dark:text-white mb-2">
        {game?.title ?? fallbackTitle}
      </h1>
      <p className="text-sm text-text-secondary dark:text-white/60 mb-8">{game?.intro}</p>
      {children}
    </div>
  )
}

export function ScoreCard({
  score,
  total,
  label,
  onAgain,
}: {
  score: number
  total: number
  label?: string
  onAgain: () => void
}) {
  return (
    <div className="rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 p-8 text-center">
      <p className="text-sm uppercase tracking-widest text-primary font-bold mb-2">{label ?? 'Final score'}</p>
      <p className="text-5xl font-black text-primary mb-1">
        {score}/{total}
      </p>
      <button
        type="button"
        onClick={onAgain}
        className="mt-6 px-6 py-2.5 rounded-xl bg-primary text-white font-semibold"
      >
        Play again
      </button>
    </div>
  )
}
