import { useEffect, useRef, useState } from 'react'
import GameShell, { ScoreCard } from './GameShell'

const LAPS = 5
const ZONE_START = 42
const ZONE_END = 58

export default function OvertakeZoneGame() {
  const [running, setRunning] = useState(false)
  const [pos, setPos] = useState(0)
  const [lap, setLap] = useState(0)
  const [hits, setHits] = useState(0)
  const [done, setDone] = useState(false)
  const [flash, setFlash] = useState<'hit' | 'miss' | null>(null)
  const dir = useRef(1)
  const posRef = useRef(0)

  useEffect(() => {
    if (!running) return
    let raf = 0
    let last = performance.now()
    const loop = (now: number) => {
      const dt = now - last
      last = now
      posRef.current += dir.current * dt * 0.09
      if (posRef.current >= 100) {
        posRef.current = 100
        dir.current = -1
      } else if (posRef.current <= 0) {
        posRef.current = 0
        dir.current = 1
      }
      setPos(posRef.current)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [running])

  const start = () => {
    posRef.current = 0
    dir.current = 1
    setPos(0)
    setLap(0)
    setHits(0)
    setDone(false)
    setFlash(null)
    setRunning(true)
  }

  const tap = () => {
    if (!running || flash) return
    const hit = posRef.current >= ZONE_START && posRef.current <= ZONE_END
    const nextLap = lap + 1
    const nextHits = hits + (hit ? 1 : 0)
    setFlash(hit ? 'hit' : 'miss')
    setHits(nextHits)
    setLap(nextLap)
    window.setTimeout(() => {
      setFlash(null)
      if (nextLap >= LAPS) {
        setRunning(false)
        setDone(true)
      }
    }, 450)
  }

  return (
    <GameShell gameId="overtake-zone" fallbackTitle="Overtake Zone">
      {done ? (
        <ScoreCard score={hits} total={LAPS} label="Windows hit" onAgain={start} />
      ) : (
        <div className="rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 p-8">
          <p className="text-xs uppercase tracking-widest text-text-secondary dark:text-white/50 mb-4">
            {running ? `Lap ${Math.min(lap + 1, LAPS)} of ${LAPS}` : 'Five laps'}
          </p>
          <div className="relative h-14 rounded-full bg-gray-200 dark:bg-white/10 overflow-hidden mb-8">
            <div
              className="absolute inset-y-0 bg-emerald-500/40"
              style={{ left: `${ZONE_START}%`, width: `${ZONE_END - ZONE_START}%` }}
            />
            <div
              className="absolute top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-primary border-2 border-white"
              style={{ left: `calc(${pos}% - 16px)` }}
            />
          </div>
          {!running ? (
            <button type="button" onClick={start} className="w-full px-8 py-3 rounded-xl bg-primary text-white font-bold uppercase tracking-wider">
              Start the run
            </button>
          ) : (
            <button
              type="button"
              onClick={tap}
              className={`w-full px-8 py-4 rounded-xl font-black uppercase tracking-wider ${
                flash === 'hit' ? 'bg-emerald-500 text-white' : flash === 'miss' ? 'bg-red-500 text-white' : 'bg-gray-900 text-white dark:bg-white dark:text-black'
              }`}
            >
              {flash === 'hit' ? 'Got it' : flash === 'miss' ? 'Missed' : 'Commit'}
            </button>
          )}
        </div>
      )}
    </GameShell>
  )
}
