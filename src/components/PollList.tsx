import { Link } from 'react-router-dom'
import { format } from 'date-fns'
import { BarChart2, Target } from 'lucide-react'
import { pollPublicPath } from '../lib/polls'
import type { PollSummary } from '../lib/types'

export default function PollList({
  polls,
  kind,
}: {
  polls: PollSummary[]
  kind: PollSummary['kind']
}) {
  const open = polls.filter((poll) => poll.isOpen)
  const closed = polls.filter((poll) => !poll.isOpen)
  const noun = kind === 'prediction' ? 'prediction' : 'poll'
  const Icon = kind === 'prediction' ? Target : BarChart2

  if (polls.length === 0) {
    return (
      <div className="rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 p-10 text-center">
        <Icon className="w-8 h-8 text-primary mx-auto mb-3" />
        <p className="font-semibold text-text-primary dark:text-white">No {noun}s yet</p>
        <p className="text-sm text-text-secondary dark:text-white/60 mt-1">
          New {noun}s land here around race week.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-10">
      {open.length > 0 && (
        <div className="grid gap-4">
          {open.map((poll) => (
            <PollCard key={poll.id} poll={poll} />
          ))}
        </div>
      )}
      {closed.length > 0 && (
        <div>
          <h2 className="text-sm font-bold uppercase tracking-widest text-text-secondary dark:text-white/50 mb-4">
            Results
          </h2>
          <div className="grid gap-4">
            {closed.map((poll) => (
              <PollCard key={poll.id} poll={poll} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function PollCard({ poll }: { poll: PollSummary }) {
  return (
    <Link
      to={pollPublicPath(poll.kind, poll.slug)}
      className="block rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 p-5 hover:border-primary/40 transition-colors"
    >
      <div className="flex items-center gap-2 mb-2">
        <span className="text-[10px] font-bold uppercase tracking-widest text-primary">
          {poll.kind === 'prediction' ? 'Prediction' : 'Fan poll'}
        </span>
        {!poll.isOpen && (
          <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary dark:text-white/50">
            Closed
          </span>
        )}
      </div>
      <h2 className="text-lg font-black text-text-primary dark:text-white">{poll.title}</h2>
      {poll.description && (
        <p className="text-sm text-text-secondary dark:text-white/60 mt-1">{poll.description}</p>
      )}
      <p className="text-xs text-text-secondary dark:text-white/45 mt-3">
        {poll.questionCount} question{poll.questionCount === 1 ? '' : 's'}
        {' · '}
        {poll.voterCount.toLocaleString()} fan{poll.voterCount === 1 ? '' : 's'}
        {poll.closesAt && poll.isOpen ? ` · closes ${format(poll.closesAt, 'd MMM yyyy')}` : ''}
      </p>
    </Link>
  )
}
