import { useEffect, useState } from 'react'
import { Gamepad2, Plus, Save, Trash2 } from 'lucide-react'
import {
  defaultGamesContent,
  sanitizeGamesContent,
  type FlagQuestion,
  type GamesContent,
} from '../../data/gameContent'
import { loadGamesContent, saveGamesContent } from '../../hooks/useGamesContent'

const fieldClass =
  'w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-primary'

export default function GamesAdmin() {
  const [content, setContent] = useState<GamesContent | null>(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    void loadGamesContent().then((next) => {
      if (!cancelled) setContent(next)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const updateGame = (id: string, patch: Partial<GamesContent['games'][number]>) => {
    setContent((prev) =>
      prev
        ? { ...prev, games: prev.games.map((g) => (g.id === id ? { ...g, ...patch } : g)) }
        : prev,
    )
  }

  const updateQuestion = (index: number, patch: Partial<FlagQuestion>) => {
    setContent((prev) => {
      if (!prev) return prev
      const flagQuestions = prev.flagQuestions.map((q, i) => (i === index ? { ...q, ...patch } : q))
      return { ...prev, flagQuestions }
    })
  }

  const updateOption = (index: number, optionIndex: number, value: string) => {
    setContent((prev) => {
      if (!prev) return prev
      const flagQuestions = prev.flagQuestions.map((q, i) => {
        if (i !== index) return q
        const options = q.options.map((o, oi) => (oi === optionIndex ? value : o))
        return { ...q, options }
      })
      return { ...prev, flagQuestions }
    })
  }

  const save = async () => {
    if (!content || saving) return
    setSaving(true)
    setMessage(null)
    try {
      const saved = await saveGamesContent(sanitizeGamesContent(content))
      setContent(saved)
      setMessage({ type: 'ok', text: 'Games updated. The public pages use this straight away.' })
    } catch {
      setMessage({ type: 'err', text: 'Could not save. Try again.' })
    } finally {
      setSaving(false)
    }
  }

  if (!content) return <p className="text-gray-500 text-sm">Loading games…</p>

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Gamepad2 className="w-6 h-6" /> Games
          </h1>
          <p className="text-gray-500 text-sm mt-1">
            Fifteen games. Change the names, descriptions and whether each one is listed. Flag Sprint
            questions and the fan poll are editable too. The timers stay as they are.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary-dark disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving…' : 'Save games'}
        </button>
      </div>

      {message && (
        <p className={`text-sm ${message.type === 'ok' ? 'text-emerald-600' : 'text-red-600'}`}>
          {message.text}
        </p>
      )}

      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-gray-900">The games</h2>
        {content.games.map((game) => (
          <div key={game.id} className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <p className="font-semibold text-gray-900">
                {game.emoji} {game.title}
              </p>
              <label className="flex items-center gap-2 text-sm text-gray-600">
                <input
                  type="checkbox"
                  checked={game.enabled}
                  onChange={(e) => updateGame(game.id, { enabled: e.target.checked })}
                />
                Shown on the games page
              </label>
            </div>
            <div className="grid sm:grid-cols-[5rem_1fr] gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Emoji</label>
                <input
                  value={game.emoji}
                  onChange={(e) => updateGame(game.id, { emoji: e.target.value })}
                  className={fieldClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Title</label>
                <input
                  value={game.title}
                  onChange={(e) => updateGame(game.id, { title: e.target.value })}
                  className={fieldClass}
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Card description</label>
              <input
                value={game.description}
                onChange={(e) => updateGame(game.id, { description: e.target.value })}
                className={fieldClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Intro inside the game</label>
              <textarea
                value={game.intro}
                rows={2}
                onChange={(e) => updateGame(game.id, { intro: e.target.value })}
                className={`${fieldClass} resize-y`}
              />
            </div>
          </div>
        ))}
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-gray-900">Flag Sprint questions</h2>
          <button
            type="button"
            onClick={() =>
              setContent({
                ...content,
                flagQuestions: [
                  ...content.flagQuestions,
                  { code: '', country: '', options: ['', '', '', ''], correctIndex: 0 },
                ],
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-gray-200 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            <Plus className="w-4 h-4" /> Add question
          </button>
        </div>
        {content.flagQuestions.map((q, index) => (
          <div key={index} className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-gray-700">Question {index + 1}</p>
              <button
                type="button"
                onClick={() =>
                  setContent({
                    ...content,
                    flagQuestions: content.flagQuestions.filter((_, i) => i !== index),
                  })
                }
                className="p-1.5 text-gray-400 hover:text-red-600"
                aria-label="Remove question"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
            <div className="grid sm:grid-cols-[6rem_1fr] gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Flag code</label>
                <input
                  value={q.code}
                  onChange={(e) => updateQuestion(index, { code: e.target.value.toUpperCase() })}
                  placeholder="GBR"
                  maxLength={3}
                  className={fieldClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Country</label>
                <input
                  value={q.country}
                  onChange={(e) => updateQuestion(index, { country: e.target.value })}
                  className={fieldClass}
                />
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              {q.options.map((opt, oi) => (
                <label key={oi} className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name={`correct-${index}`}
                    checked={q.correctIndex === oi}
                    onChange={() => updateQuestion(index, { correctIndex: oi })}
                    aria-label={`Correct answer ${oi + 1}`}
                  />
                  <input
                    value={opt}
                    onChange={(e) => updateOption(index, oi, e.target.value)}
                    placeholder={`Answer ${oi + 1}`}
                    className={fieldClass}
                  />
                </label>
              ))}
            </div>
            <p className="text-xs text-gray-400">The selected answer is the correct one. Code is the flag, e.g. GBR.</p>
          </div>
        ))}
      </section>

      <section className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-gray-900">Fan poll</h2>
          <button
            type="button"
            onClick={() => {
              if (!confirm('Reset everything on this page to the original games? Nothing changes until you save.')) return
              setContent(defaultGamesContent())
            }}
            className="text-sm text-gray-500 hover:text-gray-800"
          >
            Reset to originals
          </button>
        </div>
        <p className="text-xs text-gray-400">
          Shown on the Interactive page. Changing the question starts a fresh poll.
        </p>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Question</label>
          <input
            value={content.poll.question}
            onChange={(e) => setContent({ ...content, poll: { ...content.poll, question: e.target.value } })}
            className={fieldClass}
          />
        </div>
        {content.poll.options.map((opt, index) => (
          <div key={opt.id} className="flex gap-2">
            <input
              value={opt.label}
              onChange={(e) => {
                const options = content.poll.options.map((o, i) =>
                  i === index ? { ...o, label: e.target.value } : o,
                )
                setContent({ ...content, poll: { ...content.poll, options } })
              }}
              className={fieldClass}
            />
            {content.poll.options.length > 2 && (
              <button
                type="button"
                onClick={() =>
                  setContent({
                    ...content,
                    poll: {
                      ...content.poll,
                      options: content.poll.options.filter((_, i) => i !== index),
                    },
                  })
                }
                className="p-2 text-gray-400 hover:text-red-600"
                aria-label="Remove option"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        ))}
        {content.poll.options.length < 6 && (
          <button
            type="button"
            onClick={() =>
              setContent({
                ...content,
                poll: {
                  ...content.poll,
                  options: [...content.poll.options, { id: `option-${Date.now()}`, label: '' }],
                },
              })
            }
            className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 hover:text-gray-900"
          >
            <Plus className="w-4 h-4" /> Add option
          </button>
        )}
      </section>
    </div>
  )
}
