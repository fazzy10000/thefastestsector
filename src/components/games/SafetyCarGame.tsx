import { useEffect, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import GameShell from './GameShell'

type Phase = 'idle' | 'wait' | 'go' | 'early' | 'result'

export default function SafetyCarGame() {
  const [phase, setPhase] = useState<Phase>('idle')
  const [ms, setMs] = useState<number | null>(null)
  const goAt = useRef(0)
  const timer = useRef<number | null>(null)

  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current)
  }, [])

  const start = () => {
    if (timer.current) window.clearTimeout(timer.current)
    setPhase('wait')
    setMs(null)
    const delay = 900 + Math.random() * 2800
    timer.current = window.setTimeout(() => {
      goAt.current = performance.now()
      setPhase('go')
    }, delay)
  }

  const tap = () => {
    if (phase === 'wait') {
      if (timer.current) window.clearTimeout(timer.current)
      setPhase('early')
      return
    }
    if (phase === 'go') {
      setMs(Math.round(performance.now() - goAt.current))
      setPhase('result')
    }
  }

  return (
    <GameShell gameId="safety-car" fallbackTitle="Safety Car">
      <div className="rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 p-8 text-center">
        <div
          className={`h-24 rounded-xl mb-8 flex items-center justify-center font-black tracking-widest ${
            phase === 'go' || phase === 'result'
              ? 'bg-yellow-400 text-black'
              : 'bg-gray-900 text-gray-700 dark:bg-black'
          }`}
        >
          {phase === 'go' || phase === 'result' ? 'SAFETY CAR' : 'BOARDS DARK'}
        </div>
        {phase === 'idle' && (
          <button type="button" onClick={start} className="px-8 py-3 rounded-xl bg-primary text-white font-bold uppercase tracking-wider">
            Arm the boards
          </button>
        )}
        {(phase === 'wait' || phase === 'go') && (
          <button type="button" onClick={tap} className="px-10 py-4 rounded-xl bg-gray-200 dark:bg-white/10 font-black uppercase tracking-wider">
            Yellow!
          </button>
        )}
        {phase === 'early' && (
          <div>
            <p className="text-red-500 font-bold mb-4">Jumped the yellow. That is a penalty.</p>
            <button type="button" onClick={start} className="inline-flex items-center gap-2 text-primary font-semibold">
              <RotateCcw className="w-4 h-4" /> Try again
            </button>
          </div>
        )}
        {phase === 'result' && ms !== null && (
          <div>
            <p className="text-4xl font-black text-primary tabular-nums mb-4">{ms} ms</p>
            <button type="button" onClick={start} className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-primary text-white font-semibold">
              <RotateCcw className="w-4 h-4" /> Run again
            </button>
          </div>
        )}
      </div>
    </GameShell>
  )
}
