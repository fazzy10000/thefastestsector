import { CheckCircle2 } from 'lucide-react'
import { OTHER_OPTION_ID } from '../lib/polls'
import type { PollAnswer, PollQuestion, PollQuestionResult } from '../lib/types'

export interface PollChoice {
  optionId: string
  otherText: string
}

export default function PollQuestionCard({
  question,
  index,
  total,
  choice,
  onChange,
  answer,
  result,
  locked,
}: {
  question: PollQuestion
  index: number
  total: number
  choice: PollChoice | null
  onChange: (choice: PollChoice) => void
  answer: PollAnswer | null
  result: PollQuestionResult | null
  locked: boolean
}) {
  const selectedId = answer?.optionId || choice?.optionId || ''
  const showResults = Boolean(result)

  return (
    <fieldset className="rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 p-6 md:p-8" disabled={locked && !showResults}>
      <legend className="sr-only">{question.prompt}</legend>
      {total > 1 && (
        <p className="text-[10px] font-bold uppercase tracking-widest text-text-secondary dark:text-white/45 mb-2">
          Question {index + 1} of {total}
        </p>
      )}
      <h2 className="text-xl font-black text-text-primary dark:text-white mb-6">{question.prompt}</h2>
      <div className="space-y-3">
        {question.options.map((option) => {
          const count = result?.options.find((row) => row.optionId === option.id)
          return (
            <OptionRow
              key={option.id}
              label={option.label}
              selected={selectedId === option.id}
              percent={showResults ? count?.percent ?? 0 : null}
              disabled={locked}
              onClick={() => onChange({ optionId: option.id, otherText: '' })}
            />
          )
        })}
        <OptionRow
          label="Other"
          selected={selectedId === OTHER_OPTION_ID}
          percent={showResults ? result?.other.percent ?? 0 : null}
          disabled={locked}
          onClick={() => onChange({ optionId: OTHER_OPTION_ID, otherText: choice?.otherText || answer?.otherText || '' })}
        />
      </div>
      {selectedId === OTHER_OPTION_ID && !showResults && (
        <label className="block mt-4">
          <span className="text-xs font-semibold text-text-secondary dark:text-white/60">Your answer</span>
          <input
            value={choice?.otherText || ''}
            maxLength={80}
            disabled={locked}
            onChange={(event) => onChange({ optionId: OTHER_OPTION_ID, otherText: event.target.value })}
            placeholder="Type a prediction or answer"
            className="mt-1 w-full rounded-xl border border-gray-200 dark:border-white/15 bg-transparent px-4 py-3 text-text-primary dark:text-white focus:outline-none focus:border-primary"
          />
        </label>
      )}
      {showResults && answer?.optionId === OTHER_OPTION_ID && answer.otherText && (
        <p className="text-sm text-text-secondary dark:text-white/60 mt-4">Your answer: {answer.otherText}</p>
      )}
      {showResults && (result?.other.writeIns.length ?? 0) > 0 && (
        <ul className="mt-4 space-y-1">
          {result?.other.writeIns.map((writeIn) => (
            <li key={writeIn.text} className="text-sm text-text-secondary dark:text-white/60">
              {writeIn.text} <span className="tabular-nums">· {writeIn.count}</span>
            </li>
          ))}
        </ul>
      )}
      {showResults && (
        <p className="text-xs text-text-secondary dark:text-white/50 mt-5 text-center">
          {(result?.total ?? 0).toLocaleString()} answer{(result?.total ?? 0) === 1 ? '' : 's'}
        </p>
      )}
    </fieldset>
  )
}

function OptionRow({
  label,
  selected,
  percent,
  disabled,
  onClick,
}: {
  label: string
  selected: boolean
  percent: number | null
  disabled: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`relative w-full text-left rounded-xl border-2 overflow-hidden transition-colors ${
        selected ? 'border-primary bg-primary/5' : 'border-gray-200 dark:border-white/15 hover:border-primary/40'
      } ${disabled && !selected ? 'opacity-80' : ''}`}
    >
      {percent != null && (
        <div className="absolute inset-y-0 left-0 bg-primary/15 transition-all duration-500" style={{ width: `${percent}%` }} />
      )}
      <span className="relative flex items-center justify-between gap-3 px-4 py-3">
        <span className="font-semibold text-text-primary dark:text-white flex items-center gap-2">
          {selected && <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />}
          {label}
        </span>
        {percent != null && <span className="text-sm font-bold text-text-secondary dark:text-white/60 tabular-nums">{percent}%</span>}
      </span>
    </button>
  )
}
